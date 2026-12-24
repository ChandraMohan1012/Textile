# Textile waste business app

**Phase 1 · Modules and requirements · Draft 1**

A dealer should be able to receive a batch, classify it, see what buyers currently offer, sell part of it and explain every remaining kilogram and rupee. The same workflow must work without a scanner or a published buyer rate.

This document defines planned behaviour and future acceptance tests. It does not claim implementation or test results.

## 1. Release boundary

**Core release** covers private business operations, Tamil and English, PDF sharing, offline drafts, ML training and scanner integration. **Market pilot** adds business discovery, buyer quotes, listings and enquiries. Both are planned here. The pilot can launch separately if there are too few participating buyers.

**Later** comes the community feed, follows, reviews, chat, negotiation threads, binding orders, payment gateway, logistics, voice entry and automated buyer recommendations. No stock bag QR codes or dedicated WhatsApp integration. Users can choose WhatsApp from the phone's share menu.

**Responsibility** — Our team owns Flutter, Supabase, the ML pipeline, ESP32-compatible model export and integration tests. The hardware team owns electronics, calibration access and firmware integration with our exported model. Agree on sample readings and event format before building the database. Physical sorting remains manual.

## 2. Who gets access

A business may be a scrap dealer, recycler, garment factory or other trader. Buying and selling are capabilities that can coexist. A supplier in a private ledger requires no login. Joining the market requires a registered business. Never link a private contact to a public profile by phone number alone.

| Area | Owner | Staff | Accountant |
|---|---|---|---|
| Business setup, invitations and device pairing | Manage | — | — |
| Contacts and material details | Manage | Add and update operational details | Read |
| Scanning, sorting, stock and waste | Manage | Operate | Read |
| Purchase and sale | Price, confirm, reverse | Prepare quantities and parties | Read |
| Private rates and costs | Manage | — | Read |
| Payments, expenses and financial reports | Manage | — | Manage |
| Receipts with amounts | Issue and share | — | Issue and share |
| Market pilot | Manage | — | — |
| Personal language, alerts and app lock | Own | Own | Own |

**Proposed safeguard** — Staff submit quantity-only drafts. The owner confirms the price and posts the transaction. Staff can confirm sorting against an already received batch. This protects margins but makes owner availability important. Review this trade-off before implementing permissions.

Platform admins moderate public profiles, listings and reports through a separate permission. They have no routine access to private ledgers. Each role restriction applies to searches, exports, notifications, cached data and server requests.

## 3. Core module register

Each numbered module includes a minimum acceptance check. Unless stated otherwise, use the permissions above.

### M01 · Identity and business setup

Register, sign in, recover access, create a business or accept an expiring invitation. Capture owner, business name, phone, address, city, optional logo, language and default unit. Owners can revoke access. Show the active business on every entry screen.

**Check** — Reusing an invitation fails. A revoked member cannot sync or retrieve business records. Switching businesses clears prior results.

### M02 · Dashboard and daily closing

Show owners purchases, sales, expenses, profit, dues, stock, scanned pieces, device status and quick actions. Staff see tasks, stock and scan counts. Accountants see collections, payments, cash movement and expenses. Chart sales, profit, fabric mix and purchases against sales.

**Check** — A credit sale raises revenue and receivables. Cash changes only when collected. Each card opens the filtered source records.

### M03 · Supplier and buyer directory

Store name, phone, optional company and address, buying preferences and transaction history. One party can supply and buy. Search recent parties, warn on duplicates and archive inactive contacts. Show authorised users separate purchase, sale and payment histories.

**Check** — An archived supplier remains on historical receipts. A party's payable and receivable remain separate.

### M04 · Material catalogue and units

Keep fibre composition separate from material category, colour and grade. Seed cotton, polyester, cotton–polyester blend, other and unknown. Allow owner-defined categories, colours and grades. Staff assign these manually. Track pieces as whole numbers and kg to three decimals.

**Check** — White Grade A hosiery can be recorded as cotton. A 30-piece scan never generates a kg value.

### M05 · Private rates and collection estimates

Store effective purchase and selling rates by material, grade, colour, unit and optional party. Prefer an exact party rate over a general match. Show source, date and unit. Offer last agreed price as a historical suggestion. Require owner confirmation of overrides and preserve the transaction rate.

