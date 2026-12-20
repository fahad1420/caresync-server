import express from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { ZodError } from "zod";
import { db, env, setup } from "./db.js";
import { auth } from "./auth.js";
import { slots } from "./slots.js";
import { appointments, expire } from "./appointments.js";
import { admin } from "./admin.js";
import { catalog } from "./catalog.js";
import { gateway, webhook } from "./gateway.js";
import { analytics } from "./analytics.js";
import { documents } from "./documents.js";
import { assistant } from "./assistant.js";
import { consultation } from "./consultation.js";
import { video } from "./video.js";
await setup();
const a = express();
a.set("trust proxy", 1);
a.use(helmet(), cookieParser(), rateLimit({ limit: 250, windowMs: 60000 }));
a.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json", limit: "256kb" }),
  webhook,
);
a.use(express.json({ limit: "2mb" }), express.urlencoded({ extended: false }));
a.use((q, r, next) => {
  r.set("Cache-Control", "private, no-store");
  if (q.method !== "GET" && q.headers.origin !== env.WEB) {
    r.sendStatus(403);
    return;
  }
  next();
});
a.use("/api/auth", rateLimit({ limit: 15, windowMs: 60000 }));
a.get("/api/health", async (_, r) => {
  await db.command({ ping: 1 });
  r.json({ ok: true });
});
for (const register of [
  auth,
  slots,
  appointments,
  admin,
  catalog,
  gateway,
  analytics,
  documents,
  assistant,
  consultation,
  video,
])
  register(a);
const errors: express.ErrorRequestHandler = (e, q, r, next) => {
  const status =
    e instanceof ZodError ? 400 : e.code === 11000 ? 409 : e.status || 500;
  r.status(status).json({
    error:
      e instanceof ZodError
        ? e.issues[0].message
        : e.code === 11000
          ? "Duplicate record"
          : e.status && e.constructor === Error
            ? e.message
            : "Request failed",
  });
};
a.use(errors);
export const server = a.listen(Number(process.env.PORT || 4000));
setInterval(
  () => expire().catch(() => console.error("Reservation cleanup failed")),
  30000,
).unref();
