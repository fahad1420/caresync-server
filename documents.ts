import PDF from "pdfkit";
import type { Express } from "express";
import { guard, check } from "./auth.js";
import { c } from "./db.js";
export function documentPatient(booked?: string, profile?: string) {
  for (const value of [booked, profile]) {
    const name = value?.trim();
    if (name && !/^Demo patient(?: [a-f0-9]{6})?$/i.test(name)) return name;
  }
  return "";
}

function drawReceipt(
  doc: PDFKit.PDFDocument,
  data: {
    reference: string;
    patient: string;
    doctor: string;
    registration: string;
    time: string;
    mode: string;
    fee: number;
    paid: number;
    transaction: string;
    paidOn: string;
  },
) {
  const ink = "#10273c",
    teal = "#08776e",
    muted = "#496377",
    line = "#d8e5e7";
  const label = (
    value: string,
    x: number,
    y: number,
    size: number,
    color = ink,
    bold = false,
    right = false,
  ) => {
    doc
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(size)
      .fillColor(color);
    doc.text(value, right ? x - doc.widthOfString(value) : x, y, {
      lineBreak: false,
    });
  };
  const rule = (y: number) =>
    doc.moveTo(48, y).lineTo(564, y).lineWidth(1).stroke(line);
  const name = (value: string, x: number) => {
    doc.font("Helvetica-Bold").fontSize(14);
    const size = Math.max(
      10,
      Math.min(14, (14 * 242) / doc.widthOfString(value)),
    );
    doc
      .fontSize(size)
      .fillColor(ink)
      .text(value, x, 334, { width: 242, height: 40, ellipsis: true });
  };

  doc.roundedRect(48, 42, 34, 34, 10).fill(teal);
  doc
    .path("M53 60 L59 60 L63 50 L68 68 L72 58 L77 58")
    .lineWidth(2)
    .lineJoin("round")
    .stroke("white");
  label("CareSync", 91, 49, 21, ink, true);
  doc.roundedRect(445, 46, 119, 25, 12).fill("#e1f7f1");
  doc.circle(460, 58, 3).fill(teal);
  label("Stripe sandbox", 470, 54, 10, teal, true);

  label("Payment receipt", 48, 108, 30, ink, true);
  label("Reference", 48, 151, 10, muted, true);
  label(data.reference, 111, 151, 10, muted);

  doc.roundedRect(48, 187, 516, 101, 14).fill("#103b43");
  doc
    .path(
      "M376 238 L417 238 L430 219 L446 261 L463 204 L478 238 L516 238 L526 227 L536 238 L564 238",
    )
    .lineWidth(2)
    .stroke("#287175");
  label("Total paid", 70, 207, 12, "#a2eee1", true);
  label("BDT " + data.paid, 70, 231, 30, "white", true);

  label("APPOINTMENT", 48, 311, 9, teal, true);
  label("SPECIALIST", 318, 311, 9, teal, true);
  name(data.patient ? "Patient: " + data.patient : data.mode, 48);
  name(data.doctor, 318);
  label(data.time + " Dhaka", 48, 377, 11, muted);
  label("Registration: " + data.registration, 318, 377, 11, muted);

  rule(417);
  label("Consultation fee", 48, 442, 14, ink, true);
  label("BDT " + data.fee, 564, 442, 14, ink, true, true);
  if (data.patient) label(data.mode, 48, 464, 11, muted);
  rule(500);

  doc.roundedRect(48, 528, 516, 106, 12).fill("#eff8f7");
  doc.circle(76, 556, 10).fill(teal);
  doc.path("M71 556 L75 560 L81 552").lineWidth(2).stroke("white");
  label("Verified sandbox transaction", 95, 551, 13, teal, true);
  label(data.transaction, 95, 576, 10, ink);
  if (data.paidOn)
    label("Paid on " + data.paidOn + " Dhaka", 95, 599, 11, muted);

  rule(696);
  label("Demo receipt. No real money was transferred.", 48, 716, 10, muted);
  label("CareSync", 564, 715, 11, teal, true, true);
}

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
    const patient = documentPatient(
      b.patientName,
      u.role === "user" ? u.name : undefined,
    );
    if (invoice) {
      drawReceipt(doc, {
        reference: String(id),
        patient,
        doctor: b.doctorName,
        registration: b.registration,
        time: dhaka.format(b.start),
        mode: b.mode,
        fee: b.amount,
        paid: p.amount,
        transaction: p.gateway,
        paidOn: p.verifiedAt ? dhaka.format(p.verifiedAt) : "",
      });
      doc.end();
      return;
    }
    doc.rect(0, 0, 612, 10).fill("#0f766e");
    doc
      .fillColor("#0f766e")
      .fontSize(26)
      .text("CareSync")
      .moveDown()
      .fontSize(17)
      .text("Consultation summary")
      .moveDown()
      .fillColor("#0f172a")
      .fontSize(12)
      .text("Reference   " + id)
      .moveDown()
      .font("Helvetica-Bold");
    if (patient) doc.text("Patient: " + patient);
    doc
      .text(b.doctorName)
      .font("Helvetica")
      .text("Registration: " + b.registration)
      .text(dhaka.format(b.start) + " Dhaka   /   " + b.mode)
      .moveDown();
    doc
      .text("Notes")
      .text(b.notes)
      .moveDown()
      .text("Prescription")
      .text(b.prescription);
    doc.end();
  });
}
