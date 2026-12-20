import { cleanImage } from "./images.js";
import { c, tx, stamp } from "./db.js";
import { guard, check, doctor } from "./auth.js";
import { text } from "./catalog.js";
import { z } from "zod";
import type { Express } from "express";
export function admin(a: Express) {
  a.post("/api/application", guard("operator"), async (q, r) => {
    const { license: source, ...data } = z
      .object({
        license: z
          .string()
          .max(1400000)
          .regex(/^data:image\/(png|jpeg);base64,[a-zA-Z0-9+/=]+$/),
        department: text.min(2),
        registration: text.min(2),
        qualifications: text.min(2),
        experience: text.min(1),
        clinic: text.min(2),
        city: text.min(2),
        fee: z.coerce.number().int().positive(),
      })
      .parse(q.body);
    const license =
      "data:image/jpeg;base64," + (await cleanImage(source, 2000));
    const id = r.locals.u.id;
    await tx(async (session) => {
      await c("users").updateOne({ id }, { $set: { license } }, { session });
      await c("doctors").updateOne(
        { id },
        { $set: { ...data, verification: "Pending", active: false } },
        { session },
      );
    });
    r.json({});
  });
  a.use("/api/admin", guard("admin"));
  a.get("/api/admin/overview", async (_, r) => {
    const users = await c("users")
      .find({}, { projection: { hash: 0, license: 0, sub: 0 } })
      .toArray();
    r.json({
      users,
      activeAppointments: await c("appointments").countDocuments({
        verified: true,
        status: { $in: ["Confirmed", "In-Progress"] },
      }),
      doctors: await c("doctors")
        .aggregate([
          {
            $lookup: {
              from: "users",
              localField: "id",
              foreignField: "id",
              pipeline: [
                { $match: { role: "operator" } },
                {
                  $project: {
                    _id: 0,
                    hasLicense: { $ne: [{ $ifNull: ["$license", ""] }, ""] },
                  },
                },
              ],
              as: "owner",
            },
          },
          { $unwind: "$owner" },
          { $set: { hasLicense: "$owner.hasLicense" } },
          { $unset: "owner" },
        ])
        .toArray(),
      specialties: await c("doctors")
        .aggregate([
          { $match: { active: true } },
          { $sortByCount: "$department" },
          { $limit: 5 },
        ])
        .toArray(),
      logs: await c("auditLogs")
        .find()
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray(),
      tickets: await c("supportTickets").find().toArray(),
    });
  });
  a.get("/api/admin/license/:id", async (q, r) => {
    const u = await c("users").findOne({ id: q.params.id, role: "operator" });
    check(u?.license, 404);
    r.json({ license: u.license });
  });
  a.post("/api/admin/manage", async (q, r) => {
    const { id, action, value } = z
      .object({
        id: z.uuid().optional(),
        action: z.enum([
          "Approved",
          "Rejected",
          "suspend",
          "restore",
          "user",
          "operator",
          "admin",
          "clinics",
          "departments",
        ]),
        value: text.optional(),
      })
      .parse(q.body);
    const actor = r.locals.u.id;
    check(id !== actor, 403);
    await tx(async (session) => {
      if (action === "clinics" || action === "departments") {
        if (id) await c(action).deleteOne({ id }, { session });
        else {
          check(value);
          await c(action).insertOne({ ...stamp(), name: value }, { session });
        }
      } else {
        check(id);
        const u = await c("users").findOne({ id }, { session });
        check(u, 404);
        if (["Approved", "Rejected"].includes(action)) {
          check(u.role === "operator" && u.license);
          await c("doctors").updateOne(
            { id },
            {
              $set: {
                verification: action,
                active: action === "Approved" && !u.suspended,
              },
            },
            { session },
          );
        } else {
          await c("locks").updateOne(
            { _id: "admin" },
            { $inc: { revision: 1 } },
            { session, upsert: true },
          );
          check(
            await c("users").findOne(
              { id: actor, role: "admin", suspended: { $ne: true } },
              { session },
            ),
            403,
          );
          const change = ["restore", "suspend"].includes(action)
            ? { suspended: action === "suspend" }
            : { role: action };
          await c("users").updateOne(
            { id },
            { $set: change, $inc: { version: 1 } },
            { session },
          );
          if (action === "operator" && u.role !== "operator")
            await c("doctors").updateOne(
              { id },
              { $setOnInsert: doctor(u) },
              { session, upsert: true },
            );
          if (action === "restore" && u.role === "operator") {
            await c("doctors").updateOne(
              { id, verification: "Approved" },
              { $set: { active: true } },
              { session },
            );
          } else if (action === "suspend") {
            await c("doctors").updateOne(
              { id },
              { $set: { active: false } },
              { session },
            );
          } else if (action !== "restore")
            await c("doctors").updateOne(
              { id },
              { $set: { active: false, verification: "Pending" } },
              { session },
            );
        }
      }
      await c("auditLogs").insertOne(
        { ...stamp(), actor, action, target: id, value },
        { session },
      );
    });
    r.json({});
  });
}
