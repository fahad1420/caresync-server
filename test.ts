import sharp from "sharp";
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
const { settle, gatewayId } = await import("./gateway.js");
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
  const p = await login("patient"),
    d = await login("doctor"),
    admin = await login("admin");
  for (const path of ["admin/overview", "slots", "appointments"])
    await call(path, "", undefined, 401);
  await call("admin/overview", d, undefined, 403);
  await call("slots", p, undefined, 403);
  await call("appointments", d, {}, 403);
  await call("admin/overview", admin);
  const list: any = await (
    await call(
      "doctors?department=Cardiology&min=600&max=1200&city=Dhaka&sort=fee&page=2&limit=1",
    )
  ).json();
  assert.equal(list.total, 2);
  assert.equal(list.items[0].fee, 1100);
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
  const attempts = await Promise.all(
    Array.from({ length: 8 }, () =>
      call("appointments", p, { slot: slot.id }, 0),
    ),
  );
  assert.deepEqual(attempts.map((x) => x.status).sort(), [
    200,
    ...Array(7).fill(409),
  ]);
  const { id }: any = await attempts.find((x) => x.ok)!.json();
  const v = {
    tran_id: id,
    status: "VALID",
    currency: "BDT",
    bank_tran_id: "synthetic",
    risk_level: 0,
    amount: slot.fee,
  };
  await assert.rejects(settle(id, { ...v, amount: 1 }));
  const nativeFetch = globalThis.fetch;
  process.env.STORE_ID = "isolated";
  process.env.STORE_PASS = "isolated";
  const tran_id = gatewayId(id);
  assert.ok(tran_id.length <= 30);
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith("https://sandbox.sslcommerz.com/validator/"))
      return Response.json({
        ...v,
        tran_id,
        amount: String(input).includes("val_id=wrong") ? 1 : v.amount,
      });
    return nativeFetch(input, init);
  };
  try {
    const callback = (result: string, val_id = "demo") =>
      fetch(process.env.API + "/api/callback/" + result, {
        method: "POST",
        body: new URLSearchParams({ tran_id, val_id }),
        redirect: "manual",
      });
    for (const result of ["fail", "cancel"])
      assert.equal(
        (await callback(result)).headers.get("location"),
        origin + "/payment/" + result,
      );
    assert.equal((await callback("success", "wrong")).status, 400);
    const [success, ipn] = await Promise.all([
      callback("success"),
      callback("ipn"),
    ]);
    assert.equal(success.headers.get("location"), origin + "/payment/success");
    assert.equal(ipn.status, 200);
  } finally {
    globalThis.fetch = nativeFetch;
  }
  const stats: any = await (await call("analytics/operator", d)).json();
  assert.equal(stats.revenue, slot.fee);
  assert.equal(stats.total, 1);
  assert.ok(
    (await (await call("pdf/invoice/" + id, p)).arrayBuffer()).byteLength > 500,
  );
  const b: any = await (
    await call("appointments", p, { slot: second.id })
  ).json();
  await call("appointments/" + b.id, p, {});
  await call("saved", p, { doctor: slot.doctor });
  await call("saved", p, { doctor: slot.doctor });
  assert.equal(((await (await call("saved", p)).json()) as any[]).length, 1);
  await call("chat", "", { messages: ["chest pain"], consent: true });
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
  await call("consult/" + id, other, undefined, 403);
  await call("consult/" + id, p, { kind: "history", body: "Demo history" });
  const video = "video/" + id,
    peer = { id: crypto.randomUUID() };
  await call(video, p, peer, 403);
  await call("appointments/" + id, d, { status: "In-Progress" });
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
  });
  await call("consult/" + id, p, { kind: "rating", rating: 4 });
  await call(video, p, peer, 403);
  await call("pdf/notes/" + id, p);
  assert.equal(
    await settle(b.id, { ...v, tran_id: b.id, bank_tran_id: "late" }),
    "Reconciliation",
  );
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
  await call("admin/manage", admin, { id: profile.id, action: "Approved" });
  await call("doctors/" + profile.id);
  await call("admin/manage", admin, { id: profile.id, action: "suspend" });
  await call("doctors/" + profile.id, "", undefined, 404);
  await call("me", op, undefined, 401);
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
