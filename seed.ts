import { c, db, stamp, setup } from "./db.js";
import bcrypt from "bcryptjs";
import { doctor } from "./auth.js";
export async function seed() {
  if (
    !db.databaseName.endsWith("_demo") ||
    !process.env.ADMIN_PASSWORD ||
    !process.env.DEMO_PASSWORD
  )
    throw Error("Isolated _demo database and both passwords required");
  for (const password of [
    process.env.ADMIN_PASSWORD,
    process.env.DEMO_PASSWORD,
  ]) {
    if (
      password.length < 6 ||
      Buffer.byteLength(password) > 72 ||
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password)
    )
      throw Error("Seed passwords must meet the login requirements");
  }
  await setup();
  const hash = await bcrypt.hash(process.env.DEMO_PASSWORD, 12);
  for (const [i, name] of [
    "Demo Admin",
    "Demo Patient",
    "Dr. Nadia Karim",
    "Dr. Omar Hasan",
    "Dr. Laila Ahmed",
    "Dr. Arif Khan",
    "Dr. Zara Alam",
    "Dr. Sami Noor",
    "Dr. Rina Ali",
    "Dr. Nabil Sen",
  ].entries()) {
    const email =
        (["admin", "patient", "doctor"][i] || "doctor" + i) + "@caresync.com",
      role = ["admin", "user"][i] || "operator";
    const u = await c("users").findOneAndUpdate(
      { email },
      {
        $setOnInsert: {
          ...stamp(),
          role,
          name,
          version: 0,
          hash: i ? hash : await bcrypt.hash(process.env.ADMIN_PASSWORD, 12),
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    if (i < 2) continue;
    const department =
        i === 8
          ? "Orthopedics"
          : i === 9
            ? "General Medicine"
            : ["Neurology", "Pediatrics", "Cardiology", "Dermatology"][i % 4],
      city = i % 2 ? "Sylhet" : "Dhaka",
      clinic = city + " Demo Centre",
      fee = 500 + i * 100;
    for (const [table, label] of [
      ["departments", department],
      ["clinics", clinic],
    ])
      await c(table).updateOne(
        { name: label },
        { $setOnInsert: stamp() },
        { upsert: true },
      );
    await c("doctors").updateOne(
      { id: u.id },
      {
        $setOnInsert: {
          ...doctor(u),
          avatar: "/" + (1 + (Math.floor(i / 2) % 2) * 2 + (i % 2)) + ".jpg",
          department,
          city,
          clinic,
          fee,
          verification: "Approved",
          active: true,
          registration: "DEMO-00" + i,
          experience: i + 5 + " years",
          conditions:
            i === 8
              ? "joint pain"
              : i === 9
                ? "general checkup"
                : ["headache", "child health", "heart", "skin"][i % 4],
          qualifications: "MBBS, MD",
          rating: 4 + i / 10,
        },
      },
      { upsert: true },
    );
    for (let j = 1; j <= 4; j++) {
      const start = new Date();
      start.setUTCDate(start.getUTCDate() + j);
      start.setUTCHours(5 + i, 0, 0, 0);
      await c("slots").updateOne(
        { doctor: u.id, start },
        {
          $setOnInsert: {
            ...stamp(),
            end: new Date(+start + 1800000),
            doctorName: name,
            clinic,
            fee,
            mode: j % 2 ? "Online" : "In person",
          },
        },
        { upsert: true },
      );
    }
  }
}
