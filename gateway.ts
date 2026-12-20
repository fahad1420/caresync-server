import type { Express, RequestHandler } from "express";
import type Stripe from "stripe";
import { z } from "zod";
import { guard, check } from "./auth.js";
import { c, tx } from "./db.js";
import { checkout, minorUnits, stripeTest } from "./checkout.js";
import { releaseInTransaction } from "./appointments.js";

const supported = new Set([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
  "payment_intent.payment_failed",
  "payment_intent.canceled",
]);
async function apply(event: Stripe.Event) {
  check(event.livemode === false, 400);
  if (!supported.has(event.type)) return;
  const o = event.data.object as Stripe.Checkout.Session | Stripe.PaymentIntent;
  if (!o.metadata?.appointment) return;
  const id = z.uuid().parse(o.metadata.appointment);
  const intent = o.object === "payment_intent",
    type = event.type;
  check(
    o.livemode === false && intent === type.startsWith("payment_intent."),
    400,
  );
  await tx(async (session) => {
    const events = c("stripeEvents");
    if (await events.findOne({ id: event.id }, { session })) return;
    // Concurrent transactions contend on this payment and retry with a fresh snapshot.
    const p = await c("payments").findOneAndUpdate(
      { id, provider: "Stripe" },
      { $inc: { eventRevision: 1 } },
      { session },
    );
    check(p, 409, "Unknown checkout");
    const b = await c("appointments").findOne(
      {
        id,
        patient: p.patient,
        doctor: p.doctor,
        amount: p.amount,
        currency: p.currency,
      },
      { session },
    );
    check(
      b &&
        p.appointment === id &&
        o.currency === "bdt" &&
        (intent ? o.amount : o.amount_total) ===
          minorUnits(p.amount, p.currency),
    );
    if (!intent)
      check(
        o.object === "checkout.session" &&
          o.mode === "payment" &&
          o.client_reference_id === id &&
          o.id === p.stripeSession,
      );
    const now = new Date();
    let status = p.status;
    if (
      !intent &&
      (type === "checkout.session.completed" ||
        type === "checkout.session.async_payment_succeeded")
    ) {
      if (o.payment_status === "paid") {
        const gateway =
          typeof o.payment_intent === "string"
            ? o.payment_intent
            : o.payment_intent?.id;
        check(o.status === "complete" && gateway?.startsWith("pi_"));
        if (p.gateway) check(p.gateway === gateway, 409);
        else {
          const ok =
            b.status === "Pending" &&
            b.expires > now &&
            (await c("doctors").findOne(
              { id: b.doctor, active: true, verification: "Approved" },
              { session },
            )) &&
            (
              await c("slots").updateOne(
                {
                  id: b.slot,
                  hold: id,
                  doctor: b.doctor,
                  fee: p.amount,
                  start: { $gt: now },
                  expires: { $gt: now },
                  confirmed: { $ne: true },
                },
                { $set: { confirmed: true } },
                { session },
              )
            ).modifiedCount;
          status = ok ? "Verified" : "Reconciliation";
          if (ok)
            await c("appointments").updateOne(
              { id },
              { $set: { status: "Confirmed", verified: true } },
              { session },
            );
          else if (b.status === "Pending")
            await releaseInTransaction(id, session, "Expired");
          await c("payments").updateOne(
            { id },
            {
              $set: { gateway, status, verifiedAt: now },
              $unset: { closePending: "" },
            },
            { session },
          );
        }
      }
    } else if (!p.gateway && b.status === "Pending") {
      if (type === "payment_intent.payment_failed") {
        // A declined card can be retried in the same Checkout session.
        status = "Failed";
        await c("payments").updateOne(
          { id },
          { $set: { status, failedAt: now } },
          { session },
        );
      } else {
        status =
          type === "checkout.session.expired"
            ? "Expired"
            : intent
              ? "Cancelled"
              : "Failed";
        await releaseInTransaction(id, session, status);
      }
    }
    await events.insertOne(
      { id: event.id, appointment: id, type, status, createdAt: now },
      { session },
    );
  });
}
export const webhook: RequestHandler = async (q, r) => {
  const stripe = stripeTest();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(
      q.body,
      q.header("stripe-signature") || "",
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    check(false, 400, "Invalid Stripe signature");
  }
  await apply(event);
  r.json({ received: true });
};
export function gateway(a: Express) {
  a.get("/api/payments", guard("user", "admin"), async (_, r) => {
    const u = r.locals.u;
    r.json(
      await c("payments")
        .find(u.role === "user" ? { patient: u.id } : {})
        .sort({ createdAt: -1 })
        .toArray(),
    );
  });
  a.get("/api/payments/:id", guard("user"), async (q, r) => {
    const p = await c("payments").findOne({
      id: z.uuid().parse(q.params.id),
      patient: r.locals.u.id,
    });
    check(p, 404);
    r.json({
      id: p.id,
      status: p.status,
      amount: p.amount,
      currency: p.currency,
    });
  });
  a.get("/api/admin/stripe-events/:id", guard("admin"), async (q, r) => {
    r.json(
      await c("stripeEvents")
        .find({ appointment: z.uuid().parse(q.params.id) })
        .sort({ createdAt: -1 })
        .toArray(),
    );
  });
  a.post("/api/pay/:id", guard("user"), async (q, r) => {
    z.object({})
      .strict()
      .parse(q.body ?? {});
    r.json(await checkout(z.uuid().parse(q.params.id), r.locals.u.id));
  });
}