**Check** — 50 cotton pieces at ₹5 and 30 blend pieces at ₹2 show ₹310 estimated value. Missing prices show an incomplete estimate. Rate edits leave old receipts unchanged.

### M06 · Purchases and receiving

Capture supplier, date, lines, quantity, unit, price, advance, due date and notes. Generate a batch reference. On confirmation record unsorted stock and the supplier liability once. Record advances as linked payments. Allow draft edits and reasoned reversals of posted records.

**Check** — 100 kg at ₹25 with ₹500 paid leaves ₹2,000 due. Repeated confirmation creates one receipt of stock. Block reversal while dependent sales remain.

### M07 · Batch sorting and reconciliation

Track received, sorting, sorted, partially sold and closed batches. Bind scan sessions to one batch. Split input into labelled outputs and rejected quantities. Require actual group weights for kg batches. Keep a single-bin batch mixed until a person confirms separation. Transfer quantities out of unsorted stock when confirming outputs.

**Check** — 100 kg in, 80 kg saleable and 15 kg rejected leaves 5 kg unresolved. Require correction or recorded loss. Never count both input and sorted output as available.

### M08 · Live results and manual entry

Start, pause, resume and end sessions. Show a large colour-coded text result, confidence when available, device status, last scan time, counts and authorised estimates. Permit manual entry, correction and removal of accidental scans with reasons. Retain original predictions. Isolate demo data.

**Check** — Correcting cotton to blend changes both subtotals and keeps the total unchanged. A disconnected scanner allows manual entry. Scans alone never post stock.

### M09 · Device connectivity

Pair a device to one business and active session. Agree on unique scan ID, device, session, timestamp, prediction, confidence scale and model version. Show last heartbeat. Handle reconnects, retries and delayed events. Hold unmatched or late events for review.

**Check** — Deliver the same event three times and count one piece. A delayed event after batch closure cannot enter the next batch.

### M10 · ML training and deployment

Collect labelled physical samples with the hardware team. Start with 50–100 as a feasibility study. Capture sample ID, composition evidence, 850/940/1050 nm readings, moisture, calibration version and repeated measurements. Include varied colours, blends and fabric thicknesses. Keep all readings from one source garment in one split.

Train a Random Forest baseline. Tune on training folds only. Report held-out accuracy, per-class precision, recall, F1, sample counts and confusion matrix. Evaluate uncertain readings and provide manual review. Export embedded C with matching preprocessing, version it and retain a rollback copy. Review corrections before reuse. Synthetic data is for workflow testing only.

**Check** — No garment crosses splits. Replay the same test vectors in Python and on the device and investigate every class mismatch. Record memory and latency. Agree minimum class performance and review thresholds using real pilot evidence before enabling automatic acceptance.

### M11 · Inventory and traceability

Show quantities by batch, fabric, grade, colour and unit. Record receipts, sorting transfers, sales, returns, damage and reasoned adjustments. Track ageing, low-stock thresholds and estimated value. Trace sold lines to supplier batches. Owner approves corrections to posted balances.

**Check** — Two concurrent sales of 7 kg against 10 kg cannot both post. The remaining 3 kg can be traced to the original batch.

### M12 · Rejections and wastage

Capture rejected quantity, unit, cause, date, batch and disposal or recovery outcome. Separate rejected material held for recovery from irrecoverable loss. Report supplier rejection rates and trends by unit.

**Check** — 5 kg rejected from 100 kg shows 5%. Disposal never deducts the same stock twice. A fully rejected batch can close with a recorded loss.

### M13 · Sales and returns

Select buyer, date, available batch lines, quantities, rates, discount, delivery charge, due date and payment. Confirm the final price before deducting stock. Handle partial sales, cancellations and linked returns. Record whether returned goods are resalable.

**Check** — Selling 20 of 50 pieces leaves 30. Returning five usable pieces restores 35 and adjusts the buyer balance or records a refund due.

### M14 · Payments and ledgers

Track supplier payables and buyer receivables with cash, UPI, bank or cheque reference, amount, date and allocations. Support advances, partial settlement, due dates, outstanding and overdue filters. Preserve unallocated credits separately.

**Check** — A ₹1,000 collection allocated ₹600 and ₹400 settles two matching bills once. Editing a posted payment requires a reversal history.

### M15 · Expenses

Record date, category, amount, payment method, optional batch and notes. Include labour, transport, rent, loading, fuel and custom categories. Recurring templates suggest entries for confirmation.

