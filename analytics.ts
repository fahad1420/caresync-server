import { c } from "./db.js";
import { guard } from "./auth.js";
import type { Express } from "express";
export function analytics(a: Express) {
  for (const role of ["operator", "admin"])
    a.get("/api/analytics/" + role, guard(role), async (_, r) => {
      const filter = role === "operator" ? { doctor: r.locals.u.id } : {};
      const monthly = await c("appointments")
        .aggregate([
          { $match: filter },
          {
            $group: {
              _id: {
                $dateToString: {
                  date: "$start",
                  format: "%Y-%m",
                  timezone: "Asia/Dhaka",
                },
              },
              appointments: { $sum: 1 },
              revenue: {
                $sum: { $cond: [{ $eq: ["$verified", true] }, "$amount", 0] },
              },
            },
          },
          { $project: { _id: 0, month: "$_id", appointments: 1, revenue: 1 } },
          { $sort: { month: 1 } },
        ])
        .toArray();
      const [reviews] = await c("reviews")
        .aggregate([
          { $match: filter },
          { $group: { _id: null, rating: { $avg: "$rating" } } },
        ])
        .toArray();
      r.json({
        monthly,
        rating: reviews?.rating ?? null,
        total: monthly.reduce((s, m) => s + m.appointments, 0),
        revenue: monthly.reduce((s, m) => s + m.revenue, 0),
      });
    });
}
