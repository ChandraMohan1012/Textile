import PDF from "npm:pdfkit@0.17.2";
import { zipSync, strToU8 } from "npm:fflate@0.8.2";
import { Buffer } from "node:buffer";
import font, { latin } from "./font.mjs";
const labels = {
  sales: "விற்பனை",
  sale: "விற்பனை",
  purchases: "கொள்முதல்",
  purchase: "கொள்முதல்",
  return: "திரும்பப் பெறுதல்",
  profit: "லாபக் கணக்கு",
  collection: "சேகரிப்பு",
  scans: "ஸ்கேன் விவரம்",
  stock: "கையிருப்பு",
  expenses: "செலவுகள்",
  payments: "பணப் பரிவர்த்தனைகள்",
  waste: "கழிவு",
  dues: "நிலுவைகள்",
  reference: "குறிப்பு எண்",
  issued: "தேதி",
  side: "பரிவர்த்தனை வகை",
  due: "கடைசித் தேதி",
  balance: "நிலுவை",
  price: "விலை",
  cost: "விற்ற பொருளின் அடக்க விலை",
  revenue: "விற்பனை வருவாய்",
  overhead: "பொதுச் செலவு",
  net: "நிகர லாபம்",
  gross: "மொத்த லாபம்",
  lost: "முழுமையாக நிராகரித்த சரக்கின் இழப்பு",
  cash_change: "பண இருப்பில் மாற்றம்",
  amount: "தொகை",
  rate: "அலகு விலை",
  total: "மொத்தம்",
  paid: "செலுத்திய தொகை",
  purchased: "வாங்கியது",
  delivery: "போக்குவரத்து",
  discount: "தள்ளுபடி",
  category: "வகை",
  spent: "செலவு தேதி",
  method: "பணம் செலுத்திய முறை",
  direction: "வரவு அல்லது செலவு",
  cause: "காரணம்",
  disposition: "நிலை",
  quantity: "அளவு",
  unit: "அலகு",
  fibre: "நார் வகை",
  material: "பொருள்",
  pieces: "துண்டுகள்",
  date: "தேதி",
  from: "தொடக்கம்",
  to: "முடிவு",
  empty: "பதிவுகள் இல்லை",
  reversal: "திருத்தம் அல்லது திரும்பப் பெறுதல் பதிவானது",
  cotton: "பருத்தி",
  polyester: "பாலியஸ்டர்",
  blend: "கலவை",
  mixed: "கலப்பு",
  unknown: "தெரியவில்லை",
  other: "மற்றவை",
  piece: "துண்டு",
  kg: "கிலோ",
  cash: "ரொக்கம்",
  bank: "வங்கி",
  bank_transfer: "வங்கிப் பரிமாற்றம்",
  cheque: "காசோலை",
  in: "வரவு",
  out: "செலவு",
  held: "தனியாக வைக்கப்பட்டது",
  rejects: "நிராகரிப்பு",
  loss: "இழப்பு",
  damaged: "சேதம்",
  transport: "போக்குவரத்து",
  labour: "கூலி",
  rent: "வாடகை",
  fuel: "எரிபொருள்",
  electricity: "மின்சாரம்",
};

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
  const tr = (v) => {
    const k = String(v).toLowerCase().replaceAll(" ", "_");
    return tamil && Object.hasOwn(labels, k) ? labels[k] : v;
  };
  const value = (k, v) => {
    if (["quantity", "pieces"].includes(k) && v != null && Number.isFinite(+v))
      return Number(v);
    if (
      [
        "side",
        "unit",
        "fibre",
        "material",
        "method",
        "direction",
        "cause",
        "category",
        "disposition",
      ].includes(k)
    )
      return tr(v);
    return money(k, v);
  };
  let title = result.snapshot
    ? tamil
      ? "ரசீது"
      : "Receipt"
    : tamil
      ? "அறிக்கை"
      : "Report";
  const groups = new Set();
  let table = [
    [
      "TMS",
      title,
      result.snapshot ? result.number : tr(opts.kind || "profit"),
      "INR",
    ],
    [
      opts.from ? tr("from") : "",
      opts.from || "",
      opts.to ? tr("to") : "",
      opts.to || "",
    ],
  ];
  function group(rows) {
    const keys = Object.keys(rows[0] || {}).filter(
      (k) => !["business_id", "movement_id", "bt", "cost_internal"].includes(k),
    );
    if (!keys.length) {
      if (!result.snapshot) table.push([tamil ? labels.empty : "No records"]);
      return;
    }
    table.push(keys.map((k) => tr(k === "paid" ? "date" : k)));
    groups.add(table.at(-1));
    for (const r of rows) table.push(keys.map((k) => value(k, r[k])));
  }
  if (result.snapshot) {
    const s = result.snapshot;
    table.push([
      s.business || "TMS",
      result.reversed
        ? tamil
          ? labels.reversal
          : "Reversal or return recorded"
        : "",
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
      "discount",
      "delivery",
      "amount",
      "method",
      "direction",
      "paid",
      "balance",
    ]) {
      let v = k === "paid" ? s.paid : (s[k] ?? record?.[k]);
      if (v != null) table.push([tr(k), value(k, v)]);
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
      if (k !== "stock") table.push([tr(k), value(k, v)]);
    group(result.stock || []);
  }
  table = table.filter((r) => r.some((v) => v !== "" && v != null));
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
          '"><cols><col min="1" max="12" width="38" customWidth="1"/></cols><sheetData>' +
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
  let top = 40;
  const line = (v, x, y, w, size, color) => {
    const parts = String(v ?? "")
      .split(/([\u0b80-\u0bff]+)/)
      .filter(Boolean);
    doc.fillColor(color).fontSize(size);
    parts.forEach((p, j) => {
      doc.font(/[\u0b80-\u0bff]/.test(p) ? "Tamil" : "Latin");
      const settings = {
        width: w,
        continued: j < parts.length - 1,
        lineGap: 2,
      };
      if (j === 0) doc.text(p, x, y, settings);
      else doc.text(p, settings);
    });
    return parts.length ? doc.y : y;
  };
  function heading() {
    doc.rect(40, 40, 515, 70).fill("#064e48");
    line("TMS", 54, 55, 88, 20, "white");
    line(title, 154, 58, 210, 14, "white");
    line("INR", 502, 59, 45, 11, "white");
    top = 124;
    top = Math.max(
      top + 22,
      line(table[0][2], 42, top, 506, 12, "#075c50") + 12,
    );
  }
  heading();
  for (let i = 1; i < table.length; i++) {
    const row = table[i];
    if (top > 724) {
      doc.addPage();
      heading();
    }
    const head = groups.has(row);
    const width = 515 / row.length;
    if (head) doc.rect(40, top, 515, 28).fill("#daf3eb");
    let end = top + 29;
    row.forEach((v, j) => {
      let label =
        typeof v === "number"
          ? v.toLocaleString("en-IN", { maximumFractionDigits: 3 })
          : v;
      end = Math.max(
        end,
        line(
          label,
          47 + j * width,
          top + 7,
          width - 12,
          9,
          head ? "#005b50" : "#172f44",
        ) + 7,
      );
    });
    doc.moveTo(40, end).lineTo(555, end).strokeColor("#dbe5e8").stroke();
    top = end;
  }
  doc.end();
  return output;
}
