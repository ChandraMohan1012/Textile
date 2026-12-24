import PDF from "npm:pdfkit@0.17.2";
import { zipSync, strToU8 } from "npm:fflate@0.8.2";
import { Buffer } from "node:buffer";
import font, { latin } from "./font.mjs";
const xml = (s) =>
  String(s ?? "")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
const currency =
  "balance price cost revenue overhead net gross lost cash_change amount rate total paid purchases delivery discount".split(
    " ",
  );
function money(k, v) {
  return currency.includes(k) && v != null && Number.isFinite(+v)
    ? Number(v) / 100
    : v;
}
export async function render(result, opts) {
  const tamil = opts.locale === "ta";
  let title = result.snapshot
    ? tamil
      ? "ரசீது"
      : "Receipt"
    : tamil
      ? "அறிக்கை"
      : "Report";
  let table = [
    ["TMS", title, opts.kind || result.number || "", "INR"],
    [opts.from || "", opts.to || ""],
  ];
  function group(rows) {
    const keys = Object.keys(rows[0] || {}).filter(
      (k) => !["business_id", "movement_id", "bt", "cost_internal"].includes(k),
    );
    if (!keys.length) return;
    table.push(keys);
    for (const r of rows) table.push(keys.map((k) => money(k, r[k])));
  }
  if (result.snapshot) {
    const s = result.snapshot;
    table.push([
      s.business || "TMS",
      result.reversed ? "Reversal or return recorded" : "",
    ]);
    let record = s.bill || s.p || s.payment || s.credit;
    table.push([
      s.contact?.name || "",
      s.contact?.phone || "",
      record?.issued || result.issued,
    ]);
    for (let k of [
      "side",
      "total",
      "amount",
      "method",
      "direction",
      "paid",
      "balance",
    ]) {
      let v = s[k] ?? record?.[k];
      if (v != null) table.push([k, money(k, v)]);
    }
    group(
      (s.lines || []).map((l) => ({
        material: l.label || l.material || "Mixed",
        quantity: l.quantity,
        unit: l.unit,
        rate: l.rate,
        amount: l.amount,
      })),
    );
  } else if (result.rows) group(result.rows);
  else {
    for (const [k, v] of Object.entries(result))
      if (k !== "stock") table.push([k, money(k, v)]);
    group(result.stock || []);
  }
  if (opts.format === "xlsx") {
    const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      rel =
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const link = (kind, target) =>
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="' +
      rel +
      "/" +
      kind +
      '" Target="' +
      target +
      '"/></Relationships>';
    const sheet = table
      .map(
        (r) =>
          "<row>" +
          r
            .map((v) =>
              typeof v === "number"
                ? "<c><v>" + v + "</v></c>"
                : '<c t="inlineStr"><is><t>' + xml(v) + "</t></is></c>",
            )
            .join("") +
          "</row>",
      )
      .join("");
    return zipSync({
      "[Content_Types].xml": strToU8(
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
      ),
      "_rels/.rels": strToU8(link("officeDocument", "xl/workbook.xml")),
      "xl/_rels/workbook.xml.rels": strToU8(
        link("worksheet", "worksheets/sheet1.xml"),
      ),
      "xl/workbook.xml": strToU8(
        '<workbook xmlns="' +
          main +
          '" xmlns:r="' +
          rel +
          '"><sheets><sheet name="TMS" sheetId="1" r:id="r1"/></sheets></workbook>',
      ),
      "xl/worksheets/sheet1.xml": strToU8(
        '<worksheet xmlns="' +
          main +
          '"><cols><col min="1" max="12" width="24" customWidth="1"/></cols><sheetData>' +
          sheet +
          "</sheetData></worksheet>",
      ),
    });
  }
  const doc = new PDF({ font: null, margin: 42, size: "A4" }),
    chunks = [];
  const output = new Promise((resolve, reject) => {
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
  doc.registerFont("Latin", Buffer.from(latin, "base64"));
  doc.registerFont("Tamil", Buffer.from(font, "base64"));
  for (let [i, row] of table.entries()) {
    if (doc.y > 740) doc.addPage();
    doc.fillColor(i === 0 ? "#00665b" : "#193143").fontSize(i === 0 ? 17 : 10);
    let parts = row
      .map((v) => v ?? "")
      .join("    |    ")
      .split(/([\u0b80-\u0bff]+)/)
      .filter(Boolean);
    parts.forEach((v, j) =>
      doc
        .font(/[\u0b80-\u0bff]/.test(v) ? "Tamil" : "Latin")
        .text(v, { continued: j < parts.length - 1 }),
    );
    doc.moveDown(0.7);
  }
  doc.end();
  return output;
}