**Check** — A batch transport charge appears once in total spending. It cannot also be deducted as overhead if included in material cost.

### M16 · Profit and business analysis

Show realised gross profit, operating expenses, net profit, margin and cash movement separately. Compare batches, materials and suppliers. Show break-even rates, rejection rates and quantities behind comparisons. Hide unreliable comparisons when costs are incomplete.

**Proposed costing rule** — Allocate purchase cost and direct processing costs across saleable output in the batch's original unit. Assume zero recovery for discarded waste. Recognise the allocated cost only as units sell. Show estimated inventory value separately. Confirm this method with the accountant before implementation.

**Check** — ₹2,000 total cost spread across 80 saleable kg gives ₹25/kg. Selling 20 kg at ₹40 gives ₹300 gross profit and ₹1,500 remaining cost. ₹100 period overhead leaves ₹200 net profit.

### M17 · Reports and sharing

Provide daily, weekly, monthly, annual and custom periods. Report fabric totals, scan corrections, purchases, sales, stock, batch outcomes, dues, expenses, waste and profit. Support preview, PDF and Excel download and native sharing. State business, date range, unit, filters and generation time.

**Check** — Daily cotton totals reconcile to accepted entries. Monthly kg and piece totals stay separate. A shared Tamil PDF opens with readable text. Staff cannot export hidden amounts.

### M18 · Receipts

Generate numbered supplier receipts per batch plus purchase, sale and payment receipts. Include business identity, party, date, reference, material lines, units, agreed rates, totals, paid and balance at issue. Allow preview, PDF download and phone sharing. Mark reversed documents clearly. These are business receipts. Tax invoice compliance requires separate review.

**Check** — Reprinting preserves the original reference and amounts. Cancelling the share menu changes no records. Sharing works without a dedicated WhatsApp service.

### M19 · Search and filters

Search supplier, buyer, batch, phone, receipt and transaction references. Combine name, date range, fabric, grade, amount, status and payment filters where authorised. Allow clearing all filters.

**Check** — Selecting a supplier, cotton and a date range returns only matching batches and related sales. Staff search reveals no profit or payment details.

### M20 · Alerts and reminders

Offer opt-in due, overdue, low stock, ageing, device disconnect, unfinished batch, market price and daily closing notifications. Provide preferences and open the relevant record on tap.

**Check** — Paying a bill cancels its outstanding reminder. A staff device receives no financial alert.

### M21 · Language and preferences

Use simple Tamil and English for navigation, errors, scanner results, receipts and reports. Support light and dark themes, text scaling, clear labels alongside colours, INR formatting, business timezone and optional device PIN or biometrics.

**Check** — Switching language during a draft preserves quantities. Sample labels include Stock / இருப்பு, Purchase / கொள்முதல் and Sale / விற்பனை. A long Tamil name fits on a receipt.

### M22 · Offline work, privacy and recovery

Allow local scan capture when available, manual drafts and cached operational views with last sync time. Queue retries with stable identifiers. Show pending, synced and conflict states. Require online confirmation for final stock, financial and public changes. Recheck access and stock on reconnect. Protect local records, keep an audit trail and test backup restoration.

**Check** — An offline sale draft survives restart. If stock was sold elsewhere, reconnect shows a conflict and preserves the draft. Replaying a successful sync creates no duplicate.

## 4. Market pilot modules

Market participation is optional. Publication requires an explicit owner action. No internal costs, precise addresses, contact books, balances or unpublished quantities appear in market results.

### M23 · Business discovery

Owners opt into buying, selling or both. Publish business name, type, city, permitted contact channel and verification status. Allow browsing by city, material and business type.

**Check** — A recycler can both buy and sell with one account. Turning off discovery withdraws public offers while preserving private history.

### M24 · Live buyer prices

Buyers publish material, grade, colour, unit, location, minimum quantity, rate, delivery or pickup terms, update time and expiry. Allow revision, withdrawal and automatic expiry. Refresh connected views when quotes change. Label cached prices with last sync time. Keep seller asking prices, buyer quotes and historical transactions distinct.

**Check** — A buyer updates ₹45 to ₹48 per kg. Another connected business sees the change without refreshing. The previous price remains in history. Expired quotes disappear from active results.

### M25 · Buyer comparison

