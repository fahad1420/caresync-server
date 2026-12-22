import sharp from "sharp";
import jwt from "jsonwebtoken";
import assert from "node:assert/strict";
const origin = "http://localhost:3000",
  password = "Test" + crypto.randomUUID();
Object.assign(process.env, {
  WEB: origin,
  API: "http://localhost:4197",
  PORT: "4197",
  ADMIN_PASSWORD: password,
  DEMO_PASSWORD: password,
  JWT_SECRET: crypto.randomUUID(),
});
const { cluster, server } = await import("./demo.js");
const { cleanImage } = await import("./images.js");
await assert.rejects(cleanImage("data:image/png;base64,AAAA", 512));
const { client } = await import("./db.js");
const { stripeTest, minorUnits } = await import("./checkout.js");
async function call(path: string, cookie = "", data?: any, status = 200) {
  const r = await fetch(process.env.API + "/api/" + path, {
    headers: { origin, cookie, "content-type": "application/json" },
    method: data ? "POST" : "GET",
    body: JSON.stringify(data),
  });
  if (status) assert.equal(r.status, status, path + " " + r.status);
  return r;
}
async function login(name: string) {
  return (
    await call("auth/login", "", { email: name + "@caresync.com", password })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
}
try {
  const { demoGoogleIdentity } = await import("./auth.js");
  const subject = crypto.randomUUID();
  const alias = demoGoogleIdentity(subject, password);
  assert.ok(!JSON.stringify(alias).includes(subject));
  assert.deepEqual(alias, demoGoogleIdentity(subject, password));
  assert.notEqual(
    alias.sub,
    demoGoogleIdentity(subject, crypto.randomUUID()).sub,
  );
  await call(
    "auth/register",
    "",
    {
      name: "Example",
      email: "admin@caresync.com",
      role: "user",
      password,
      avatar: "",
    },
    403,
  );
  const p = await login("patient"),
    d = await login("doctor"),
    admin = await login("admin");
  for (const path of ["admin/overview", "slots", "appointments"])
    await call(path, "", undefined, 401);
  await call("admin/overview", d, undefined, 403);
  await call("slots", p, undefined, 403);
  await call("appointments", d, {}, 403);
  await call("admin/overview", p, undefined, 403);
  for (const session of [admin, d]) await call("saved", session, undefined, 403);
  await call("me", "sid=invalid", undefined, 401);
  await call("me", "", undefined, 401);
  await call("me?optional=1", "", undefined, 204);
  await call("me?optional=1", "sid=invalid", undefined, 401);
  await call("me?optional=1", p);
  const claims = jwt.decode(p.slice(4)) as jwt.JwtPayload;
  const expiredToken = jwt.sign({ id: claims.id, version: claims.version },
    process.env.JWT_SECRET!, { expiresIn: -60 });
  await call("me", "sid=" + expiredToken, undefined, 401);
  const summary = async () =>
    (await (await call("admin/overview", admin)).json()) as {
      activeAppointments: number;
    };
  assert.equal((await summary()).activeAppointments, 0);
  const departments = (await (await call("departments", admin)).json()) as {
    name: string;
  }[];
  assert.deepEqual(departments.map((d) => d.name).sort(), [
    "Cardiology",
    "Dermatology",
    "General Medicine",
    "Neurology",
    "Orthopedics",
    "Pediatrics",
  ]);
  const list: any = await (
    await call(
      "doctors?department=cardiology&min=600&max=1200&city=dHaKa&sort=fee&page=2&limit=1",
    )
  ).json();
  assert.equal(list.total, 2);
  assert.equal(list.items[0].fee, 1100);
  for (const mode of ["Online", "In%20person"]) {
    const result: any = await (await call(
      "doctors?search=Nadia&department=cardiology&city=dhaka&min=700&max=700&sort=fee&limit=1&page=1&mode=" + mode,
    )).json();
    assert.equal(result.total, 1);
    assert.equal(result.items[0].name, "Dr. Nadia Karim");
  }
  const [slot, second]: any = await (await call("slots", d)).json();
  await call(
    "slots",
    d,
    {
      ...slot,
      id: undefined,
      start: new Date(Date.parse(slot.start) + 5000).toISOString(),
    },
    409,
  );
  const extra = {
    start: new Date(Date.now() + 180 * 86400000).toISOString(),
    end: new Date(Date.now() + 180 * 86400000 + 1800000).toISOString(),
    mode: "Online", fee: 740,
  };
  const findExtra = async () => ((await (await call("slots", d)).json()) as any[])
    .find((s) => s.start === extra.start);
  await call("slots", d, extra);
  const added = await findExtra();
  assert.equal(added.doctor, slot.doctor);
  await call("slots", d, { ...extra, id: added.id, fee: 750 });
  const edited = await findExtra();
  assert.equal(edited.fee, 750);
  await call("slots", d, { id: edited.id, remove: true });
  assert.equal(await findExtra(), undefined);
  const attempts = await Promise.all(
    Array.from({ length: 12 }, () =>
      call("appointments", p, { slot: slot.id }, 0),
    ),
  );
  assert.deepEqual(attempts.map((x) => x.status).sort(), [
    200,
    ...Array(11).fill(409),
  ]);
  const { id }: any = await attempts.find((x) => x.ok)!.json();
  assert.equal(minorUnits(700, "BDT"), 70000);
  assert.throws(() => minorUnits(2.5, "BDT"));
  assert.throws(() => minorUnits(400, "USD"));
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + crypto.randomUUID();
  process.env.STRIPE_SECRET_KEY = "sk_live_invalid";
  assert.throws(() => stripeTest());
  process.env.STRIPE_SECRET_KEY = "sk_test_" + crypto.randomUUID();
  const sdk = stripeTest(),
    sessions = new Map<string, any>(),
    keys = new Set<string>();
  Object.assign(sdk.checkout.sessions, {
    create: async (params: any, opts: any) => {
      const booking = params.client_reference_id;
      assert.equal(opts.idempotencyKey, "caresync-checkout-" + booking);
      keys.add(opts.idempotencyKey);
      assert.equal(params.line_items[0].price_data.currency, "bdt");
      assert.deepEqual(params.metadata, { appointment: booking });
      assert.deepEqual(params.payment_intent_data.metadata, params.metadata);
      const sid = "cs_test_" + booking;
      const s = {
        id: sid,
        object: "checkout.session",
        client_reference_id: booking,
        mode: "payment",
        metadata: params.metadata,
        livemode: false,
        currency: "bdt",
        amount_total: params.line_items[0].price_data.unit_amount,
        status: "open",
        url: "https://checkout.stripe.com/c/pay/" + sid,
      };
      sessions.set(sid, s);
      return s;
    },
    retrieve: async (sid: string) => sessions.get(sid),
    expire: async (sid: string) => {
      const s = sessions.get(sid);
      s.status = "expired";
      return s;
    },
  });
  const send = async (
    type: string,
    object: any,
    eventId = crypto.randomUUID(),
    bad = false,
    live = false,
  ) => {
    const payload = JSON.stringify({
      id: eventId,
      type,
      livemode: live,
      data: { object },
    });
    const signature = sdk.webhooks.generateTestHeaderString({
      payload,
      secret: process.env.STRIPE_WEBHOOK_SECRET!,
    });
    return (
      await fetch(process.env.API + "/api/stripe/webhook", {
        method: "POST",
        headers: {
          "stripe-signature": signature,
          "content-type": "application/json",
        },
        body: bad ? payload + " " : payload,
      })
    ).status;
  };
  const paid = (booking: string) => ({
    ...sessions.get("cs_test_" + booking),
    status: "complete",
    payment_status: "paid",
    payment_intent: "pi_" + booking,
  });
  await call("pay/" + id, p, { amount: 1 }, 400);
  await call("pay/" + id, d, {}, 403);
  await Promise.all([call("pay/" + id, p, {}), call("pay/" + id, p, {})]);
  await call("pay/" + id, p, {});
  assert.equal(keys.size, 1);
  const v = paid(id),
    success = "checkout.session.completed";
  assert.equal(v.amount_total, slot.fee * 100);
  assert.equal(await send(success, v, undefined, true), 400);
  assert.equal(await send(success, v, undefined, false, true), 400);
  for (const change of [
    { amount_total: 1 },
    { currency: "usd" },
    { id: "cs_test_wrong" },
    { livemode: true },
  ])
    assert.equal(await send(success, { ...v, ...change }), 400);
  const intent = {
    object: "payment_intent",
    id: v.payment_intent,
    amount: v.amount_total,
    currency: "bdt",
    livemode: false,
    metadata: v.metadata,
  };
  assert.equal(await send("payment_intent.payment_failed", intent), 200);
  const status = async (key: string) =>
    ((await (await call("payments/" + key, p)).json()) as any).status;
  assert.equal(await status(id), "Failed");
  await call("pay/" + id, p, {});
  const eventId = crypto.randomUUID();
  assert.deepEqual(
    await Promise.all([send(success, v, eventId), send(success, v, eventId)]),
    [200, 200],
  );
  assert.equal(await send(success, v), 200);
  assert.equal(await send("payment_intent.payment_failed", intent), 200);
  assert.equal(await status(id), "Verified");
  const events: any = await (
    await call("admin/stripe-events/" + id, admin)
  ).json();
  assert.equal(events.filter((x: any) => x.id === eventId).length, 1);
  await call("admin/stripe-events/" + id, p, undefined, 403);
  await call("pay/" + id, p, {}, 409);
  const stats: any = await (await call("analytics/operator", d)).json();
  assert.equal(stats.revenue, slot.fee);
  assert.equal(stats.total, 1);
  assert.equal(stats.monthly[0].appointments, 1);
  assert.equal(stats.monthly[0].revenue, slot.fee);
  const { documentPatient } = await import("./documents.js");
  assert.equal(documentPatient("Demo patient 4f49f9"), "");
  assert.equal(documentPatient("Demo patient 4f49f9", "Nila Roy"), "Nila Roy");
  assert.equal(documentPatient("Nila Roy", "New Name"), "Nila Roy");
  const receipt = await call("pdf/invoice/" + id, p);
  assert.match(receipt.headers.get("content-type") || "", /application\/pdf/);
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = getDocument({
    data: new Uint8Array(await receipt.arrayBuffer()),
    useSystemFonts: true,
  });
  try {
    const pdf = await task.promise;
    assert.equal(pdf.numPages, 1);
    const page = await pdf.getPage(1);
    const copy = (await page.getTextContent()).items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ");
    assert.doesNotMatch(copy, /Demo patient/i);
    for (const expected of [
      id,
      slot.doctorName,
      "APPOINTMENT",
      "Registration: DEMO-002",
      slot.mode,
      "Consultation fee BDT " + slot.fee,
      "Total paid BDT " + slot.fee,
      "Verified sandbox transaction",
      "pi_" + id,
      "Paid on",
    ])
      assert.ok(copy.includes(expected), "Missing invoice field: " + expected);
  } finally {
    await task.destroy();
  }
  const b: any = await (
    await call("appointments", p, { slot: second.id })
  ).json();
  await call("pay/" + b.id, p, {});
  await call("appointments/" + b.id, p, {});
  assert.equal(await status(b.id), "Cancelled");
  assert.equal(sessions.get("cs_test_" + b.id).status, "expired");
  await call("saved", p, { doctor: slot.doctor });
  await call("saved", p, { doctor: slot.doctor });
  assert.equal(((await (await call("saved", p)).json()) as any[]).length, 1);
  const danger = await (
    await call("chat", "", { messages: ["chest pain"], consent: true })
  ).json();
  assert.equal(danger.urgent, true);
  assert.deepEqual(danger.items, []);
  const identity = await (
    await call("chat", "", { messages: ["আপনি কে?"], consent: true })
  ).json();
  assert.match(identity.answer, /CareSync Assistant/);
  const ask = (latest: string, status = 200) =>
    call(
      "chat",
      "",
      { messages: ["What does a neurologist do?", latest], consent: true },
      status,
    );
  assert.match((await (await ask("hi")).json()).answer, /Hello/);
  const originalFetch = globalThis.fetch;
  const priorKey = process.env.GEMINI_KEY,
    priorModel = process.env.GEMINI_MODEL;
  process.env.GEMINI_KEY = "test-only";
  process.env.GEMINI_MODEL = "fixture";
  const reply = {
    answer: "Sample answer",
    urgent: false,
    department: "Neurology",
  };
  let payload: unknown = reply;
  globalThis.fetch = async (url, init) => {
    if (!String(url).startsWith("https://generativelanguage.googleapis.com/"))
      return originalFetch(url, init);
    const body = JSON.parse(String(init?.body));
    assert.equal(body.generationConfig.responseSchema.type, "OBJECT");
    assert.deepEqual(
      JSON.parse(body.contents[0].parts[0].text).previousQuestions,
      ["What does a neurologist do?"],
    );
    assert.equal(
      JSON.parse(body.contents[0].parts[0].text).latestQuestion,
      "Follow up",
    );
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    });
  };
  try {
    for (payload of [reply, [reply]]) {
      const result = await (await ask("Follow up")).json();
      assert.equal(result.answer, reply.answer);
      assert.ok(result.items.length > 0);
      for (const item of result.items) {
        const profile = await (await call("doctors/" + item.id)).json();
        assert.equal(profile.department, reply.department);
        assert.equal(profile.name, item.name);
        assert.ok(
          profile.slots.some(
            (s: { id: string; fee: number }) =>
              s.id === item.slot.id && s.fee === item.fee,
          ),
        );
      }
    }
    for (payload of [[], [reply, reply], null]) {
      const failure = await ask("Follow up", 502);
      assert.match((await failure.json()).error, /try again/);
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (priorKey) process.env.GEMINI_KEY = priorKey;
    else delete process.env.GEMINI_KEY;
    if (priorModel) process.env.GEMINI_MODEL = priorModel;
    else delete process.env.GEMINI_MODEL;
  }
  await call(
    "auth/register",
    "",
    {
      name: "Demo",
      email: "visitor@example.org",
      password,
      role: "admin",
      avatar: "",
    },
    400,
  );
  const other = (
    await call("auth/register", "", {
      name: "Demo",
      email: "visitor@example.org",
      password,
      role: "user",
      avatar: "",
    })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
  await call("pdf/invoice/" + id, other, undefined, 404);
  assert.deepEqual(await (await call("saved", other)).json(), []);
  const refreshed = await login("patient");
  assert.equal(((await (await call("saved", refreshed)).json()) as any[]).length, 1);
  await call("saved", refreshed, { doctor: slot.doctor, remove: true });
  assert.deepEqual(await (await call("saved", p)).json(), []);
  await call("consult/" + id, other, undefined, 403);
  await call("consult/" + id, p, { kind: "history", body: "Demo history" });
  const video = "video/" + id,
    peer = { id: crypto.randomUUID() };
  await call(video, p, peer, 403);
  await call("appointments/" + id, d, { status: "In-Progress" });
  assert.ok((await summary()).activeAppointments >= 1);
  await call(video, other, peer, 403);
  await call(video, p, peer);
  await call(video, p, { id: crypto.randomUUID() }, 409);
  await call(video, p, { ...peer, leave: true });
  await call("consult/" + id, p, { kind: "message", body: "Demo message" });
  const room: any = await (await call("consult/" + id, d)).json();
  assert.equal(room.history, "Demo history");
  assert.equal(room.messages.length, 1);
  await call("appointments/" + id, d, {
    status: "Completed",
    notes: "Example",
    prescription: "Synthetic prescription",
  });
  const finished = ((await (await call("appointments", p)).json()) as any[])
    .find((a) => a.id === id);
  assert.equal(finished.attended, true);
  assert.equal(finished.prescription, "Synthetic prescription");
  await call("consult/" + id, p, { kind: "rating", rating: 4 });
  assert.equal((await (await call("analytics/operator", d)).json()).rating, 4);
  await call(video, p, peer, 403);
  await call("pdf/notes/" + id, p);
  async function bookAgain() {
    const booking: any = await (
      await call("appointments", p, { slot: second.id })
    ).json();
    await call("pay/" + booking.id, p, {});
    return booking.id;
  }
  const again = await bookAgain();
  assert.equal(await send(success, paid(b.id)), 200);
  assert.equal(await status(b.id), "Reconciliation");
  assert.equal(await status(again), "Pending");
  assert.equal(
    await send("checkout.session.expired", {
      ...paid(again),
      status: "expired",
      payment_status: "unpaid",
    }),
    200,
  );
  assert.equal(await status(again), "Expired");
  const timed = await bookAgain();
  await client
    .db()
    .collection("appointments")
    .updateOne({ id: timed }, { $set: { expires: new Date(0) } });
  await (await import("./appointments.js")).expire();
  assert.equal(await status(timed), "Expired");
  assert.equal(sessions.get("cs_test_" + timed).status, "expired");
  const retry = await bookAgain();
  await call("pay/" + retry, other, {}, 409);
  await call("payments/" + retry, other, undefined, 404);
  assert.equal(
    await send("checkout.session.async_payment_failed", {
      ...paid(retry),
      payment_status: "unpaid",
    }),
    200,
  );
  assert.equal(await status(retry), "Failed");
  const op = (
    await call("auth/register", "", {
      name: "New doctor",
      email: "operator@example.org",
      password,
      role: "operator",
      avatar: "",
    })
  ).headers
    .get("set-cookie")!
    .split(";")[0];
  const profile: any = await (await call("me", op)).json();
  await call("slots", op, {}, 403);
  await call("application", op, {
    department: "Cardiology",
    license:
      "data:image/png;base64," +
      (
        await sharp({
          create: { width: 10, height: 10, channels: 3, background: "white" },
        })
          .png()
          .toBuffer()
      ).toString("base64"),
    registration: "DEMO",
    qualifications: "MBBS",
    clinic: "Demo",
    city: "Dhaka",
    experience: "2 years",
    fee: 400,
  });
  await call("admin/manage", admin, { id: profile.id, action: "Rejected" });
  await call("doctors/" + profile.id, "", undefined, 404);
  await call("admin/manage", admin, { id: profile.id, action: "Approved" });
  await call("doctors/" + profile.id);
  await call("admin/manage", admin, { id: profile.id, action: "suspend" });
  await call("doctors/" + profile.id, "", undefined, 404);
  await call("admin/manage", admin, { id: profile.id, action: "restore" });
  await call("doctors/" + profile.id);
  const overview = (await (await call("admin/overview", admin)).json()) as any;
  assert.equal(
    overview.doctors.find((x: any) => x.id === profile.id).hasLicense,
    true,
  );
  assert.ok(!JSON.stringify(overview).includes("data:image/"));
  await call("me", op, undefined, 401);
  const visitor: any = await (await call("me", other)).json();
  await call("admin/manage", admin, { id: visitor.id, action: "operator" });
  await call("me", other, undefined, 401);
  await call("admin/manage", admin, { id: visitor.id, action: "user" });
  assert.equal(
    (
      await fetch(process.env.API + "/api/logout", {
        method: "POST",
        headers: { origin: "https://example.org", cookie: p },
      })
    ).status,
    403,
  );
  await call("logout", p, {});
  await call("me", p, undefined, 401);
  console.log("Integration assertions passed");
} finally {
  server.close();
  await client.close();
  await cluster.stop();
}
