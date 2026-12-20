import type { Express } from "express";
import { z } from "zod";
import { c, stamp } from "./db.js";
import { guard, check } from "./auth.js";
export const text = z.string().trim().max(100),
  mode = z.enum(["Online", "In person"]);
export const available = () => ({
  start: { $gt: new Date() },
  confirmed: { $ne: true },
  $or: [{ hold: null }, { expires: { $lte: new Date() } }],
});
export function catalog(a: Express) {
  a.get("/api/doctors", async (q, r) => {
    const {
      search,
      department,
      city,
      min,
      max,
      sort,
      page,
      limit,
      mode: m,
    } = z
      .object({
        search: text.optional(),
        department: text.optional(),
        city: text.optional(),
        min: z.coerce.number().nonnegative().default(0),
        max: z.coerce.number().nonnegative().default(100000),
        sort: z.enum(["rating", "fee", "highest"]).default("rating"),
        page: z.coerce.number().int().min(1).max(10000).default(1),
        limit: z.coerce.number().int().min(1).max(24).default(6),
        mode: mode.optional(),
      })
      .parse(q.query);
    const filter: any = {
      active: true,
      verification: "Approved",
      fee: { $gte: min, $lte: max },
    };
    if (city) filter.city = city;
    if (department) filter.department = department;
    if (m)
      filter.id = {
        $in: await c("slots").distinct("doctor", { ...available(), mode: m }),
      };
    if (search)
      filter.$or = ["name", "department", "city", "conditions", "clinic"].map(
        (k) => ({
          [k]: new RegExp(search.replace(/[^a-zA-Z0-9 ]/g, "."), "i"),
        }),
      );
    const d = c("doctors");
    const options = { collation: { locale: "en", strength: 2 } };
    r.json({
      page,
      limit,
      total: await d.countDocuments(filter, options),
      items: await d
        .find(filter, options)
        .sort({
          [sort === "rating" ? "rating" : "fee"]: sort === "fee" ? 1 : -1,
          id: 1,
        })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
    });
  });
  a.get("/api/doctors/:id", async (q, r) => {
    const d = await c("doctors").findOne({
      id: q.params.id,
      active: true,
      verification: "Approved",
    });
    check(d, 404);
    r.json({
      ...d,
      slots: await c("slots")
        .find(
          { ...available(), doctor: d.id },
          { projection: { hold: 0, expires: 0 } },
        )
        .sort({ start: 1 })
        .toArray(),
    });
  });
  for (const table of ["departments", "clinics"])
    a.get("/api/" + table, async (_, r) => {
      r.json(await c(table).find().toArray());
    });
  a.post("/api/contact", async (q, r) => {
    await c("supportTickets").insertOne({
      ...stamp(),
      ...z
        .object({
          name: text.min(2),
          email: z.email(),
          subject: text.min(2),
          message: z.string().min(3).max(2000),
        })
        .parse(q.body),
    });
    r.json({});
  });
  a.get("/api/saved", guard("user"), async (_, r) => {
    r.json(
      await c("doctors")
        .find({
          active: true,
          id: {
            $in: await c("savedSpecialists").distinct("doctor", {
              patient: r.locals.u.id,
            }),
          },
        })
        .toArray(),
    );
  });
  a.post("/api/saved", guard("user"), async (q, r) => {
    const key = {
      patient: r.locals.u.id,
      doctor: z.uuid().parse(q.body.doctor),
    };
    if (q.body.remove === true) await c("savedSpecialists").deleteOne(key);
    else {
      check(await c("doctors").findOne({ id: key.doctor, active: true }));
      await c("savedSpecialists").updateOne(
        key,
        { $setOnInsert: stamp() },
        { upsert: true },
      );
    }
    r.json({});
  });
}
