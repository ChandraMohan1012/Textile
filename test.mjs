import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
const db = new PGlite();
await db.exec(
  "create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select null::uuid$$;",
);
await db.exec(
  readFileSync("supabase/migrations/20261224053949_textile.sql", "utf8"),
);
await db.exec(
  readFileSync("supabase/migrations/20261224054823_operations.sql", "utf8"),
);
await db.exec(
  readFileSync("supabase/migrations/20261224062451_audit.sql", "utf8"),
);
await db.exec(
  readFileSync("supabase/migrations/20261224063604_settlement.sql", "utf8"),
);
console.log("migration OK");
import { trade } from "./supabase/functions/trade/core.mjs";
import assert from "node:assert/strict";
let id = () => crypto.randomUUID(),
  b = id(),
  user = { id: id() },
  staff = { id: id(), email: "s@example.com", email_confirmed_at: "yes" };
await db.query("insert into auth.users values ($1),($2)", [user.id, staff.id]);
const exercised = new Set();
let call = (op, data = {}, key = id(), u = user, tenant = b) =>
  exercised.add(op) &&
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
await call("reactivate", { user: staff.id });
assert.ok((await call("businesses", {}, id(), staff)).length);
await call("edit_party", {
  id: party,
  name: "Revised",
  phone: "555",
  expected_version: 1,
});
assert.equal(
  (await call("search", { query: "Revised", fibre: "cotton" })).sales.length,
  1,
);
for (const kind of [
  "sales",
  "purchases",
  "scans",
  "stock",
  "dues",
  "expenses",
  "payments",
  "waste",
  "collection",
])
  assert.ok(await call("report", { kind }));
const refund = await call("refund", {
  bill: s.bill.id,
  method: "cash",
  reason: "return",
  amount: 24000,
});
await call("reverse_payment", { payment: refund.id, reason: "incorrect" });
await assert.rejects(
  call("reverse_payment", { payment: refund.id, reason: "again" }),
  { status: 409 },
);
const sale2 = await call("sell", { ...sale, paid: 0 });
await call("reverse_sale", { bill: sale2.bill.id, reason: "cancel" });
assert.equal((await call("profit")).gross, 27000);
await call("close_month", { month: "2024-01" });
await assert.rejects(
  call("expense", {
    spent: "2024-01-02",
    amount: 10,
    category: "oil",
    method: "cash",
  }),
  { status: 409 },
);
await call("set_low_limit", { lot, limit: 100 });
let alert = (await call("alerts")).find((a) => a.target === lot);
await call("acknowledge", alert);
assert.ok(!(await call("alerts")).some((a) => a.target === lot));
let lost = await call("receive", { ...purchase, advance: 0 });
await call("sort", {
  batch: lost.batch.id,
  outputs: [],
  loss: 100,
  confirmed_separation: true,
});
assert.equal(+(await call("profit")).lost, 250000);
let model = await call("register_model", {
  version: "rf1",
  calibration: "c1",
  metrics: { f1: 0.88, overlap: 0, parity: true },
  artifact_path: "test",
});
await call("release_model", { id: model.id, reviewed: true });
const secret = id(),
  dev = await call("pair", { secret, serial: id() }),
  run = await call("session", { action: "open", batch, device: dev.id });
