import { render } from "./supabase/functions/trade/files.mjs";
for (let format of ["xlsx", "pdf"]) {
  let file = await render(
    { rows: [{ fibre: "பருத்தி", quantity: 50, amount: 25000 }] },
    { locale: "ta", kind: "collection", format },
  );
  await Deno.writeFile("/tmp/TMS." + format, file);
}
for (let [format, magic] of [
  ["pdf", "%PDF"],
  ["xlsx", "PK"],
]) {
  for (let data of [
    {
      snapshot: {
        business: "TMS",
        bill: { total: 1200 },
        contact: { name: "குமார்" },
        lines: [
          {
            quantity: 1,
            amount: 1200,
            rate: 1200,
            unit: "kg",
            label: "cotton",
          },
        ],
      },
    },
    { rows: [] },
  ]) {
    let file = await render(data, { locale: "ta", format });
    if (new TextDecoder().decode(file.subarray(0, magic.length)) !== magic)
      throw Error("Bad export");
  }
}
console.log("exports OK");
import { unzipSync, strFromU8 } from "npm:fflate@0.8.2";
const structures = {
  sales: "reference issued total balance",
  purchases: "reference issued total balance",
  dues: "side reference due balance",
  expenses: "category spent amount",
  payments: "direction method paid amount",
  waste: "cause disposition quantity unit",
  collection: "fibre unit quantity",
  scans: "fibre pieces",
  stock: "fibre unit quantity",
  profit: "cost revenue gross purchases overhead net cash_change lost",
};
for (let [kind, cols] of Object.entries(structures)) {
  const row = Object.fromEntries(cols.split(" ").map((k) => [k, 100]));
  const input =
    kind === "profit"
      ? row
      : kind === "stock"
        ? { stock: [row] }
        : { rows: [row] };
  const sheet = strFromU8(
    unzipSync(await render(input, { kind, locale: "ta", format: "xlsx" }))[
      "xl/worksheets/sheet1.xml"
    ],
  );
  for (let k of [kind, ...cols.split(" ")])
    if (sheet.includes(">" + k + "<")) throw Error(k);
  if (!(await render(input, { kind, locale: "ta", format: "pdf" })).length)
    throw Error(kind);
}
const receipt = {
  number: "TMS-001",
  snapshot: {
    business: "கோவை டெக்ஸ்டைல்ஸ்",
    bill: { side: "purchase", issued: "2026-01-10", total: 25000 },
    contact: { name: "குமார்" },
    paid: 10000,
    balance: 15000,
    lines: [
      { label: "cotton", quantity: 5, unit: "kg", rate: 5000, amount: 25000 },
    ],
  },
};
for (let format of ["pdf", "xlsx"])
  await Deno.writeFile(
    "/tmp/receipt." + format,
    await render(receipt, { locale: "ta", format }),
  );
console.log("10 Tamil report types and receipt OK");
