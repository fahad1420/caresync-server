import { c, tx, stamp } from "./db.js";
import { guard, check } from "./auth.js";
import { z } from "zod";
import type { Express } from "express";
export function consultation(a: Express) {
  a.post("/api/consult/:id", guard("user", "operator"), async (q, r) => {
    const u = r.locals.u,
      id = z.uuid().parse(q.params.id);
    const data = z
      .discriminatedUnion("kind", [
        z.object({
          kind: z.literal("message"),
          body: z.string().trim().min(1).max(1000),
        }),
        z.object({ kind: z.literal("history"), body: z.string().max(2000) }),
        z.object({
          kind: z.literal("rating"),
          rating: z.coerce.number().int().min(1).max(5),
        }),
      ])
      .parse(q.body);
    await tx(async (session) => {
      const b = await c("appointments").findOneAndUpdate(
        { id, [u.role === "user" ? "patient" : "doctor"]: u.id },
        { $inc: { revision: 1 } },
        { session },
      );
      check(b, 403);
      const key = { patient: b.patient, doctor: b.doctor, appointment: id };
      if (data.kind === "rating") {
        check(u.role === "user" && b.status === "Completed", 403);
        await c("reviews").updateOne(
          key,
          { $setOnInsert: stamp(), $set: { rating: data.rating } },
          { session, upsert: true },
        );
        const [avg] = await c("reviews")
          .aggregate(
            [
              { $match: { doctor: b.doctor } },
              { $group: { _id: null, value: { $avg: "$rating" } } },
            ],
            { session },
          )
          .toArray();
        await c("doctors").updateOne(
          { id: b.doctor },
          { $set: { rating: Number(avg.value.toFixed(1)) } },
          { session },
        );
      } else {
        check(["Confirmed", "In-Progress"].includes(b.status), 409);
        if (data.kind === "history") {
          check(u.role === "user", 403);
          await c("medicalRecords").updateOne(
            key,
            { $setOnInsert: stamp(), $set: { body: data.body } },
            { session, upsert: true },
          );
        } else {
          check(b.mode === "Online" && b.status === "In-Progress", 403);
          await c("messages").insertOne(
            { ...stamp(), ...key, author: u.name, body: data.body },
            { session },
          );
        }
      }
    });
    r.json({});
  });
  a.get("/api/consult/:id", guard("user", "operator"), async (q, r) => {
    const u = r.locals.u,
      appointment = q.params.id;
    const b = await c("appointments").findOne({
      id: appointment,
      [u.role === "user" ? "patient" : "doctor"]: u.id,
      status: { $in: ["Confirmed", "In-Progress"] },
    });
    check(b, 403);
    r.json({
      history: (await c("medicalRecords").findOne({ appointment }))?.body,
      messages: await c("messages")
        .find({ appointment })
        .sort({ createdAt: -1 })
        .limit(100)
        .toArray(),
    });
  });
}
