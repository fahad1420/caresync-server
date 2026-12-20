import type { Express } from "express";
import { z } from "zod";
import { guard, check } from "./auth.js";
import { c } from "./db.js";

// Only SDP metadata passes through this process. Never log or persist it.
type Peer = { id: string; seen: number; sdp?: string; replyTo?: string };
const peers = new Map<string, Peer>();
const ttl = 18000;
function active(key: string) {
  const peer = peers.get(key);
  if (peer && Date.now() - peer.seen < ttl) return peer;
  peers.delete(key);
}
setInterval(() => {
  for (const key of peers.keys()) active(key);
}, ttl).unref();
export function video(a: Express) {
  a.post("/api/video/:id", guard("user", "operator"), async (q, r) => {
    const id = z.uuid().parse(q.params.id),
      u = r.locals.u,
      doctor = u.role === "operator";
    const input = z
      .object({
        id: z.uuid(),
        leave: z.boolean().optional(),
        sdp: z.string().min(10).max(64000).optional(),
        replyTo: z.uuid().optional(),
      })
      .parse(q.body);
    const key = id + u.role,
      remote = id + (doctor ? "user" : "operator");
    const appointment = await c("appointments").findOne(
      {
        id,
        mode: "Online",
        verified: true,
        status: "In-Progress",
        [doctor ? "doctor" : "patient"]: u.id,
      },
      { projection: { id: 1 } },
    );
    check(appointment, 403, "Visit unavailable");
    const current = active(key),
      other = active(remote);
    if (input.leave) {
      if (current?.id === input.id) peers.delete(key);
      r.json({});
      return;
    }
    check(
      !current || current.id === input.id,
      409,
      "Already connected in another tab",
    );
    if (input.sdp && !doctor) check(other && other.id === input.replyTo, 409);
    const peer = current || { id: input.id, seen: Date.now() };
    peer.seen = Date.now();
    if (input.sdp) {
      peer.sdp = input.sdp;
      peer.replyTo = input.replyTo;
    }
    peers.set(key, peer);
    r.json({
      remote: other?.id,
      sdp:
        other && (!doctor || other.replyTo === peer.id) ? other.sdp : undefined,
    });
  });
}
