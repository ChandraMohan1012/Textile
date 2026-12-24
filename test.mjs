import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
await db.exec(
  "create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select null::uuid$$;",
);
await db.exec(
  readFileSync("supabase/migrations/20261224053949_textile.sql", "utf8"),
);
console.log("migration OK");
import { trade } from "./supabase/functions/trade/core.mjs";
import assert from "node:assert/strict";
let id = () => crypto.randomUUID(),
  b = id(),
  user = { id: id() },
  staff = { id: id(), email: "s@example.com", email_confirmed_at: "yes" };
await db.query("insert into auth.users values ($1),($2)", [user.id, staff.id]);
let call = (op, data = {}, key = id(), u = user, tenant = b) =>
  db.transaction((tx) =>
    trade(
      async (sql, args) => (await tx.query(sql, args)).rows,
      u,
      op,
      { business_id: tenant, data },
      key,
    ),
  );
const setup = {
  name: "Test",
  phone: "1",
  address: "street",
  city: "Erode",
  unit: "kg",
};
await call("create_business", setup, b);
let invite = await call("invite", { email: staff.email, role: "staff" });
await call("join", invite, id(), staff);
await assert.rejects(call("profit", {}, id(), staff), { status: 403 });
let party = (
  await call("save_party", {
    name: "Trader",
    phone: "1",
    buys: true,
    supplies: true,
  })
).id;
let spec = { fibre: "cotton", category: "knit", colour: "white", grade: "A" };
let material = (await call("save_material", spec)).id;
let key = id(),
  purchase = {
    party,
    lines: [{ quantity: 100, rate: 2500, unit: "kg", material }],
    advance: 50000,
    method: "cash",
  };
let r = await call("receive", purchase, key);
assert.equal((await call("receive", purchase, key)).balance, 200000);
let batch = r.batch.id;
await call("expense", {
  category: "transport",
  batch,
  amount: 20000,
  method: "cash",
  spent: "2026-01-01",
});
let sort = {
  batch,
  confirmed_separation: true,
  outputs: [{ material, quantity: 90 }],
  loss: 10,
};
await assert.rejects(call("sort", { ...sort, loss: 9 }), { status: 422 });
let lot = (await call("sort", sort))[0].id;
let sale = {
  party,
  lines: [{ lot, quantity: 20, unit: "kg", rate: 4800 }],
  paid: 60000,
  method: "cash",
};
let s = await call("sell", sale);
assert.equal(s.balance, 36000);
assert.equal((await call("profit")).gross, 36000);
await assert.rejects(call("sell", { ...sale, paid: 100000 }), { status: 409 });
assert.equal(+(await call("stock")).find((l) => l.id === lot).available, 70);
await call("publish_profile", {
  display_name: "T",
  city: "Erode",
  business_type: "dealer",
  contact: "office",
  buys: true,
  sells: true,
  visible: true,
});
await call("quote", {
  material,
  city: "Erode",
  unit: "kg",
  price: 4800,
  minimum: 5,
  terms: "pickup",
  expires: "2099-01-01",
});
assert.equal(
  (await call("compare", { ...spec, city: "Erode", unit: "kg", quantity: 10 }))
    .length,
  1,
);
let other = id();
await call("create_business", setup, other);
assert.equal((await call("stock", {}, id(), user, other)).length, 0);
await assert.rejects(call("receipt", { id: r.receipt_id }, id(), user, other), {
  status: 404,
});
console.log("workflow OK");
let session = (await call("session", { action: "open", batch })).id;
let event = { session, event_key: "one", fibre: "cotton" };
let scan = await call("manual_scan", event);
assert.equal((await call("manual_scan", event)).id, scan.id);
await call("correct", { scan: scan.id, replacement: "blend", reason: "label" });
assert.equal((await call("history", { session }))[0].effective, "blend");
await call("pay", {
  party,
  direction: "in",
  method: "cash",
  amount: 36000,
  allocations: [{ bill: s.bill.id, amount: 36000 }],
});
assert.equal((await call("profit")).gross, 36000);
await assert.rejects(call("sell", sale, id(), staff), { status: 403 });
await call("revoke", { user: staff.id });
await assert.rejects(call("sync", {}, id(), staff), { status: 403 });
await call("list_stock", { lot, quantity: 10, asking: 5000, city: "Erode" });
assert.equal((await call("listings")).length, 1);
await call("reject", { lot, quantity: 5, cause: "dirty" });
assert.equal(+(await call("stock")).find((l) => l.id === lot).available, 65);
console.log("scans, settlement, access, market, waste OK");
let returns = { line: s.lines[0].id, quantity: 5, condition: "usable" };
await call("return_goods", returns);
assert.equal((await call("profit")).gross, 27000);
assert.equal(
  +(await call("ledger", { party })).find((x) => x.id === s.bill.id).balance,
  -24000,
);
await assert.rejects(call("return_goods", { ...returns, quantity: 16 }), {
  status: 409,
});
console.log("returns OK");
