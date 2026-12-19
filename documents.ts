import PDF from "pdfkit";
import type { Express } from "express";
import { guard, check } from "./auth.js";
import { c } from "./db.js";
export function documents(a: Express) {
  a.get("/api/pdf/:kind/:id", guard("user", "operator"), async (q, r) => {
    const u = r.locals.u,
      id = q.params.id,
      invoice = q.params.kind === "invoice";
    const b = await c("appointments").findOne({
      id,
      [u.role === "user" ? "patient" : "doctor"]: u.id,
    });
    check(b && (invoice ? b.verified : b.status === "Completed"), 404);
    const p = await c("payments").findOne({ id, status: "Verified" });
    check(p, 409);
    r.type("application/pdf").attachment("CareSync-" + id + ".pdf");
    const doc = new PDF({ margin: 55 });
    doc.pipe(r);
    doc
      .fillColor("#0f766e")
      .fontSize(26)
      .text("CareSync")
      .moveDown()
      .fontSize(17)
      .text(invoice ? "Payment receipt" : "Consultation summary")
      .moveDown()
      .fillColor("#0f172a")
      .fontSize(12)
      .text("Reference   " + id)
      .moveDown()
      .text(b.doctorName + "   /   " + b.registration)
      .text(b.start.toISOString() + "   /   " + b.mode)
      .moveDown();
    if (invoice)
      doc
        .text("Consultation fee     BDT " + b.amount)
        .text("Total paid     BDT " + p.amount)
        .moveDown()
        .text("Verified sandbox transaction   " + p.gateway);
    else
      doc
        .text("Notes")
        .text(b.notes)
        .moveDown()
        .text("Prescription")
        .text(b.prescription);
    doc.end();
  });
}
