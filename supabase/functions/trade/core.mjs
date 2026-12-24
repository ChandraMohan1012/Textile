const uuid = () => crypto.randomUUID();
function check(ok, status = 422) {
  if (!ok) throw Object.assign(Error("invalid request"), { status });
}
const money = (x) => {
  check(Number.isSafeInteger(x) && x >= 0 && x <= 1e12);
  return x;
};
function qty(x, u) {
  check(
    ["kg", "piece"].includes(u) &&
      /^\d+(\.\d{1,3})?$/.test(String(x)) &&
      +x > 0 &&
      +x <= 1e8 &&
      (u === "kg" || Number.isInteger(+x)),
  );
  return +x;
}
const sum = (a) => a.reduce((n, x) => n + Number(x), 0);
const digest = async (x) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(x)),
    ),
    (v) => v.toString(16).padStart(2, "0"),
  ).join("");
export async function trade(
  q,
  user,
  op,
  { business_id: b, data: d = {} },
  key,
) {
  let uid = user.id;
  const one = async (...args) => (await q(...args))[0],
    now = new Date().toISOString();
  await q("set local role textile_api");
  await q("set local search_path=textile,pg_catalog");
  const scope = async (id) =>
    q("select set_config('app.tenant',$1,true),set_config('app.uid',$2,true)", [
      id,
      uid,
    ]);
  await q("set local timezone='Asia/Kolkata'");
  const today = new Date(Date.now() + 19800000).toISOString().slice(0, 10);
  if (op === "businesses") {
    await q("select set_config('app.uid',$1,true)", [uid]);
    return q("select * from textile.my_businesses()");
  }
  if (op === "create_business") b = key;
  check(
    typeof b === "string" &&
      b.match(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/),
  );
  await scope(b);
  if (user.deviceOnly) {
    check(op === "ingest" && d.secret?.length >= 32, 401);
    let actor = await one(
      "select operator from sessions s join devices v on v.id=s.device where s.id=$1 and v.enabled and v.credential_ref=$2",
      [d.event?.session, await digest(d.secret)],
    );
    check(actor, 401);
    uid = actor.operator;
    await scope(b);
  }
  const get = async (t, id) => {
    const row = await one("select * from " + t + " where id=$1", [id]);
    check(row, 404);
    return row;
  };
  async function add(t, o) {
    if (t !== "businesses") o = { ...o, business_id: b };
    let cols = Object.keys(o);
    return one(
      "insert into " +
        t +
        "(" +
        cols.join() +
        ") values(" +
        cols.map((_, i) => "$" + (i + 1)).join() +
        ") returning *",
      Object.values(o).map((x) =>
        x == null ? null : typeof x === "object" ? JSON.stringify(x) : x,
      ),
    );
  }
  const read =
    "dashboard parties catalogue stock ledger profit report receipt alerts search sync estimate discover compare listings enquiries members history closing_history recover pending_drafts device_status outgoing cases batches rates"
      .split(" ")
      .includes(op);
  if (!read) {
    check(key);
    await q("select pg_advisory_xact_lock(hashtextextended($1,0))", [
      b.toLowerCase(),
    ]);
  }
  let m = await one("select * from members where user_id=$1 and active", [uid]);
  if (op === "create_business" && !m) {
    await add("businesses", {
      id: b,
      name: d.name,
      phone: d.phone,
      address: d.address,
      city: d.city,
      timezone: "Asia/Kolkata",
      default_unit: d.unit,
      pilot: false,
    });
    m = await add("members", {
      user_id: uid,
      role: "owner",
      active: true,
      locale: "en",
      preferences: {},
    });
  }
  if (op === "join" && !m) {
    let inv = await one(
      "update invites set accepted_at=now() where token_digest=$1 and lower(email)=lower($2) and accepted_at is null and expires>now() returning *",
      [await digest(d.token), user.email],
    );
    check(inv && user.email_confirmed_at, 403);
    m = await add("members", {
      user_id: uid,
      role: inv.role,
      active: true,
      locale: "en",
      preferences: {},
    });
  }
  if (["moderate", "cases"].includes(op)) {
    check(await one("select uid from moderators"), 403);
    if (op === "cases") return q("select * from cases where resolved is null");
    m = { role: "moderator" };
  }
  check(m, 403);
  const role = m.role,
    owner = role === "owner",
    finance = owner || role === "accountant",
    ops = owner || role === "staff";
  const guard = (ok) => check(ok, 403);
  const hash = await digest(JSON.stringify([op, d]));
  let command;
  if (!read) {
    let prev = await one("select * from commands where actor=$1 and key=$2", [
      uid,
      key,
    ]);
    if (prev) {
      if (typeof prev.response === "string")
        prev.response = JSON.parse(prev.response);
      check(prev.payload_digest === hash, 409);
      guard(prev.response.role === role);
      return prev.response.data;
    }
    check(
      !(await one(
        "select 1 from commands where actor=$1 and created_at>now()-interval '1 minute' offset 600 limit 1",
        [uid],
      )),
      429,
    );
    if (op === "expense")
      check(
        !(await one(
          "select 1 from closings where period=date_trunc('month',$1::date)::date",
          [d.spent],
        )),
        409,
      );
    command = await add("commands", {
      actor: uid,
      key,
      payload_digest: hash,
      result_ref: key,
    });
  }
  const move = (lot, delta, kind) =>
    add("movements", { lot, delta, kind, operation: command.id, actor: uid });
  async function take(l, n, kind) {
    let row = await one(
      "update lots set available=available-$1,version=version+1 where id=$2 and available>=$1 and bucket='saleable' returning *",
      [n, l.id],
    );
    check(row, 409);
    await q(
      "update listings set state='paused' where lot=$1 and state='active' and (select sum(quantity) from listings where lot=$1 and state='active')>$2",
      [l.id, row.available],
    );
    return move(l.id, -n, kind);
  }
  async function payment(party, direction, amount, method, allocations) {
    guard(finance);
    check(
      money(amount) > 0 &&
        sum(allocations.map((a) => money(a.amount))) <= amount,
    );
    let p = await add("payments", {
      party,
      direction,
      amount,
      method,
      paid: now,
    });
    for (let a of allocations) {
      let bill = await get("bills", a.bill);
      check(
        bill.side !== "return" &&
          bill.party === party &&
          direction === (bill.side === "sale" ? "in" : "out"),
      );
      let used = await one("select total-balance n from balances where id=$1", [
        a.bill,
      ]);
      check(+used.n + a.amount <= +bill.total, 409);
      await add("allocations", {
        payment: p.id,
        bill: a.bill,
        amount: a.amount,
      });
    }
    await add("receipts", {
      number: p.id,
      payment: p.id,
      snapshot: { p, allocations },
      issued: now,
    });
    return p;
  }
  async function totalsFor(from, to) {
    const t = await one(
      `select
coalesce((select sum(case when side='sale' then total else -total end) from bills where side in ('sale','return') and issued between $1 and $2),0) revenue,
coalesce((select sum(total) from bills where side='purchase' and issued between $1 and $2),0) purchases,
coalesce((select sum(case when b.side='sale' then cost else -cost end) from lines join bills b on b.id=bill where b.side in ('sale','return') and issued between $1 and $2),0) cost,
coalesce((select sum(amount) from expenses where batch is null and spent between $1 and $2),0) overhead,
coalesce((select sum(case when direction='in' then amount else -amount end) from payments where paid::date between $1 and $2),0)-coalesce((select sum(amount) from expenses where spent between $1 and $2),0) cash_change,
coalesce((select sum(total+coalesce((select sum(amount) from expenses where batch=b.id),0)) from batches b join bills on bills.batch=b.id where b.state='lost' and b.created_at::date between $1 and $2),0) lost`,
      [from, to],
    );
    let gross = t.revenue - t.cost - t.lost;
    return { ...t, gross, net: gross - t.overhead };
  }
  async function run() {
    switch (op) {
      case "reactivate":
        guard(owner);
        return one(
          "update members set active=true where user_id=$1 and role!='owner' returning id",
          [d.user],
        );
      case "edit_party":
        guard(ops);
        check(d.name?.trim() && d.phone?.trim());
        return one(
          "update parties set name=$1,phone=$2,company=$3,address=$4,archived=coalesce($5,archived),version=version+1 where id=$6 and version=$7 returning *",
          [
            d.name,
            d.phone,
            d.company ?? null,
            d.address ?? null,
            d.archived ?? null,
            d.id,
            d.expected_version,
          ],
        );
      case "release_model": {
        guard(owner);
        let model = await get("models", d.id);
        check(
          d.reviewed === true &&
            model.metrics?.f1 > 0 &&
            model.metrics.f1 <= 1 &&
            model.metrics.parity === true &&
            model.metrics.overlap === 0,
        );
        await q("update models set status='retired' where status='approved'");
        return one(
          "update models set status='approved' where id=$1 returning *",
          [d.id],
        );
      }
      case "device_status":
        guard(ops);
        return q("select id,serial,enabled,heartbeat from devices");
      case "disable_device":
        guard(owner);
        return one(
          "update devices set enabled=false where id=$1 returning id",
          [d.id],
        );
      case "refund":
      case "reverse_payment": {
        guard(finance);
        check(d.reason?.trim());
        let p;
        if (op === "refund") {
          let bill = await one("select * from balances where id=$1", [d.bill]);
          check(
            bill &&
              bill.side === "sale" &&
              money(d.amount) > 0 &&
              d.amount <= -bill.balance,
            409,
          );
          p = await add("payments", {
            party: bill.party,
            amount: d.amount,
            direction: "out",
            method: d.method,
            paid: now,
            refund_bill: bill.id,
          });
        } else {
          let orig = await get("payments", d.payment);
          check(
            !orig.reversal &&
              !(await one("select id from payments where reversal=$1", [
                orig.id,
              ])),
            409,
          );
          check(
            !(await one(
              "select 1 from allocations a join payments p on p.refund_bill=a.bill where a.payment=$1 and not exists(select 1 from payments r where r.reversal=p.id)",
              [orig.id],
            )),
            409,
          );
          p = await add("payments", {
            party: orig.party,
            amount: orig.amount,
            direction: orig.direction === "out" ? "in" : "out",
            method: orig.method,
            paid: now,
            reversal: orig.id,
          });
        }
        await add("receipts", {
          number: p.id,
          payment: p.id,
          snapshot: { payment: p, reason: d.reason },
          issued: now,
        });
        return p;
      }
      case "reverse_sale": {
        guard(owner);
        check(d.reason?.trim());
        let orig = await get("bills", d.bill);
        check(
          orig.side === "sale" &&
            !(await one("select 1 from bills where reversal=$1", [orig.id])),
          409,
        );
        let credit = await add("bills", {
          reference: key,
          party: orig.party,
          side: "return",
          issued: today,
          discount: orig.discount,
          delivery: orig.delivery,
          total: orig.total,
          reversal: orig.id,
        });
        for (let l of await q("select * from lines where bill=$1", [orig.id])) {
          await q(
            "update lots set available=available+$1,version=version+1 where id=$2",
            [l.quantity, l.lot],
          );
          let mv = await move(l.lot, l.quantity, "reverse_sale");
          await add("lines", {
            bill: credit.id,
            material: l.material,
            lot: l.lot,
            unit: l.unit,
            quantity: l.quantity,
            rate: l.rate,
            amount: l.amount,
            cost: l.cost,
            returned_line: l.id,
            movement_id: mv.id,
          });
        }
        await add("receipts", {
          number: key,
          bill: credit.id,
          snapshot: { credit, reason: d.reason },
          issued: now,
        });
        return credit;
      }
      case "close_month": {
        guard(finance);
        check(/^\d{4}-\d{2}$/.test(d.month) && d.month < today.slice(0, 7));
        let from = d.month + "-01",
          end = new Date(from);
        end.setUTCMonth(end.getUTCMonth() + 1, 0);
        return add("closings", {
          period: from,
          summary: await totalsFor(from, end.toISOString().slice(0, 10)),
        });
      }
      case "closing_history":
        guard(finance);
        return q("select * from closings order by period desc");
      case "pending_drafts":
        guard(ops);
        return q("select * from drafts where state='pending'");
      case "batches":
        return q("select * from batches order by created_at desc");
      case "rates":
        guard(finance);
        return q("select * from rates order by effective desc");
      case "recover":
        return {
          cursor: (await one("select coalesce(max(sequence),0) n from outbox"))
            .n,
          stock: await q("select * from lots"),
          parties: await q("select * from parties"),
          materials: await q("select * from materials"),
        };
      case "search": {
        let args = [
          "%" + (d.query || "") + "%",
          d.from || "1900-01-01",
          d.to || "9999-12-31",
          d.fibre || null,
        ];
        let parties = await q(
          "select * from parties where name ilike $1 or phone ilike $1 limit 100",
          [args[0]],
        );
        let batches = await q(
          "select distinct b.* from batches b join parties p on b.supplier=p.id left join lots l on l.batch=b.id left join materials m on m.id=l.material where (b.reference ilike $1 or p.name ilike $1) and received_at::date between $2 and $3 and ($4::text is null or m.fibre=$4) limit 100",
          args,
        );
        let sales = await q(
          "select distinct b.id,b.reference,b.issued,p.name" +
            (finance ? ",b.total,b.balance" : "") +
            " from balances b join parties p on p.id=b.party join lines l on b.id=l.bill left join materials m on m.id=l.material where b.side='sale' and (p.name ilike $1 or b.reference ilike $1) and issued between $2 and $3 and ($4::text is null or m.fibre=$4) limit 100",
          args,
        );
        return { parties, batches, sales };
      }
      case "alerts": {
        const conditions = [
          "select id target,'low_stock' topic,created_at due from lots where available<=low_limit and bucket='saleable'",
          "select id,'unfinished',received_at from batches where state='received' and received_at<now()-interval '24 hours'",
          "select id,'offline',heartbeat from devices where enabled and heartbeat<now()-interval '5 minutes'",
        ];
        if (finance)
          conditions.push(
            "select id,'due',due::timestamptz from balances where balance>0 and due<=current_date",
          );
        if (owner)
          conditions.push(
            "select id,'enquiry',created_at from enquiries where state='new'",
          );
        return q(
          "with reminders as (" +
            conditions.join(" union all ") +
            ") select r.*,a.id from reminders r left join alerts a on a.target=r.target and a.topic=r.topic and a.recipient=$1 where a.id is null order by due",
          [uid],
        );
      }
      case "acknowledge":
        return add("alerts", {
          recipient: uid,
          target: d.target,
          topic: d.topic,
          due: now,
          state: "read",
        });
      case "set_low_limit":
        guard(owner);
        return one("update lots set low_limit=$1 where id=$2 returning *", [
          d.limit,
          d.lot,
        ]);

      case "return_goods": {
        guard(owner);
        let line = await get("lines", d.line),
          original = await get("bills", line.bill);
        check(
          original.side === "sale" &&
            ["usable", "damaged"].includes(d.condition),
        );
        let prior = await one(
          "select coalesce(sum(quantity),0) quantity,coalesce(sum(amount),0) amount,coalesce(sum(cost),0) cost from lines where returned_line=$1",
          [line.id],
        );
        let quantity = qty(d.quantity, line.unit),
          remaining = line.quantity - prior.quantity;
        check(quantity <= remaining + 0.000001, 409);
        let subtotal =
          original.total - original.delivery + Number(original.discount);
        let share = subtotal
          ? Math.round(
              (line.amount * (subtotal - original.discount)) / subtotal,
            )
          : 0;
        let amount = Math.round(
          ((share - prior.amount) * quantity) / remaining,
        );
        let cost = Math.round(
          ((line.cost - prior.cost) * quantity) / remaining,
        );
        let lot = await get("lots", line.lot);
        if (d.condition === "usable")
          await q(
            "update lots set available=available+$1,version=version+1 where id=$2",
            [quantity, lot.id],
          );
        else
          lot = await add("lots", {
            batch: lot.batch,
            material: line.material,
            bucket: "rejects",
            available: quantity,
          });
        let mv = await move(lot.id, quantity, "return");
        if (d.condition === "damaged")
          await add("waste", {
            movement: mv.id,
            cause: "return",
            disposition: "held",
          });
        let credit = await add("bills", {
          reference: key,
          party: original.party,
          side: "return",
          issued: today,
          discount: 0,
          delivery: 0,
          total: amount,
          reversal: original.id,
        });
        await add("lines", {
          bill: credit.id,
          material: line.material,
          lot: lot.id,
          unit: line.unit,
          quantity,
          rate: line.rate,
          amount,
          cost,
          returned_line: line.id,
          movement_id: mv.id,
        });
        await add("receipts", {
          number: key,
          bill: credit.id,
          snapshot: { credit, quantity, condition: d.condition },
          issued: now,
        });
        return credit;
      }
      case "adjust":
      case "reject":
      case "dispose": {
        guard(op === "reject" ? ops : owner);
        let lot = await get("lots", d.lot),
          bt = await get("batches", lot.batch);
        let n = qty(op === "adjust" ? Math.abs(d.delta) : d.quantity, bt.unit);
        check(d.reason || d.cause);
        if (op === "reject") {
          let mv = await take(lot, n, "reject");
          let held = await add("lots", {
            batch: bt.id,
            material: lot.material,
            bucket: "rejects",
            available: n,
          });
          await move(held.id, n, "reject");
          return add("waste", {
            movement: mv.id,
            cause: d.cause,
            disposition: "held",
          });
        }
        if (op === "dispose") check(lot.bucket === "rejects");
        else check(lot.bucket === "saleable");
        let delta = op === "dispose" || d.delta < 0 ? -n : n;
        let result = await one(
          "update lots set available=available+$1,version=version+1 where id=$2 and available+$1>=0 returning *",
          [delta, d.lot],
        );
        check(result, 409);
        await add("movements", {
          lot: lot.id,
          delta,
          kind: op,
          operation: command.id,
          actor: uid,
          reason: d.reason,
        });
        await q("update listings set state='paused' where lot=$1", [lot.id]);
        return result;
      }
      case "moderate": {
        guard(await one("select uid from moderators"));
        check(["suspend", "dismiss"].includes(d.decision));
        let c = await one(
          "update cases set reviewer=$1,decision=$2,resolved=now() where id=$3 and resolved is null returning *",
          [uid, d.decision, d.case_id],
        );
        check(c, 404);
        if (d.decision === "suspend") {
          await scope(c.target);
          await q("update profiles set visible=false,verification='suspended'");
          await scope(b);
        }
        return c;
      }
      case "join":
      case "create_business":
        return m;
      case "members":
        guard(owner);
        return q("select * from members");
      case "invite": {
        check(
          typeof d.email === "string" &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email),
        );
        guard(owner);
        check(["staff", "accountant"].includes(d.role));
        check(
          !(await one(
            "select 1 from invites where created_at>now()-interval '1 hour' offset 30 limit 1",
          )),
          429,
        );
        let token = uuid();
        await add("invites", {
          email: d.email,
          role: d.role,
          token_digest: await digest(token),
          expires: new Date(Date.now() + 86400000).toISOString(),
        });
        return { token, business_id: b };
      }
      case "revoke":
        guard(owner);
        check(d.user !== uid);
        return one(
          "update members set active=false where user_id=$1 and role!='owner' returning id",
          [d.user],
        );
      case "preferences":
        check(["ta", "en"].includes(d.locale));
        return one(
          "update members set locale=$1,preferences=$2 where id=$3 returning *",
          [d.locale, JSON.stringify(d.preferences || {}), m.id],
        );
      case "save_party":
        check(
          typeof d.name === "string" &&
            d.name.trim() &&
            typeof d.phone === "string" &&
            d.phone.trim(),
        );
        guard(ops);
        return add("parties", {
          name: d.name,
          phone: d.phone,
          archived: false,
          buys: !!d.buys,
          supplies: !!d.supplies,
          preferences: {},
        });
      case "save_material":
        guard(owner);
        return add("materials", {
          fibre: d.fibre,
          category: d.category,
          colour: d.colour,
          grade: d.grade,
          archived: false,
        });
      case "set_rate":
        guard(owner);
        return add("rates", {
          material: d.material,
          party: d.party,
          side: d.side,
          unit: d.unit,
          price: money(d.price),
          effective: d.effective || now,
        });
      case "estimate": {
        guard(finance);
        let amounts = [];
        for (let l of d.lines) {
          let r = await one(
            "select * from rates where material=$1 and (party=$2 or party is null) and side=$3 and unit=$4 and effective<=now() order by party nulls last,effective desc limit 1",
            [l.material, d.party || null, d.side, l.unit],
          );
          amounts.push(
            r ? Math.round(qty(l.quantity, l.unit) * r.price) : null,
          );
        }
        return {
          amounts,
          total: sum(amounts),
          partial: amounts.includes(null),
        };
      }
      case "draft":
        check(
          ["sell", "receive"].includes(d.kind) &&
            Array.isArray(d.lines) &&
            d.lines.length,
        );
        guard(ops);
        return add("drafts", {
          author: uid,
          party: d.party,
          kind: d.kind,
          state: "pending",
          lines: d.lines.map((l) => ({
            quantity: qty(l.quantity, l.unit),
            unit: l.unit,
            material: l.material,
            lot: l.lot,
          })),
        });
      case "receive":
      case "sell": {
        guard(owner);
        let purchase = op === "receive",
          party = d.party,
          items = d.lines,
          batch;
        if (d.draft_id) {
          let draft = await one(
            "update drafts set state='posted' where id=$1 and state='pending' returning *",
            [d.draft_id],
          );
          check(
            draft &&
              draft.kind === op &&
              Array.isArray(d.prices) &&
              d.prices.length === draft.lines.length,
            409,
          );
          party = draft.party;
          items = draft.lines.map((l, i) => ({ ...l, rate: d.prices[i] }));
        }
        check(Array.isArray(items) && items.length > 0 && items.length <= 250);
        const contact = await get("parties", party);
        check(!contact.archived);
        check(purchase ? contact.supplies : contact.buys);
        const unit = items[0].unit;
        if (purchase) {
          check(items.every((l) => l.unit === unit));
          let received = sum(items.map((l) => qty(l.quantity, unit)));
          batch = await add("batches", {
            reference: key,
            supplier: party,
            unit,
            received,
            received_at: now,
            state: "received",
          });
          let raw = await add("lots", {
            batch: batch.id,
            bucket: "unsorted",
            available: received,
          });
          await move(raw.id, received, "receive");
        }
        let lines = [];
        for (let l of items) {
          let quantity = qty(l.quantity, l.unit),
            rate = money(l.rate),
            amount = money(Math.round(quantity * rate)),
            cost = 0,
            material = l.material,
            movement_id;
          if (!purchase) {
            let lot = await get("lots", l.lot),
              bt = await get("batches", lot.batch);
            check(
              bt.unit === l.unit &&
                (!l.expected_version || +l.expected_version === +lot.version),
              409,
            );
            material = lot.material;
            let values = await one(
              `select (select total from bills where batch=$1)+coalesce((select sum(amount) from expenses where batch=$1),0) base,
(select sum(available) from lots where batch=$1 and bucket='saleable') remaining,
coalesce((select sum(case when returned_line is null then cost else -cost end) from lines join lots on lots.id=lines.lot where lots.batch=$1),0) used`,
              [bt.id],
            );
            let prior = lines.filter((x) => x.bt === bt.id);
            cost = Math.round(
              ((values.base - values.used - sum(prior.map((x) => x.cost))) *
                quantity) /
                values.remaining,
            );
            movement_id = (await take(lot, quantity, "sale")).id;
            l.bt = bt.id;
          }
          lines.push({
            bt: l.bt,
            unit: l.unit,
            quantity,
            rate,
            amount,
            cost,
            material,
            lot: purchase ? null : l.lot,
            movement_id,
          });
        }
        let discount = money(d.discount ?? 0),
          delivery = money(d.delivery ?? 0),
          total = money(sum(lines.map((l) => l.amount)) - discount + delivery);
        let bill = await add("bills", {
          party,
          batch: batch?.id,
          reference: key,
          side: purchase ? "purchase" : "sale",
          issued: today,
          due: d.due,
          total,
          discount,
          delivery,
        });
        for (let l of lines) {
          let { bt, ...values } = l;
          l.id = (await add("lines", { ...values, bill: bill.id })).id;
        }
        let paid = money((purchase ? d.advance : d.paid) ?? 0);
        if (paid) check(typeof d.method === "string" && d.method.trim());
        if (paid)
          await payment(party, purchase ? "out" : "in", paid, d.method, [
            { bill: bill.id, amount: paid },
          ]);
        let receipt = await add("receipts", {
          number: key,
          bill: bill.id,
          snapshot: {
            business: (await get("businesses", b)).name,
            bill,
            contact,
            lines: await Promise.all(
              lines.map(async (l) => ({
                ...l,
                label: l.material
                  ? (await get("materials", l.material)).fibre
                  : "Mixed",
              })),
            ),
            paid,
            balance: total - paid,
          },
          issued: now,
        });
        return {
          bill,
          batch,
          lines,
          receipt_id: receipt.id,
          balance: total - paid,
        };
      }
      case "sort": {
        check(Array.isArray(d.outputs));
        guard(ops);
        let bt = await get("batches", d.batch);
        check(bt.state === "received" && d.confirmed_separation === true, 409);
        let outputs = d.outputs.map((l) => ({
          material: l.material,
          quantity: qty(l.quantity, bt.unit),
          bucket: "saleable",
        }));
        for (let k of ["rejects", "loss"])
          if (d[k]) outputs.push({ quantity: qty(d[k], bt.unit), bucket: k });
        check(
          Math.round(sum(outputs.map((x) => x.quantity)) * 1000) ===
            Math.round(bt.received * 1000),
        );
        let raw = await one(
          "update lots set available=0 where batch=$1 and bucket='unsorted' returning id",
          [bt.id],
        );
        await move(raw.id, -bt.received, "sort");
        let result = [];
        for (let o of outputs) {
          if (o.bucket === "saleable") check(o.material);
          let lot = await add("lots", {
            batch: bt.id,
            material: o.material,
            bucket: o.bucket,
            available: o.bucket === "loss" ? 0 : o.quantity,
          });
          let mv = await move(lot.id, o.quantity, "sort");
          if (o.bucket !== "saleable")
            await add("waste", {
              movement: mv.id,
              cause: d.reason || o.bucket,
              disposition: o.bucket,
            });
          if (o.bucket === "loss") await move(lot.id, -o.quantity, "loss");
          result.push(lot);
        }
        await q(
          "update batches set state=case when exists(select 1 from lots where batch=$1 and bucket='saleable') then 'sorted' else 'lost' end where id=$1",
          [bt.id],
        );
        return result;
      }

      case "expense":
        guard(finance);
        if (d.batch)
          check(
            !(await one(
              "select 1 from lines join lots on lots.id=lines.lot where lots.batch=$1",
              [d.batch],
            )),
            409,
          );
        return add("expenses", {
          batch: d.batch,
          category: d.category,
          amount: money(d.amount),
          method: d.method,
          spent: d.spent,
        });
      case "template":
        guard(finance);
        return add("templates", {
          category: d.category,
          amount: money(d.amount),
          next_due: d.next_due,
          frequency: d.frequency,
        });
      case "pay":
        check(
          Array.isArray(d.allocations) &&
            typeof d.method === "string" &&
            d.method.trim(),
        );
        check(["in", "out"].includes(d.direction));
        return payment(d.party, d.direction, d.amount, d.method, d.allocations);
      case "ledger":
        guard(finance);
        return q("select * from balances where party=$1", [d.party]);
      case "receipt":
        guard(finance);
        let rec = await get("receipts", d.id);
        return {
          ...rec,
          reversed: !!(await one(
            "select 1 from bills where reversal=$1 union all select 1 from payments where reversal=$2",
            [rec.bill, rec.payment],
          )),
        };
      case "dashboard":
      case "report":
      case "profit": {
        let stock = await q(
          "select fibre,unit,sum(available) quantity from lots l join materials m on m.id=l.material join batches b on b.id=l.batch where bucket='saleable' group by fibre,unit",
        );
        if (!finance) {
          guard(op === "dashboard" || (op === "report" && d.kind === "stock"));
          return { stock };
        }
        let range = [d.from || "1900-01-01", d.to || "9999-12-31"];
        check(range[0] <= range[1]);
        const queries = {
          sales:
            "select reference,issued,total,balance from balances where side='sale' and issued between $1 and $2",
          purchases:
            "select reference,issued,total,balance from balances where side='purchase' and issued between $1 and $2",
          dues: "select side,reference,due,balance from balances where balance<>0 and issued between $1 and $2",
          expenses:
            "select category,spent,amount from expenses where spent between $1 and $2",
          payments:
            "select direction,method,paid,amount from payments where paid::date between $1 and $2",
          waste:
            "select cause,disposition,sum(abs(delta)) quantity,b.unit from waste w join movements m on m.id=w.movement join lots l on l.id=m.lot join batches b on b.id=l.batch where w.created_at::date between $1 and $2 group by cause,disposition,b.unit",
          collection:
            "select m.fibre,b.unit,sum(mv.delta) quantity from movements mv join lots l on mv.lot=l.id join batches b on b.id=l.batch join materials m on m.id=l.material where mv.kind='sort' and l.bucket='saleable' and mv.created_at::date between $1 and $2 group by m.fibre,b.unit",
          scans:
            "select coalesce(c.replacement,s.fibre) fibre,count(*) pieces from scans s left join lateral (select replacement from corrections where scan=s.id order by created_at desc limit 1)c on true where (s.state='accepted' or c.replacement is not null) and s.captured::date between $1 and $2 group by 1",
        };
        if (op === "report" && d.kind && d.kind !== "profit") {
          if (d.kind === "stock") return { stock };
          check(Object.hasOwn(queries, d.kind));
          return { rows: await q(queries[d.kind], range), range };
        }
        return { stock, ...(await totalsFor(...range)) };
      }
      case "stock":
        return q(
          "select l.*,b.unit from lots l join batches b on b.id=l.batch",
        );
      case "parties":
        return q(
          "select * from parties where name ilike $1 or phone ilike $1 limit 100",
          ["%" + (d.query || "") + "%"],
        );
      case "catalogue":
        return q("select * from materials");
      case "sync":
        return q(
          "select sequence,topic,target from outbox where sequence>$1 order by sequence limit 100",
          [d.cursor || 0],
        );
      case "pair":
        guard(owner);
        check(typeof d.secret === "string" && d.secret.length >= 32);
        return add("devices", {
          serial: d.serial,
          credential_ref: await digest(d.secret),
          enabled: true,
        });
      case "session": {
        guard(ops);
        if (d.action === "open")
          return add("sessions", {
            batch: d.batch,
            device: d.device,
            operator: uid,
            state: "open",
            started: now,
          });
        let state = { pause: "paused", resume: "open", close: "closed" }[
          d.action
        ];
        check(state);
        return one(
          "update sessions set state=$1,ended=case when $1='closed' then now() end where id=$2 and state!='closed' returning *",
          [state, d.session],
        );
      }
      case "manual_scan":
      case "ingest": {
        guard(ops);
        let e = d.event || d,
          s = await get("sessions", e.session),
          device = null;
        if (op === "ingest") {
          let dev = await get("devices", s.device);
          guard(dev.enabled && dev.credential_ref === (await digest(d.secret)));
          device = dev.id;
          await q("update devices set heartbeat=now() where id=$1", [device]);
        }
        check(["cotton", "polyester", "blend", "unknown"].includes(e.fibre));
        let old = await one(
          "select * from scans where session=$1 and event_key=$2",
          [s.id, e.event_key],
        );
        if (old) {
          check(old.fibre === e.fibre && old.device === device, 409);
          return old;
        }
        let model =
          device &&
          (await one(
            "select id from models where model_version=$1 and calibration=$2 and status='approved'",
            [e.model_version, e.calibration],
          ));
        return add("scans", {
          session: s.id,
          device,
          event_key: e.event_key,
          fibre: e.fibre,
          confidence: e.confidence,
          model: model?.id,
          captured: e.captured || now,
          source: device ? "device" : "manual",
          state:
            s.state === "open" && (!device || model) && e.fibre !== "unknown"
              ? "accepted"
              : "held",
        });
      }
      case "correct":
        guard(ops);
        check(
          ["cotton", "polyester", "blend", "unknown"].includes(d.replacement),
        );
        return add("corrections", {
          scan: d.scan,
          replacement: d.replacement,
          reason: d.reason,
          reviewer: uid,
        });
      case "history":
        return q(
          "select s.*,coalesce((select replacement from corrections where scan=s.id order by created_at desc limit 1),s.fibre) effective from scans s where session=$1",
          [d.session],
        );
      case "register_model":
        check(
          d.metrics?.overlap === 0 && d.metrics?.f1 >= 0 && d.metrics?.f1 <= 1,
        );
        guard(owner);
        return add("models", {
          model_version: d.version,
          metrics: d.metrics,
          calibration: d.calibration,
          artifact_path: d.artifact_path,
          status: "candidate",
        });
      case "publish_profile": {
        guard(owner);
        let p = await one("select * from profiles");
        check(p?.verification !== "suspended", 403);
        await q("update businesses set pilot=$1", [!!d.visible]);
        if (p)
          return one("update profiles set visible=$1 where id=$2 returning *", [
            !!d.visible,
            p.id,
          ]);
        return add("profiles", {
          display_name: d.display_name,
          city: d.city,
          business_type: d.business_type,
          buys: !!d.buys,
          sells: !!d.sells,
          contact: d.contact,
          verification: "pending",
          visible: !!d.visible,
        });
      }
      case "quote":
        guard(
          owner && (await one("select 1 from profiles where visible and buys")),
        );
        check(Date.parse(d.expires) > Date.now());
        return add("quotes", {
          material: d.material,
          unit: d.unit,
          price: money(d.price),
          minimum: qty(d.minimum, d.unit),
          city: d.city,
          terms: d.terms,
          expires: d.expires,
          state: "active",
        });
      case "withdraw":
        guard(owner);
        return one(
          "update quotes set state='withdrawn' where id=$1 returning id",
          [d.quote_id],
        );
      case "list_stock": {
        guard(
          owner &&
            (await one("select 1 from profiles where visible and sells")),
        );
        let l = await get("lots", d.lot),
          bt = await get("batches", l.batch);
        let listed = await one(
          "select coalesce(sum(quantity),0) n from listings where lot=$1 and state='active'",
          [l.id],
        );
        check(
          l.bucket === "saleable" &&
            +listed.n + qty(d.quantity, bt.unit) <= +l.available,
          409,
        );
        return add("listings", {
          lot: l.id,
          quantity: d.quantity,
          asking: money(d.asking),
          city: d.city,
          photos: d.photos || [],
          state: "active",
        });
      }
      case "pause":
        guard(owner);
        return one(
          "update listings set state='paused' where id=$1 returning id",
          [d.listing_id],
        );
      case "discover":
      case "compare":
      case "listings":
        guard(owner);
        return q("select * from textile.market($1,$2::jsonb)", [
          op,
          JSON.stringify(d),
        ]).then((a) => a.map((x) => x.market));
      case "enquire": {
        guard(
          owner && (await one("select 1 from profiles where visible and buys")),
        );
        check(typeof d.seller === "string" && d.seller.toLowerCase() !== b);
        await scope(d.seller);
        try {
          let l = await get("listings", d.listing),
            lot = await get("lots", l.lot),
            bt = await get("batches", lot.batch);
          check(
            l.state === "active" &&
              qty(d.quantity, bt.unit) <= +l.quantity &&
              (await one("select 1 from profiles where visible and sells")),
          );
          return await one(
            "insert into enquiries(business_id,listing,buyer_business,quantity,desired,note,state) values($1,$2,$3,$4,$5,$6,'new') returning *",
            [d.seller, l.id, b, d.quantity, d.desired, d.note || ""],
          );
        } finally {
          await scope(b);
        }
      }
      case "outgoing": {
        guard(owner);
        try {
          await scope(d.seller);
          return await q("select * from enquiries where buyer_business=$1", [
            b,
          ]);
        } finally {
          await scope(b);
        }
      }
      case "enquiries":
        guard(owner);
        return q("select * from enquiries");
      case "decide":
        guard(owner);
        check(["viewed", "closed", "declined"].includes(d.state));
        return one("update enquiries set state=$1 where id=$2 returning *", [
          d.state,
          d.enquiry,
        ]);
      case "flag":
        guard(owner);
        return add("cases", {
          reporter: uid,
          target: d.target,
          kind: d.kind,
          reason: d.reason,
        });
      default:
        check(false, 404);
    }
  }
  let result = await run();
  check(result != null, 404);
  if (!read) {
    await q("update commands set response=$1 where id=$2", [
      JSON.stringify({ role, data: result }),
      command.id,
    ]);
    await add("audit", {
      reason: typeof d.reason === "string" ? d.reason : null,
      actor: uid,
      action: op,
      target: result.id || key,
      operation: command.id,
    });
    let row = await one(
      "insert into public.textile_changes values($1,1) on conflict(business_id) do update set revision=textile_changes.revision+1 returning revision",
      [b],
    );
    await add("outbox", { sequence: row.revision, topic: op, target: key });
  }
  return result;
}
