import { createHmac } from "node:crypto";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import type { RequestHandler, Express } from "express";
import { z } from "zod";
import { c, db, submissionDb, env, stamp, tx } from "./db.js";
export function check(
  ok: unknown,
  status = 400,
  message = "Invalid request",
): asserts ok {
  if (!ok) throw Object.assign(new Error(message), { status });
}
export const guard =
  (...roles: string[]): RequestHandler =>
  async (req, res, next) => {
    let id, version;
    try {
      ({ id, version } = jwt.verify(req.cookies.sid, env.JWT_SECRET) as any);
    } catch {
      check(false, 401, "Sign in required");
    }
    const u = await c("users").findOne(
      { id, version },
      { projection: { license: 0, hash: 0 } },
    );
    check(u, 401, "Session expired");
    check(
      !u.suspended && (!roles.length || roles.includes(u.role)),
      403,
      "Access denied",
    );
    res.locals.u = u;
    next();
  };
const name = z.string().trim().min(2).max(80),
  email = z.email().toLowerCase(),
  password = z
    .string()
    .min(6)
    .max(72)
    .regex(/[a-z]/)
    .regex(/[A-Z]/)
    .refine((v) => Buffer.byteLength(v) <= 72),
  avatar = z
    .url({ protocol: /^https$/ })
    .or(z.string().regex(/^\/[1-4]\.jpg$/))
    .or(z.literal(""))
    .default("");
export const doctor = (u: any) => ({
  ...stamp(),
  id: u.id,
  name: u.name,
  avatar: u.avatar,
  department: "General medicine",
  city: "Dhaka",
  clinic: "Independent",
  active: false,
  verification: "Pending",
  rating: 0,
  fee: 0,
});
// The public assignment database must not expose a real Google profile to demo admins.
export function demoGoogleIdentity(subject: string, secret: string) {
  const sub = createHmac("sha256", secret).update(subject).digest("hex");
  return {
    sub,
    email: "google-" + sub.slice(0, 32) + "@example.invalid",
    name: "Demo patient " + sub.slice(0, 6),
    avatar: "",
  };
}
export function auth(a: Express) {
  a.post("/api/auth/:method", async (req, res) => {
    const method = req.params.method;
    let u;
    if (method === "register") {
      const { password: p, ...data } = z
        .object({
          email,
          password,
          name,
          avatar,
          role: z.enum(["user", "operator"]),
        })
        .strict()
        .parse(req.body);
      check(
        !/^(admin|patient|doctor[0-9]*)@caresync\.com$|@example\.invalid$/i.test(
          data.email,
        ),
        403,
        "Reserved demo address",
      );
      u = { ...stamp(), ...data, hash: await bcrypt.hash(p, 12), version: 0 };
      const user = u;
      await tx(async (session) => {
        await c("users").insertOne(user, { session });
        if (user.role === "operator")
          await c("doctors").insertOne(doctor(user), { session });
      });
    } else if (method === "google") {
      const audience = process.env.GOOGLE_ID;
      check(audience, 503);
      const g = await new OAuth2Client()
        .verifyIdToken({ idToken: z.string().parse(req.body.token), audience })
        .then((t) => t.getPayload())
        .catch(() => null);
      check(g?.email_verified && g.email, 401);
      const identity =
        db.databaseName === submissionDb
          ? demoGoogleIdentity(
              g.sub,
              z.string().min(32).parse(process.env.GOOGLE_ALIAS_SECRET),
            )
          : {
              sub: g.sub,
              email: g.email.toLowerCase(),
              name: g.name || g.email,
              avatar: g.picture,
            };
      u = await c("users").findOneAndUpdate(
        { sub: identity.sub },
        { $setOnInsert: { ...stamp(), ...identity, role: "user", version: 0 } },
        { upsert: true, returnDocument: "after" },
      );
    } else {
      check(method === "login");
      const data = z.object({ email, password }).parse(req.body);
      u = await c("users").findOne({ email: data.email });
      check(
        u?.hash && (await bcrypt.compare(data.password, u.hash)),
        401,
        "Check your credentials",
      );
    }
    check(u && !u.suspended, 403);
    res
      .cookie(
        "sid",
        jwt.sign({ id: u.id, version: u.version }, env.JWT_SECRET, {
          expiresIn: "8h",
        }),
        {
          httpOnly: true,
          secure: env.WEB.startsWith("https:"),
          sameSite: "lax",
          maxAge: 28800000,
        },
      )
      .json({ role: u.role });
  });
  a.post("/api/logout", guard(), async (_, r) => {
    await c("users").updateOne({ id: r.locals.u.id }, { $inc: { version: 1 } });
    r.clearCookie("sid").json({});
  });
  a.get("/api/me", (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    if (req.query.optional === "1" && !req.cookies.sid) {
      res.status(204).end();
      return;
    }
    next();
  }, guard(), (_, r) => {
    const { hash, license, sub, _id, version, ...data } = r.locals.u;
    r.json(data);
  });
  a.post("/api/profile", guard(), async (q, r) => {
    const data = z
      .object({
        name,
        phone: z.string().max(30),
        bio: z.string().max(800),
        avatar,
      })
      .parse(q.body);
    const id = r.locals.u.id;
    await c("users").updateOne({ id }, { $set: data });
    await c("doctors").updateOne(
      { id },
      { $set: { name: data.name, avatar: data.avatar, bio: data.bio } },
    );
    r.json(data);
  });
}
