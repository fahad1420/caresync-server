import { c, stamp, tx } from "./db.js";
import { guard, check } from "./auth.js";
import { available, mode } from "./catalog.js";
import { z } from "zod";
import type { Express } from "express";
export function slots(a: Express) {
  a.get("/api/slots", guard("operator"), async (_, r) => {
    r.json(
      await c("slots")
        .find({ doctor: r.locals.u.id })
        .sort({ start: 1 })
        .toArray(),
    );
  });
  a.get("/api/slots/:id", guard("user"), async (q, r) => {
    const s = await c("slots").findOne(
      { ...available(), id: q.params.id },
      { projection: { hold: 0, expires: 0 } },
    );
    check(s, 409);
    r.json(s);
  });
  a.post("/api/slots", guard("operator"), async (q, r) => {
    const doctor = r.locals.u.id,
      id = z.uuid().optional().parse(q.body.id);
    await tx(async (session) => {
      // Serialize even disjoint inserts on one doctor document to avoid write skew.
      const d = await c("doctors").findOneAndUpdate(
        { id: doctor, active: true },
        { $inc: { revision: 1 } },
        { session },
      );
      check(d, 403, "Approval required");
      if (id)
        check(
          (
            await c("slots").deleteOne(
              { ...available(), id, doctor },
              { session },
            )
          ).deletedCount,
          409,
        );
      if (id && q.body.remove === true) return;
      const data = z
        .object({
          start: z.iso.datetime().transform((v) => new Date(v)),
          end: z.iso.datetime().transform((v) => new Date(v)),
          fee: z.coerce.number().int().min(10).max(100000),
          mode,
        })
        .parse(q.body);
      check(data.start > new Date() && data.end > data.start);
      check(
        !(await c("slots").findOne(
          { doctor, start: { $lt: data.end }, end: { $gt: data.start } },
          { session },
        )),
        409,
        "Schedule conflict",
      );
      await c("slots").insertOne(
        { ...stamp(), ...data, doctor, doctorName: d.name, clinic: d.clinic },
        { session },
      );
    });
    r.json({});
  });
}
