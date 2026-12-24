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