let packet = {
  secret,
  event: {
    session: run.id,
    event_key: id(),
    fibre: "cotton",
    confidence: 0.92,
    model_version: "rf1",
    calibration: "c1",
  },
};
assert.equal(
  (
    await call("ingest", packet, id(), {
      deviceOnly: true,
      id: "00000000-0000-0000-0000-000000000000",
    })
  ).state,
  "accepted",
);
// Replay the InstaBox simulation against an isolated paired session.
{
  const actor = { deviceOnly: true, id: "00000000-0000-0000-0000-000000000000" };
  const ingest = event => call("ingest", { secret, event }, id(), actor);
  for (const fibre of ["cotton", "polyester", "blend", "unknown"]) {
    const event = {
      session: run.id, event_key: id(), fibre,
      captured: "2026-12-24T12:50:29.927145+00:00",
      confidence: fibre === "unknown" ? 0.48 : 0.9994720816612244,
      model_version: "sim-v2", calibration: "sim-v2",
    };
    const scan = await ingest(event);
    assert.equal(scan.state, "held");
    assert.equal(scan.model, null);
    assert.equal((await ingest(event)).id, scan.id);
    await assert.rejects(ingest({ ...event, confidence: 0.61 }), { status: 409 });
  }
  console.log("sim-v2 review, retry and conflict checks passed");
}
await call("disable_device", { id: dev.id });
await assert.rejects(
  call("ingest", packet, id(), {
    deviceOnly: true,
    id: "00000000-0000-0000-0000-000000000000",
  }),
  { status: 401 },
);
console.log("advanced scenarios OK");
let accountant = {
  id: id(),
  email: "qa@sample.invalid",
  email_confirmed_at: true,
};
await db.query("insert into auth.users values ($1)", [accountant.id]);
const invitation = await call("invite", {
  email: accountant.email,
  role: "accountant",
});
await call("join", invitation, id(), accountant);
await assert.rejects(call("receive", purchase, id(), accountant), {
  status: 403,
});
await assert.rejects(call("report", { kind: "sales" }, id(), staff), {
  status: 403,
});
await call(
  "publish_profile",
  {
    display_name: "B",
    city: "Erode",
    business_type: "buyer",
    buys: true,
    contact: "office",
    visible: true,
  },
  id(),
  user,
  other,
);
let listing = (await call("listings"))[0].listing;
let interest = await call(
  "enquire",
  { seller: b, listing, quantity: 1, desired: "2030-01-01" },
  id(),
  user,
  other,
);
assert.equal(
  (await call("outgoing", { seller: b }, id(), user, other))[0].id,
  interest.id,
);
await call("decide", { enquiry: interest.id, state: "closed" });
let flagged = await call("flag", {
  target: other,
  kind: "profile",
  reason: "QA",
});
await assert.rejects(
  call("moderate", { case_id: flagged.id, decision: "suspend" }),
  { status: 403 },
);
let mod = { id: id() };
await db.query("insert into auth.users values ($1)", [mod.id]);
await db.query("insert into textile.moderators values ($1)", [mod.id]);
await call("moderate", { case_id: flagged.id, decision: "suspend" }, id(), mod);
await assert.rejects(call("ledger", { party }, id(), mod), { status: 403 });
let staged = await call(
  "draft",
  { kind: "receive", party, lines: [{ unit: "piece", quantity: 2, material }] },
  id(),
  staff,
);
let posted = await call("receive", { draft_id: staged.id, prices: [250] });
assert.equal(+posted.bill.total, 500);
assert.equal(
  (await call("receipt", { id: posted.receipt_id })).snapshot.lines[0].label,
  "cotton",
);
console.log("moderation, enquiries, drafts and receipt OK");
assert.equal((await call("business")).name, "Test");
assert.ok((await call("dashboard")).summary);
assert.equal((await call("dashboard", {}, id(), staff)).revenue, undefined);
assert.ok((await call("analytics")).length);
assert.ok((await call("trace", { batch })).movements.length);
await call("remove_scan", { scan: scan.id, reason: "duplicate" });
assert.equal((await call("scan_summary", { session })).length, 0);
await call("reverse_purchase", { bill: posted.bill.id, reason: "cancel" });
await assert.rejects(
  call("reverse_purchase", { bill: posted.bill.id, reason: "repeat" }),
  { status: 409 },
);
await assert.rejects(
  call("reverse_purchase", { bill: r.bill.id, reason: "invalid" }),
  { status: 409 },
);
let advance = await call("pay", {
  party,
  direction: "out",
  amount: 500,
  allocations: [],
  method: "bank",
});
await call("allocate", { payment: advance.id, bill: r.bill.id, amount: 500 });
await assert.rejects(
  call("allocate", { payment: advance.id, bill: r.bill.id, amount: 1 }),
  { status: 409 },
);
assert.equal(
  +(await call("credits", { party })).find((x) => x.id === advance.id)
    .available,
  0,
);
let template = await call("template", {
  category: "rent",
  next_due: "2020-01-01",
  frequency: "monthly",
  amount: 900,
});
await call("confirm_expense", {
  template: template.id,
  due: "2020-01-01",
  method: "cash",
});
await assert.rejects(
  call("confirm_expense", {
    template: template.id,
    due: "2020-01-01",
    method: "cash",
  }),
  { status: 409 },
);
let sample = {
  garment_key: id(),
  label: "cotton",
  evidence: "care label",
  split: "train",
  readings: { nir850: 22, nir940: 33, nir1050: 14, moisture: 20 },
  calibration: "qa",
};
await call("record_sample", sample);
await assert.rejects(call("record_sample", { ...sample, split: "test" }), {
  status: 409,
});
let originalQuote = (await call("quote_history"))[0];
await call("quote", {
  ...originalQuote,
  price: 1000,
  previous: originalQuote.id,
});
assert.equal(
  (
    await call("compare", { ...spec, city: "Erode", unit: "kg", quantity: 10 })
  )[0].estimated,
  10000,
);
await call("publish_profile", { visible: false });
assert.equal((await call("discover")).length, 0);
assert.equal((await call("sync", { cursor: 999999 })).reset_required, true);
console.log("audit regression tests passed");
await call("preferences", { locale: "ta", preferences: { daily_close: true } });
assert.equal((await call("preferences_read")).locale, "ta");
assert.ok((await call("alerts")).some((a) => a.topic === "daily_close"));
assert.ok((await call("party_history", { party })).payments.length);
assert.equal(
  (await call("party_history", { party }, id(), staff)).payments,
  undefined,
);
assert.ok((await call("duplicates", { phone: "555" })).length);
assert.ok((await call("billing_search", { query: "Revised" })).length);
await assert.rejects(call("billing_search", {}, id(), staff), { status: 403 });
await call("set_rate", { material, unit: "kg", price: 2100, side: "sale" });
assert.ok(
  (await call("inventory", { fibre: "cotton" })).some(
    (l) => l.estimated_value > 0,
  ),
);
assert.ok(
  (await call("inventory", {}, id(), staff)).every((l) => !("price" in l)),
);
assert.equal(
  (
    await call("estimate", {
      lines: [{ material, quantity: 2, unit: "kg" }],
      side: "sale",
    })
  ).total,
  4200,
);
assert.equal((await call("cases", {}, id(), mod)).length, 0);
await call(
  "review_listing",
  { decision: "reinstate", reason: "reviewed" },
  id(),
  mod,
  other,
);
console.log("role projections OK");

