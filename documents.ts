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
    const doc = new PDF({
      margin: 55,
      info: {
        Title: invoice
          ? "CareSync payment receipt"
          : "CareSync consultation summary",
      },
    });
    doc.pipe(r);
    const dhaka = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    doc.rect(0, 0, 612, 10).fill("#0f766e");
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
      .font("Helvetica-Bold")
      .text("Patient: " + (b.patientName || "Demo patient"))
      .text(b.doctorName)
      .font("Helvetica")
      .text("Registration: " + b.registration)
      .text(dhaka.format(b.start) + " Dhaka   /   " + b.mode)
      .moveDown();
    if (invoice)
      doc
        .text("Consultation fee     BDT " + b.amount)
        .font("Helvetica-Bold")
        .fillColor("#0f766e")
        .text("Total paid     BDT " + p.amount)
        .moveDown()
        .font("Helvetica")
        .fillColor("#0f172a")
        .text("Verified sandbox transaction   " + p.gateway)
        .text(
          p.verifiedAt
            ? "Paid on " + dhaka.format(p.verifiedAt) + " Dhaka"
            : "",
        )
        .moveDown()
        .fontSize(10)
        .text("Demo receipt. No real money was transferred.");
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
