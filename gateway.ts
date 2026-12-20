import { c, tx, env } from "./db.js";
import { guard, check } from "./auth.js";
import type { Express } from "express";
import { z } from "zod";
const host = "https://sandbox.sslcommerz.com";
export function gatewayId(id: string) {
  return Buffer.from(z.uuid().parse(id).replaceAll("-", ""), "hex").toString(
    "base64url",
  );
}
function credentials() {
  const { STORE_ID: store_id, STORE_PASS: store_passwd } = process.env;
  check(store_id && store_passwd, 503, "Sandbox credentials missing");
  return { store_id, store_passwd };
}
export async function settle(id: string, v: any) {
  check(
    ["VALID", "VALIDATED"].includes(v.status) &&
      v.tran_id === id &&
      v.currency === "BDT" &&
      typeof v.bank_tran_id === "string" &&
      v.bank_tran_id,
    400,
  );
  return tx(async (session) => {
    const p = await c("payments").findOne({ id }, { session });
    check(p && Number(v.amount) === p.amount);
    if (p.gateway) {
      check(p.gateway === v.bank_tran_id, 409);
      return p.status;
    }
    const b = await c("appointments").findOne({ id }, { session });
    const ok =
      b.status === "Pending" &&
      b.expires > new Date() &&
      [0, "0"].includes(v.risk_level) &&
      (await c("doctors").findOne(
        { id: b.doctor, active: true },
        { session },
      )) &&
      (
        await c("slots").updateOne(
          { hold: id, start: { $gt: new Date() } },
          { $set: { confirmed: true } },
          { session },
        )
      ).modifiedCount;
    const status = ok ? "Verified" : "Reconciliation";
    if (ok)
      await c("appointments").updateOne(
        { id },
        { $set: { status: "Confirmed", verified: true } },
        { session },
      );
    await c("payments").updateOne(
      { id },
      { $set: { status, gateway: v.bank_tran_id, verifiedAt: new Date() } },
      { session },
    );
    return status;
  });
}
export function gateway(a: Express) {
  a.get("/api/payments", guard("user", "admin"), async (_, r) => {
    const u = r.locals.u;
    r.json(
      await c("payments")
        .find(u.role === "user" ? { patient: u.id } : {})
        .toArray(),
    );
  });
  a.post("/api/pay/:id", guard("user"), async (q, r) => {
    const u = r.locals.u,
      b = await c("appointments").findOne({
        id: q.params.id,
        patient: u.id,
        status: "Pending",
        expires: { $gt: new Date() },
      });
    check(b, 409);
    const base = env.API + "/api/callback/";
    const body = new URLSearchParams({
      ...credentials(),
      total_amount: String(b.amount),
      currency: "BDT",
      tran_id: gatewayId(b.id),
      success_url: base + "success",
      fail_url: base + "fail",
      cancel_url: base + "cancel",
      ipn_url: base + "ipn",
      cus_name: u.name,
      cus_email: u.email,
      cus_add1: "Dhaka",
      cus_city: "Dhaka",
      cus_country: "Bangladesh",
      cus_phone: u.phone || "",
      shipping_method: "NO",
      product_name: "Consultation",
      product_category: "Service",
      product_profile: "non-physical-goods",
    });
    const v: any = await fetch(host + "/gwprocess/v4/api.php", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(12000),
    }).then((r) => r.json());
    check(
      v.GatewayPageURL && new URL(v.GatewayPageURL).origin === host,
      502,
      "Checkout unavailable. Check your profile phone and sandbox settings",
    );
    r.json({ url: v.GatewayPageURL });
  });
  a.post("/api/callback/:result", async (q, r) => {
    const result = z
      .enum(["success", "fail", "cancel", "ipn"])
      .parse(q.params.result);
    if (result === "cancel" || result === "fail") {
      r.redirect(303, env.WEB + "/payment/" + result);
      return;
    }
    const params = new URLSearchParams({
      ...credentials(),
      val_id: z.string().min(1).parse(q.body.val_id),
      format: "json",
    });
    const v: any = await fetch(
      host + "/validator/api/validationserverAPI.php?" + params,
      { signal: AbortSignal.timeout(10000) },
    ).then((r) => r.json());
    check(v.tran_id === q.body.tran_id);
    const reference = z
      .string()
      .regex(/^[A-Za-z0-9_-]{22}$/)
      .parse(v.tran_id);
    const id = Buffer.from(reference, "base64url")
      .toString("hex")
      .replace(/^(........)(....)(....)(....)(.*)$/, "$1-$2-$3-$4-$5");
    check(gatewayId(id) === reference);
    const status = await settle(id, { ...v, tran_id: id });
    if (result === "ipn") r.json({ status });
    else
      r.redirect(
        303,
        env.WEB + "/payment/" + (status === "Verified" ? "success" : "fail"),
      );
  });
}