const extraReads = [
  "members",
  "audit_log",
  "batches",
  "catalogue",
  "closing_history",
  "device_status",
  "enquiries",
  "models",
  "own_listings",
  "parties",
  "pending_drafts",
  "rates",
  "recurring",
  "samples",
];
for (const op of extraReads) assert.ok(Array.isArray(await call(op)), op);
assert.ok((await call("recover")).cursor);
assert.equal(
  (await call("update_business", { ...setup, name: "Updated" })).name,
  "Updated",
);
await call("archive_material", { id: material, archived: true });
await assert.rejects(call("receive", purchase), { status: 409 });
await call("archive_material", { id: material, archived: false });
await call("publish_profile", { visible: true, buys: true, sells: true });
const draftListing = await call("list_stock", {
  lot,
  quantity: 1,
  asking: 4500,
  city: "Erode",
});
await call("pause", { listing_id: draftListing.id });
assert.equal(
  (await call("resume_listing", { id: draftListing.id })).state,
  "active",
);
let price = await call("quote", {
  material,
  unit: "kg",
  minimum: 1,
  price: 5000,
  city: "Erode",
  terms: "pickup",
  expires: "2099-01-01",
});
await call("withdraw", { quote_id: price.id });
assert.equal(
  (await call("compare", { ...spec, city: "Erode", unit: "kg", quantity: 1 }))
    .length,
  0,
);
let rejected = (await call("stock")).find(
  (x) => x.bucket === "rejects" && +x.available > 0,
);
await call("dispose", { lot: rejected.id, quantity: 1, reason: "damaged" });
await call("adjust", { lot, delta: -1, reason: "count correction" });
const totalStock = (await call("stock")).find((x) => x.id === lot);
assert.equal(+totalStock.available, 69);
// M06/M13/M16. Allocate odd paise over two batches and reconcile returns.
let buy = async (n) => {
  let rec = await call("receive", {
    party,
    lines: [{ quantity: n, unit: "piece", rate: 10, material }],
  });
  let [item] = await call("sort", {
    batch: rec.batch.id,
    confirmed_separation: true,
    outputs: [{ material, quantity: n }],
  });
  return item;
};
let a1 = await buy(6),
  a2 = await buy(6);
