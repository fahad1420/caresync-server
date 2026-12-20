import { c, stamp, tx } from "./db.js";
import { guard, check } from "./auth.js";
import { available } from "./catalog.js";
import { z } from "zod";
import type { Express } from "express";
import type { ClientSession } from "mongodb";
import { closeSession } from "./checkout.js";
export async function releaseInTransaction(
  id: string,
  session: ClientSession,
  status: string,
  patient?: string,
) {
  const b = await c("appointments").findOneAndUpdate(
    { id, status: "Pending", ...(patient ? { patient } : {}) },
    { $set: { status: "Cancelled" } },
    { session },
  );
  if (!b) {
    check(!patient, 409);
    return;
  }
  await c("slots").updateOne(
    { hold: id, confirmed: { $ne: true } },
    { $unset: { hold: "", expires: "" } },
    { session },
  );
  await c("payments").updateOne(
    { id, status: { $in: ["Pending", "Failed"] } },
    { $set: { status, closedAt: new Date() } },
    { session },
  );
  await c("payments").updateOne(
    { id, stripeSession: { $exists: true }, gateway: { $exists: false } },
    { $set: { closePending: true } },
    { session },
  );
}
export async function release(id: string, patient?: string) {
  await tx((session) =>
    releaseInTransaction(
      id,
      session,
      patient ? "Cancelled" : "Expired",
      patient,
    ),
  );
  if (patient) await closeSession(id);
}
export async function expire() {
  for (const id of await c("appointments").distinct("id", {
    status: "Pending",
    expires: { $lte: new Date() },
  }))
    await release(id);
  for (const id of await c("payments").distinct("id", { closePending: true }))
    await closeSession(id);
}
export function appointments(a: Express) {
  a.get("/api/appointments", guard(), async (_, r) => {
    const { role, id } = r.locals.u;
    r.json(
      await c("appointments")
        .find(
          role === "admin"
            ? {}
            : role === "user"
              ? { patient: id }
              : { doctor: id },
          {
            projection:
              role === "admin"
                ? { symptoms: 0, notes: 0, prescription: 0 }
                : { _id: 0 },
          },
        )
        .sort({ start: -1 })
        .toArray(),
    );
  });
  a.post("/api/appointments", guard("user"), async (q, r) => {
    const u = r.locals.u,
      { slot, symptoms } = z
        .object({ slot: z.uuid(), symptoms: z.string().max(1500).default("") })
        .parse(q.body);
    const b = stamp(),
      expires = new Date(Date.now() + 600000);
    await tx(async (session) => {
      const s = await c("slots").findOneAndUpdate(
        { ...available(), id: slot },
        { $set: { hold: b.id, expires } },
        { session },
      );
      check(s, 409, "Slot unavailable");
      const d = await c("doctors").findOneAndUpdate(
        { id: s.doctor, active: true, verification: "Approved" },
        { $inc: { revision: 1 } },
        { session },
      );
      check(d, 409);
      const common = {
        ...b,
        patient: u.id,
        doctor: d.id,
        amount: s.fee,
        currency: "BDT",
        status: "Pending",
      };
      await c("appointments").insertOne(
        {
          ...common,
          slot,
          expires,
          symptoms,
          patientName: u.name,
          doctorName: d.name,
          registration: d.registration,
          start: s.start,
          end: s.end,
          mode: s.mode,
          clinic: d.clinic,
        },
        { session },
      );
      await c("payments").insertOne(
        { ...common, appointment: b.id },
        { session },
      );
    });
    r.json(b);
  });
  a.post("/api/appointments/:id", guard("user", "operator"), async (q, r) => {
    const u = r.locals.u,
      id = z.uuid().parse(q.params.id);
    if (u.role === "user") await release(id, u.id);
    else {
      const { status, notes, prescription } = z
        .object({
          status: z.enum(["In-Progress", "Completed"]),
          notes: z.string().max(4000).default(""),
          prescription: z.string().max(4000).default(""),
        })
        .parse(q.body);
      await tx(async (session) => {
        const b = await c("appointments").findOneAndUpdate(
          {
            id,
            doctor: u.id,
            status: status === "Completed" ? "In-Progress" : "Confirmed",
          },
          { $set: { status, notes, prescription, attended: true } },
          { session },
        );
        check(b, 409);
        if (status === "Completed")
          for (const [table, body] of Object.entries({
            consultationNotes: notes,
            prescriptions: prescription,
          }))
            await c(table).insertOne(
              {
                ...stamp(),
                appointment: id,
                patient: b.patient,
                doctor: u.id,
                body,
              },
              { session },
            );
      });
    }
    r.json({});
  });
}
