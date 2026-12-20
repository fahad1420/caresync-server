import { connectionUri } from "./atlas.js";
import { MongoClient, type ClientSession } from "mongodb";
import { z } from "zod";
export const env = z
  .object({
    MONGO_URI: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    WEB: z.url(),
    API: z.url(),
  })
  .parse(process.env);
export const submissionDb = "caresync_submission_demo";
if (process.env.RENDER === "true") {
  z.string().min(32).parse(process.env.GOOGLE_ALIAS_SECRET);
  if (
    !env.MONGO_URI.startsWith("mongodb+srv://") ||
    !URL.canParse(env.MONGO_URI) ||
    new URL(env.MONGO_URI).pathname !== "/" + submissionDb ||
    !new URL(env.MONGO_URI).hostname.endsWith(".mongodb.net") ||
    ![env.WEB, env.API].every(
      (value) =>
        value.startsWith("https://") && new URL(value).origin === value,
    )
  )
    throw Error(
      "Configure isolated Atlas caresync_submission_demo and exact HTTPS origins for Render",
    );
}
function connect() {
  try {
    return new MongoClient(connectionUri(env.MONGO_URI));
  } catch {
    throw Error("Invalid MongoDB connection settings");
  }
}
export const client = connect(),
  db = client.db(),
  c = (name: string) => db.collection<any>(name);
export const tx = <T>(fn: (s: ClientSession) => Promise<T>) =>
  client.withSession((s) => s.withTransaction(() => fn(s)));
export const stamp = () => ({ id: crypto.randomUUID(), createdAt: new Date() });
export async function setup() {
  const keys: Record<string, string> = {
    users: "email role",
    doctors: "name department",
    clinics: "name",
    departments: "name",
    slots: "doctor start end fee",
    appointments: "patient doctor slot status",
    payments: "patient doctor amount status",
    stripeEvents: "appointment type status",
    reviews: "doctor patient rating",
    prescriptions: "appointment patient doctor",
    consultationNotes: "appointment patient doctor",
    medicalRecords: "patient appointment doctor",
    messages: "appointment patient doctor body",
    savedSpecialists: "patient doctor",
    supportTickets: "email message",
    auditLogs: "actor action",
  };
  for (const [name, fields] of Object.entries(keys)) {
    const validator = {
      $jsonSchema: {
        bsonType: "object",
        required: ["id", "createdAt", ...fields.split(" ")],
        properties: {
          id: { bsonType: "string" },
          createdAt: { bsonType: "date" },
        },
      },
    };
    await db.createCollection(name, { validator }).catch((e) => {
      if (e.code !== 48) throw e;
    });
    await c(name).createIndex({ id: 1 }, { unique: true });
  }
  await c("users").createIndex({ email: 1 }, { unique: true });
  await c("doctors").createIndex({ active: 1, department: 1, city: 1, fee: 1 });
  await c("slots").createIndex({ doctor: 1, start: 1 }, { unique: true });
  await c("appointments").createIndex({ patient: 1, start: 1 });
  await c("appointments").createIndex({ doctor: 1, status: 1 });
  await c("payments").createIndex(
    { gateway: 1 },
    { unique: true, sparse: true },
  );
  await c("payments").createIndex(
    { stripeSession: 1 },
    { unique: true, sparse: true },
  );
  await c("stripeEvents").createIndex({ appointment: 1, createdAt: -1 });
  await c("messages").createIndex({ appointment: 1, createdAt: -1 });
  await c("savedSpecialists").createIndex(
    { patient: 1, doctor: 1 },
    { unique: true },
  );
}