let mixed = {
  party,
  discount: 5,
  delivery: 7,
  lines: [
    { lot: a1.id, quantity: 2, rate: 51, unit: "piece" },
    { lot: a2.id, quantity: 3, rate: 37, unit: "piece" },
  ],
};
const pairTotals = async () => {
  let rows = (await call("analytics")).filter((r) =>
    [a1.batch, a2.batch].includes(r.id),
  );
  return [
    "line_revenue",
    "allocated_discount",
    "allocated_delivery",
    "line_profit",
  ].map((k) => rows.reduce((s, r) => s + Number(r[k]), 0));
};
let first = await call("sell", mixed);
assert.deepEqual(await pairTotals(), [215, 5, 7, 165]);
await call("reverse_sale", { bill: first.bill.id, reason: "test" });
assert.deepEqual(await pairTotals(), [0, 0, 0, 0]);
let second = await call("sell", mixed);
for (const line of second.lines)
  for (let i = 0; i < line.quantity; i++)
    await call("return_goods", {
      line: line.id,
      condition: "usable",
      quantity: 1,
    });
assert.deepEqual(await pairTotals(), [7, 5, 7, 7]);
assert.equal(
  +(await call("ledger", { party })).find((l) => l.id === second.bill.id)
    .balance,
  7,
);
for (const [op, params] of [
  ["sell", { ...mixed, discount: 214 }],
  ["receive", { party, lines: [null] }],
  ["estimate", { lines: "bad" }],
  ["profit", { from: "2026-02-30" }],
  ["sell", { ...mixed, lines: [{ ...mixed.lines[0], quantity: 0.5 }] }],
  ["dashboard", { day: "tomorrow" }],
  [
    "pay",
    {
      party,
      amount: 4,
      method: "cash",
      direction: "out",
      allocations: [{ bill: first.bill.id, amount: 9 }],
    },
  ],
])
  await assert.rejects(call(op, params), { status: 422 });
const same = id();
await call("preferences", { locale: "ta" }, same);
await assert.rejects(call("preferences", { locale: "en" }, same), {
  status: 409,
});
console.log(
  "allocation, reversals, partial returns, invalid inputs and retry conflicts OK",
);
const subscription = "a".repeat(48);
await assert.rejects(
  call("register_push", { token: subscription, consent: false }),
  { status: 422 },
);
const subscribed = await call("register_push", { consent: true });
await call("set_low_limit", { lot: a1.id, limit: 10 });
assert.ok(
  (
    await db.query(
      "select topic from textile.push_candidates where target=$1",
      [a1.id],
    )
  ).rows.some((x) => x.topic === "low_stock"),
);
await call("unregister_push", { id: subscribed.id });
assert.equal(
  (await db.query("select count(*)::int n from textile.push_candidates"))
    .rows[0].n,
  0,
);

const source = readFileSync("supabase/functions/trade/core.mjs", "utf8");
const operations = [...source.matchAll(/case "([^"]+)"/g)].map((x) => x[1]);
assert.deepEqual(
  operations.filter((o) => !exercised.has(o)),
  [],
);
for (const op of operations)
  await assert.rejects(call(op, {}, id(), { id: id() }));
console.log(
  operations.length,
  "actions exercised, unrelated identity rejected",
);

const backup = await db.dumpDataDir();
const restored = new PGlite({ loadDataDir: backup });
for (const t of [
  "movements",
  "bills",
  "allocations",
  "payments",
  "lots",
  "members",
  "receipts",
]) {
  const sql = "select * from textile." + t + " order by id";
  assert.deepEqual(
    (await restored.query(sql)).rows,
    (await db.query(sql)).rows,
  );
}
await db.close();
console.log("local restore OK");
const actual = await restored.query(
  "select jsonb_object_agg(table_name,columns) snapshot from (select table_name,string_agg(column_name||':'||udt_name,',' order by ordinal_position) as columns from information_schema.columns where table_schema='textile' group by table_name) t",
);
assert.deepEqual(
  actual.rows[0].snapshot,
  JSON.parse(readFileSync("docs/hosted-columns.json", "utf8")),
);
console.log("restored schema matches hosted columns");
await restored.close();
