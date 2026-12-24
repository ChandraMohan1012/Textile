# Textile business · Backend blueprint

**Phase 2A · Design for review** — 28 modules, 34 proposed tables. This is an implementation contract for the Phase 1 plan. No migrations have been applied. The market pilot can be disabled without disrupting private trading.

## Data flow

~~~text
Flutter → Supabase Auth → verified user → v1 API → membership + role check
                                                   ↓
SQLite drafts → review → same request key → PostgreSQL transaction
                                           ├─ stock + bills + payments
                                           ├─ audit + retry result
                                           └─ outbox → private event → app refresh

ESP32 → authenticated ingestion → session check → scans → operator review
Manual entry ────────────────────────────────────────────┘
Confirmed sorting → lots → owner sale → receipt → private download
Owner publication → public fields only → other owners → enquiry
~~~

## API and acceptance register

All routes below are proposed POST operations under /functions/v1/trade/v1/. Each operation receives a JSON object with business_id and data containing the named fields. Mutations require a UUID Idempotency-Key header and updates require expected_version. Use Bearer access tokens except on the device endpoint. Supabase Auth handles signup, login, recovery and refresh. Business creation and invite acceptance derive the tenant server-side.

O = owner, S = staff, A = accountant, D = paired device, P = separately authorised moderator, T = internal ML pipeline. A slash in the operation column separates alternative operation names. Read access can be narrower than write access. Each final column is a test to run in staging.

Module | Caller | Operation and data | Result | Acceptance check
---|---|---|---|---
M01 | User then O | create_business(name,city,phone,address,unit) / invite(email,role) / join(token) / revoke(user) | business and membership IDs | Reject expired or reused invitation
M02 | OSA | dashboard(day) | Role-filtered totals and links | Credit sale changes revenue without cash
M03 | OS write, OSA read | save_party(name,phone,buys,supplies) / parties(query) | Contact ID or page | Archive retains prior receipts
M04 | O write, OSA read | save_material(fibre,category,colour,grade) / catalogue() | Specification ID or page | Preserve distinct grades
M05 | O write, OA read | set_rate(material,party?,unit,side,price,effective) / estimate(lines,party) | Source and subtotal | Missing rate marks partial estimate
M06 | OS draft, O post | draft(kind,party,lines) / receive(draft_id,prices,advance,due) | Batch, bill and receipt IDs | Repeat creates one batch
M07 | OS | sort(batch,outputs,rejects,loss,confirmed_separation) | Lot IDs and remaining input | Reject 95 kg accounted against 100 kg
M08 | OS | session(batch,device?,action) / manual_scan(session,fibre,event_key) / correct(scan,replacement,reason) | Session or corrected counts | Correction preserves raw prediction
M09 | O pair, D ingest | pair(serial) / ingest(event) | Device ID or event acknowledgement | Old session cannot affect new batch
M10 | T | register_model(version,metrics,calibration,artifact_path) | Candidate ID | Reject evaluation with overlapping garments
M11 | OSA read, O adjust | stock(filters) / adjust(lot,delta,reason) | Balance and movement ID | Concurrent sales cannot oversell
M12 | OS record, O approve disposal | reject(lot,quantity,cause) / dispose(lot,quantity,reason) | Reject movement | Disposal leaves saleable stock unchanged
M13 | O | sell(party,lines,discount,delivery,due,paid) / return_goods(line,quantity,condition) | Bill and receipt IDs | Cumulative returns cannot exceed sale
M14 | OA | pay(party,direction,method,amount,allocations) / ledger(party) | Payment ID and balances | Block allocation across parties
M15 | OA | expense(category,amount,batch?,method,spent) / template(category,amount,frequency) | Expense or template ID | Template alone creates no expense
M16 | OA | profit(from,to,batch?) | Revenue, cost, gross, net | Unsold units carry cost forward
M17 | OSA scoped | report(kind,filters,format,locale) / download(export_id) | Job or authorised file | Staff financial export denied
M18 | OA | receipt(bill_id or payment_id,locale) | Original snapshot rendered to PDF | Reprint preserves number and amounts
M19 | OSA scoped | search(query,filters,cursor) | Permitted page | Staff cannot search by price
M20 | OSA self | alerts(cursor) / acknowledge(alert_id) | Reminders | No overdue alert after settlement
M21 | OSA self | preferences(locale,theme,alerts) | Updated preferences | Tamil persists across sessions
M22 | OSA scoped | sync(cursor) | Changes or reset_required | Revoked access fails before replay
M23 | O | publish_profile(display_name,city,contact,buys,sells) / discover(filters) | Public fields | Hidden profiles disappear
M24 | O | quote(material,unit,price,minimum,city,terms,expires) / withdraw(quote_id) | Active version | Expired rate excluded without waiting for cron
M25 | O | compare(specification,unit,quantity,city) | Eligible ranked offers | 80 kg excludes 100 kg minimum
M26 | O | list_stock(lot,quantity,asking,photos) / pause(listing_id) | Listing ID | Stock sale caps publication
M27 | O | enquire(listing,quantity,desired,note) / decide(enquiry,state) | Enquiry ID | No movement or bill
M28 | O report, P decide | flag(target,reason) / moderate(case_id,decision,reason) | Case reference | Moderator cannot read ledger

