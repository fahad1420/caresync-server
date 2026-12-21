import { client, db, c, tx, stamp, submissionDb } from "./db.js";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";

// Run on demand only. Anchor weeks to Mondays in Dhaka to avoid duplicate
// time proposals when the command is repeated on a different day.
const day = 86400000;
const dhakaToday = Math.floor((Date.now() + 6 * 3600000) / day) * day;
const monday = dhakaToday - ((new Date(dhakaToday).getUTCDay() + 6) % 7) * day;
const apply = process.argv.includes("--apply");
try {
  assert.equal(db.databaseName, submissionDb);
  const result = await tx(async (session) => {
    const doctors = await c("doctors")
      .find(
        {
          registration: /^DEMO-00[2-9]$/,
          active: true,
          verification: "Approved",
        },
        { session },
      )
      .toArray();
    assert.equal(new Set(doctors.map((d) => d.registration)).size, 8);
    assert.equal(doctors.length, 8);
    const records = async (table: string) =>
      c(table).find({}, { session }).sort({ _id: 1 }).toArray();
    const appointments = await records("appointments"),
      payments = await records("payments");
    const existing = await records("slots");
    const additions = [];
    for (const d of doctors) {
      const index = Number(d.registration.slice(-1));
      const email =
        (index === 2 ? "doctor" : "doctor" + index) + "@caresync.com";
      assert.ok(
        await c("users").findOne(
          { id: d.id, email, role: "operator", suspended: { $ne: true } },
          { session },
        ),
      );
      const own = existing.filter((s) => s.doctor === d.id);
      for (let week = 0; week <= 12; week++) {
        for (const [offset, mode] of [
          [2, "Online"],
          [5, "In person"],
        ] as const) {
          const base =
            monday + (week * 7 + offset) * day + (index + 3) * 3600000;
          if (base <= Date.now()) continue;
          const start = new Date(base),
            end = new Date(base + 1800000);
          if (own.some((s) => s.start < end && s.end > start)) continue;
          additions.push({
            ...stamp(),
            doctor: d.id,
            doctorName: d.name,
            clinic: d.clinic,
            fee: d.fee,
            start,
            end,
            mode,
          });
        }
      }
    }
    if (apply && additions.length) {
      await c("slots").insertMany(additions, { session });
      const after = await records("slots");
      assert.equal(after.length, existing.length + additions.length);
      assert.ok(
        existing.every((s) =>
          after.some((a) => a.id === s.id && isDeepStrictEqual(s, a)),
        ),
      );
      assert.ok(isDeepStrictEqual(appointments, await records("appointments")));
      assert.ok(isDeepStrictEqual(payments, await records("payments")));
    }
    return {
      apply,
      doctors: doctors.length,
      previousSlots: existing.length,
      additions: additions.length,
      appointments: appointments.length,
      payments: payments.length,
    };
  });
  console.log(result);
} catch (error) {
  console.error(
    "Schedule extension stopped",
    error instanceof Error ? error.name : "unknown",
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
