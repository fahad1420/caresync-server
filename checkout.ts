import Stripe from "stripe";
import { check } from "./auth.js";
import { c, env } from "./db.js";

let instance: Stripe | undefined;
export function stripeTest() {
  const key = process.env.STRIPE_SECRET_KEY;
  check(
    key?.startsWith("sk_test_") &&
      process.env.STRIPE_WEBHOOK_SECRET?.startsWith("whsec_"),
    503,
    "Stripe test configuration required",
  );
  return (instance ??= new Stripe(key!, {
    timeout: 10000,
    maxNetworkRetries: 1,
  }));
}
export function minorUnits(amount: number, currency: string) {
  check(
    currency === "BDT" &&
      Number.isSafeInteger(amount) &&
      amount > 0 &&
      amount * 100 <= 99999999,
    400,
    "Invalid BDT fee",
  );
  return amount * 100;
}
export async function closeSession(id: string) {
  const p = await c("payments").findOne({ id, closePending: true });
  if (!p?.stripeSession) return;
  try {
    const sessions = stripeTest().checkout.sessions;
    const result = await sessions
      .expire(p.stripeSession)
      .catch(() => sessions.retrieve(p.stripeSession));
    if (result.status !== "open")
      await c("payments").updateOne({ id }, { $unset: { closePending: "" } });
  } catch {
    /* Retry on the next reservation sweep. */
  }
}
export async function checkout(id: string, patient: string) {
  const b = await c("appointments").findOne({
    id,
    patient,
    status: "Pending",
    expires: { $gt: new Date() },
  });
  check(b, 409, "Reservation unavailable");
  const p = await c("payments").findOne({
    id,
    patient,
    appointment: id,
    doctor: b.doctor,
    amount: b.amount,
    currency: b.currency,
    status: { $in: ["Pending", "Failed"] },
  });
  check(p && !p.gateway, 409);
  const amount = minorUnits(p.amount, p.currency);
  const slot = await c("slots").findOne({
    id: b.slot,
    doctor: b.doctor,
    fee: b.amount,
    hold: id,
    confirmed: { $ne: true },
    start: { $gt: new Date() },
    expires: { $gt: new Date() },
  });
  check(
    slot &&
      (await c("doctors").findOne({
        id: b.doctor,
        active: true,
        verification: "Approved",
      })),
    409,
    "Slot unavailable",
  );
  const sessions = stripeTest().checkout.sessions;
  const metadata = { appointment: id };
  // All retries use the same Stripe idempotency key and immutable fee snapshot.
  const s = await (
    p.stripeSession
      ? sessions.retrieve(p.stripeSession)
      : sessions.create(
          {
            mode: "payment",
            allowed_payment_method_types: ["card"],
            client_reference_id: id,
            metadata,
            payment_intent_data: { metadata },
            adaptive_pricing: { enabled: false },
            line_items: [
              {
                quantity: 1,
                price_data: {
                  currency: "bdt",
                  unit_amount: amount,
                  product_data: { name: "CareSync consultation (test)" },
                },
              },
            ],
            success_url: env.WEB + "/payment/success?booking=" + id,
            cancel_url: env.WEB + "/payment/cancel?booking=" + id,
          },
          { idempotencyKey: "caresync-checkout-" + id },
        )
  ).catch(() => null);
  check(
    s &&
      !s.livemode &&
      s.id.startsWith("cs_test_") &&
      s.status === "open" &&
      s.url &&
      new URL(s.url).origin === "https://checkout.stripe.com" &&
      s.amount_total === amount &&
      s.currency === "bdt" &&
      s.client_reference_id === id,
    502,
    "Stripe test checkout unavailable. Check payment history before retrying.",
  );
  const saved = await c("payments").findOneAndUpdate(
    { id, $or: [{ stripeSession: null }, { stripeSession: s.id }] },
    { $set: { provider: "Stripe", stripeSession: s.id } },
    { returnDocument: "after" },
  );
  check(saved, 409);
  if (
    !["Pending", "Failed"].includes(saved.status) ||
    b.expires <= new Date()
  ) {
    await c("payments").updateOne({ id }, { $set: { closePending: true } });
    await closeSession(id);
    check(false, 409, "Reservation no longer available");
  }
  return { url: s.url };
}