Use UTC timestamps, local ISO dates, UUID identifiers and decimal strings for quantity. Monetary values are integer paise. Read pages default to 50 rows, maximum 100, sorted by creation time and ID. Return data, version and request_id. Errors return code, field and request_id. Map invalid session to 401, forbidden action to 403, unseen object to 404, stock/version/key conflict to 409, validation to 422 and throttling to 429. Retry network or 5xx failures with the original key and exponential backoff.

### Sale example

POST /functions/v1/trade/v1/sell with a new Idempotency-Key and owner token.

~~~json
{"business_id":"11111111-1111-4111-8111-111111111111","data":{
  "party":"22222222-2222-4222-8222-222222222222",
  "lines":[{"lot":"33333333-3333-4333-8333-333333333333",
    "expected_version":4,"quantity":"20.000","unit":"kg","rate":4800}],
  "discount":0,"delivery":0,"due":"2026-12-30","paid":60000,"method":"cash"}}
~~~

Expected total 96,000 paise and balance 36,000. The server computes totals and cost. Require method whenever paid or advance is positive. Line quantities must be positive, grouped by lot before stock validation. Reject negative amounts, excessive discounts, invalid dates and unknown fields.

## Security and RLS design

Use a non-exposed schema for base tables. Enable RLS and revoke direct app DML. Restrict transaction routines to a dedicated non-owner, non-BYPASSRLS execution role. Use caller JWT context for user requests. Never accept an actor or role from JSON. Revoke default PUBLIC execution, grant only intended entry points, fix search_path and qualify object names. Keep administrative secrets out of mobile and device builds.

| Scope | USING on existing rows | WITH CHECK on proposed rows |
|---|---|---|
| Membership | Self or owner in same tenant | Owner only, protect last owner |
| Operational | Active O, S or A in tenant | O or S for allowed actions, O for posted adjustments |
| Finance and rates | O or A in tenant | O posts sales and rates, OA posts expenses and payments |
| Alerts and exports | Current recipient or requester and active entitlement | Same recipient, permitted report kind |
| Devices and training | Dedicated server routines | Bound device or pipeline only |
| Market | Active opted-in owner via sanitised projection | Publishing owner only, enquiry sender derived from membership |
| Moderation | Assigned moderator or own report status | Explicit moderator grant for decisions |
| Audit, commands and outbox | Internal routines only | Append through transaction routines |

Example policy template for a finance read. Implement private.has_role using current active membership keyed by auth.uid() with a tightly scoped lookup that avoids recursive membership policies. Apply both tenant and action checks inside every privileged write routine.

~~~sql
create policy bills_finance_read on private.bills
for select to trade_executor
using (private.has_role(business_id, array['owner','accountant']::text[]));
~~~

Staff drafts accept only party, material or lot, quantity and unit. Reject nested prices. Restrict finance joins, sort fields, caches, file paths and notifications. Reports recheck permissions at generation and download. Store private files under business/requester/export ID and stream through authenticated download. Keep public photos separate and strip metadata. Previously shared downloads cannot be recalled.

## Posting and validation rules