Compare eligible offers for the same specification, unit, location and quantity. Highlight highest eligible quoted rate, expose freight terms and show estimated proceeds. Display an empty state and private historical fallback if offers are unavailable. Never commit a sale automatically.

**Check** — For 80 kg, exclude a ₹55/kg quote requiring 100 kg and a ₹60/piece offer. An eligible ₹48/kg quote estimates ₹3,840 before charges.

### M26 · Material listings

Publish selected stock with optional photos, material details, grade, quantity, asking rate, unit and city. Support draft, active, paused, sold and withdrawn states. Limit published totals to available stock. Label machine classifications as predictions.

**Check** — Publishing 30 kg leaves stock unchanged. When available stock falls below the advertised quantity, reduce or pause the listing. Zero stock removes it from active search.

### M27 · Purchase enquiries

Allow a registered buyer to submit quantity, unit, desired date and a short note. Track sent, viewed, closed and declined. Let owners use the enquiry to prepare a sale with explicit confirmation of buyer identity and terms.

**Check** — Sending or closing an enquiry creates no reservation, payment or stock movement. A withdrawn listing cannot receive new enquiries.

### M28 · Platform moderation

Review reported public profiles, quotes and listings. Record reason, reviewer, time and outcome. Support hiding content, suspending publication and reinstatement. Define verification evidence before displaying verified status.

**Check** — A suspended business loses publication access. The moderator still cannot read its private financial records.

## 5. End-to-end acceptance scenarios

### A · Supplier to settlement

1. An owner receives 100 kg for ₹2,500 and pays ₹500. The supplier receipt shows ₹2,000 due.
2. Staff record 60 kg cotton, 30 kg blend and 10 kg discarded. Confirm sorted outputs. Sellable stock is 90 kg. Scanned piece counts remain separate.
3. Include ₹200 direct sorting cost. The proposed cost becomes ₹30 per saleable kg.
4. Sell 20 kg cotton at ₹48/kg. Collect ₹600 of ₹960. The buyer owes ₹360. Remaining stock is 40 kg cotton and 30 kg blend.
5. Verify ₹360 gross profit independently of the coincidentally equal buyer balance. Collect the remaining ₹360. Gross profit stays unchanged. Download and share the monthly report.

### B · No hardware and no market participants

Create a piece-based batch, enter quantities manually, select a saved rate, issue a supplier receipt and sell part of the batch. Show no current quotes. Confirm that a staff login cannot retrieve the owner's receipt through search or a saved link.

### C · Scanner interruption

Start a session, receive two unique events, retry one, disconnect and enter one distinct piece manually. Reconnect and review any overlapping readings before posting. The final count must be three. Verify the Tamil report and original correction history.

## 6. Original requirement coverage

| Original item | Planned modules |
|---|---|
| 1. Large live classification result | M08–M10 |
| 2. Daily and monthly fabric reports, download and share | M17, M21 |
| 3. Scrap rates and estimated earnings | M05, M16, M24–M25 |
| 4. Supplier name, phone and batch | M03, M06–M07 |
| 5. Running stock and sales deductions | M11, M13 |
| 6. Dated buyer sales, pieces, amount and profit | M13, M16 |
| 7. Tamil and English | M21 |
| 8. Supplier and buyer balances | M14, M20 |
| 9. Downloadable and shareable supplier receipt | M18 |
| 10. Search by date, name and fabric | M19 |

## 7. Decisions before backend development

| Decision | Proposed starting point | Validate with |
|---|---|---|
| Market launch | Keep pilot separate from core operations | Project owner and participating buyers |
| Staff autonomy | Quantity drafts, owner price confirmation | Shop owner and operator |
| Costing and mixed units | One settlement unit per batch, allocate by saleable quantity | Accountant |
| Physical reconciliation | Manually confirm group weights and separation | Sorting operator |
| Device contract | Stable event IDs, confidence scale, version and retry behaviour | Hardware team |
| ML release criteria | Agree per-class targets after collecting pilot samples | ML and hardware teams |
| Offline limits | Drafts offline, final posting online | Operators in low-connectivity locations |

**Next phase** — Use these decisions to design the complete backend and database, access policies, stock and ledger controls, event handling and test fixtures. Then proceed to Flutter UI, connectivity, ML and device integration, testing and APK delivery. Collect real sensor samples early enough to avoid delaying model evaluation.