1. Check membership before retry lookup. Enforce unique commands by business, actor and key. Reject reuse with a different canonical payload digest. Lock affected batches, lots and bills in stable ID order, recheck versions, write journal entries, balances, audit, receipt and outbox in one database transaction. Roll back every change on failure.
2. Receive once into unsorted stock. A batch uses one unit. Pieces must be integral. Sorting requires input = saleable + held rejects + permanent loss. Transfer stock out of unsorted and into confirmed buckets. Single-bin scans alone never create separated stock. An unresolved batch stays open.
3. Use the latest effective party rate before the matching general rate. Freeze confirmed prices. Round each line to paise half up. Allocate purchase cost and direct expenses across saleable quantity. Carry rounding residual into the last sale. Close a fully rejected batch as loss. Lock cost after first sale and require a reviewed correction for late costs.
4. Sale total = sum of lines − discount + billed delivery. Gross profit = net sales − recognised cost. Deduct period expenses once for net profit. A zero revenue margin is undefined. Lock bills before allocation. Leave excess as separate credit. Keep payable and receivable balances separate.
5. Reverse by compensating entries with original references and reasons. Reject dependent purchase reversals and repeated reversals. Restore original cost on usable returns. Move damaged returns into rejects. Recompute remaining balance or refund due. Never rewrite an issued receipt.
6. Compare market offers by matching specification fields across tenants, unit, city, minimum and expiry. Rank eligible buying rates separately from asking prices. Lock the lot before changing published totals. Read only consented attributes through a dedicated projection. Enquiry creation verifies both tenants and records seller business from listing. Only those two owners may read it.

## Device and model interface

Proposed POST ingest payload under data.event. Device authentication uses a separate revocable credential over TLS. Derive business and device from the credential and verify the session binding. Device secrets remain outside event logs.

~~~json
{"event_key":"dev07-boot42-019","session":"44444444-4444-4444-8444-444444444444",
 "captured":"2026-01-10T10:30:00Z","fibre":"cotton","confidence":0.945,
 "model_version":"rf-01","calibration":"c1"}
~~~

Allow cotton, polyester, blend or unknown. Confidence is 0–1 or absent. Return accepted, duplicate or held. Changed payload on the same key is a conflict. Hold late events and unapproved models. Unknown session IDs require device resync. Reconcile manual overlaps before final sorting. Keep demos isolated.

Store labelled samples separately with garment_key, calibration, evidence and readings for 850, 940, 1050 nm and moisture. Confirm units, cadence, calibration and event key persistence with hardware team. Train and test by garment. Require per-class precision, recall, F1, confusion matrix, firmware parity, memory and latency results. Owner-approved deployment thresholds remain open pending real data.

## Synchronisation and recovery

Offline SQLite drafts use per-user encrypted storage and stable keys. On reconnect refresh identity, fetch changes, resolve conflicts and resubmit reviewed drafts. Require online final posting. Publish private invalidations only after commit. Fetch fresh records through authorised reads. On access change close subscriptions and purge stale cache. Mark cached market data with last refresh.

Use a per-business transactional counter for outbox sequence, locked until commit. Retain a replay window and request a full reload on gaps. Workers deduplicate by event ID. Daily backups and a staging restore drill are proposed. Verify available Supabase backup retention, separately back up storage objects and reconcile balances after restore.

## Keys and indexes

Enforce tenant-scoped unique membership per user, one profile per business, unique batch reference, bill reference and receipt number. Require global unique device serial, single open session per device, unique device event key and unique manual event key per session. Enforce one reversal per original. Index foreign keys and membership(user,active,business_id), lots(business_id,batch), bills(business_id,party,due), outbox(business_id,sequence) and quotes(city,unit,state,expires). Validate JSON shapes and restrict deletes on posted links. Link movements.operation and audit.operation to the originating command ID. Use typed target allowlists and validate polymorphic references on write.

## Staging test sequence

Seed two businesses, one owner, staff and accountant per tenant, a revoked member, moderator and scanner. Run every acceptance row above with valid, wrong-role and foreign-tenant inputs. Verify denial leaves no writes. Also run these release checks.

- Receive 100 kg for ₹2,500 with ₹500 paid. Add ₹200 processing. Sort 60 cotton, 30 blend and 10 loss. Sell 20 cotton at ₹48 and collect ₹600. Expect 70 kg stock, ₹2,000 payable, ₹360 receivable, ₹360 gross profit. Final collection changes cash only.
- Race two 7 kg sales against 10 kg. One succeeds, one conflicts, 3 kg remain. Interrupt posting between journal and receipt. Verify rollback and safe retry.
- Replay one device event three times. Count one. Revoke a member with a queued draft. Confirm sync, private files and new event subscriptions are denied.
- Change a quote and observe a second owner's refreshed listing. Expire it and check that historical data never replaces a live rate. Disable pilot and repeat the private sale.
- Restore into isolated staging. Compare movement sums against each lot, payment allocations against bills and Tamil receipt snapshots against originals.

**Build order** — Identity and policy tests → catalogue and drafts → device capture and lots → posting routines and ledger → reports and sync → isolated market pilot. Confirm owner-only posting, cost allocation and offline limits before production. See [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security).
