# TMS — Textile Management System

[Module plan](Plan.md) · [Backend design](Backend.md) · [Database dictionary](docs/Dictionary.md)

Hosted Textile uses migrations `20261224053949`, `20261224054823` and `20261224062451` and the `trade` function. Do not replay the initial migration. Use a new migration for changes.

## Local development build

The migration, Supabase Edge Function and transactional tests are in this package. No linked project or credentials are included. Use a fresh disposable Supabase staging project for hosted validation. The migration assumes postgres owns the initial schema and can create a non-login role. It creates textile, textile_api and public.textile_changes. Inspect conflicts and backups before applying. Do not run on an unrelated project.

## Reproduce

Use Node 24 and npm. Run `npm ci`, `npm test` and `npx deno check supabase/functions/trade/index.ts`. Tests create a fresh in-memory PGlite database with minimal auth.users, auth.uid and role stubs. They exercise the migration and shared function logic under SET LOCAL ROLE textile_api. No external database is needed. Run `python3 generate.py` only when regenerating SQL from schema.txt and market.sql.

With Supabase CLI and Docker, run `supabase start` from this folder, then `supabase functions serve trade`. For a new authorised staging project inspect migrations before `supabase db push`, then deploy trade. Verify the connection supports transaction-local role switching. Gateway JWT verification is disabled in config because the handler validates the bearer token through Supabase Auth /auth/v1/user. Only ingest accepts a paired device credential instead. Keep database credentials server-side.

## Calling the service

POST /functions/v1/trade/v1/{action} with Authorization Bearer user access token, apikey publishable key, Content-Type application/json and Idempotency-Key as a fresh lowercase UUID for writes. Keep the same UUID and identical JSON for retries. For create_business the key becomes the business ID.

~~~json
{"data":{"name":"Demo","phone":"0000000000","city":"Erode","address":"Demo","unit":"kg"}}
~~~

Subsequent calls use {"business_id":"...","data":{...}}. The response contains request_id and data. Use test.mjs as a working sequence of requests. Monetary amounts are integer paise. Use kg or piece. Decimal and bigint reads may be strings. Invite tokens are delivered by the owner. Join requires a confirmed matching email. Staff create quantity drafts. Owner posts priced lines. A negative sale ledger balance represents a credit due. Report data is JSON for later rendering.

Subscribe to public.textile_changes via Supabase Postgres Changes with business_id filter. After revision change call sync with cursor and refresh affected resources. Only minimal event information is exposed. Market reads require refresh across businesses. Use current tenant membership for private access. Public projections explicitly select market fields.

## Operations release

The hosted trade function uses a tenant-scoped transaction. The base tables are private. Clients subscribe to public.textile_changes filtered by business_id and public.tms_market_revision for cross-business refresh. The latter carries a counter only. Refetch listings, quotes and enquiries under the signed-in user's permissions. The sync cursor is scoped to one business. Use recover for a current list of parties, materials, lots and a cursor. Refresh paginated events until caught up. Keep local drafts when a 409 requires reconciliation.

- businesses lists memberships without a business_id. invite accepts email and role. The default returns a 24-hour token to the owner. Optional send_email requires TMS_MAIL_KEY and TMS_MAIL_FROM configured for Resend. Only request it for a recipient who should be invited. A 503 indicates missing configuration. Retry a delivery error with the same key. The approved test recipient confirmed delivery.
- edit_party requires id, expected_version, name and phone. reactivate takes user. draft uses kind receive or sell. pending_drafts lists work for approval. search accepts query, from, to and fibre.
- Sales and purchases use integer paise. refund accepts bill, amount, reason and method. reverse_payment takes payment and reason. reverse_sale requires bill and reason, restores all stock and creates a credit. Use return_goods for partial returns. Refund separately if the ledger goes negative. A previously returned sale cannot also be reversed in full.
- close_month accepts a past YYYY-MM and snapshots totals. Closed periods reject backdated expenses. closing_history lists snapshots. Cash change includes incoming and outgoing payments less expenses. Gross profit includes complete batch loss. Confirm local accounting rules before relying on this for formal statements.
- report accepts kind, from and to. Kinds include stock, profit, sales, purchases, collection, scans, expenses, payments, dues and waste. Stock is current. receipt uses id. Set format to pdf or xlsx for a binary download. locale ta selects Tamil headings, standard fields and built-in material names. Business names and free-text entries remain as supplied. The bundled Noto Sans Tamil subsets use the included font licence.
- alerts computes active reminders on request. Use acknowledge with target and topic. set_low_limit takes lot and limit. For opt-in reminders call register_push with consent set to true. Subscribe in ntfy to the returned token on ntfy.sh. Treat the topic as private. Public topics cannot authenticate senders. Only generic reminders are sent. Call unregister_push with the registration id to disable.
- register_model requires metrics with overlap 0 and f1 between 0 and 1. release_model needs id, reviewed true and parity true in stored metrics. Verify training evidence before release. pair requires a unique serial and random 32+ character secret. Store the secret on the device securely. Open a session with device and batch. Device POST ingest uses X-Device-Secret instead of a user token plus Idempotency-Key, business_id and data.event. The session operator must still have permission. disable_device invalidates credentials.
- Moderators require a separate textile.moderators entry. cases and moderate use the reporting tenant ID and do not grant finance privileges. outgoing lists a buyer's enquiries using seller business ID.
- Write throttling applies to committed commands per actor and business. Add gateway limits for unauthenticated traffic before broader public rollout.

## Test scope

Run npm test for migrations, finance, permission denials, stock, market, simulated device and local backup restoration. Run npx deno run --allow-write=/tmp export-test.mjs to exercise Tamil PDF and Excel generation. See docs/verification.md for hosted checks. The requirements are a design target. These checks do not certify every combination of the 28 modules.

## External checks before production use

1. For owner-requested invitation delivery, set TMS_MAIL_KEY and TMS_MAIL_FROM through Supabase Edge Function secrets using a Resend API key and verified sender. Do not put them in Git, the Flutter app or chat. The API will return 503 before creating an email invitation if configuration is missing. Manual join codes work independently.
2. Pair the physical scanner with a unique secret, open the batch session and send the event fields below. Use a new UUID idempotency key for each scan and reuse the same key and event_key on a retry. Use X-Device-Secret and application/json over HTTPS. Never put the secret in the payload or logs.
3. A model without an approved version and matching calibration stays in review. Confirm firmware measurements, prediction parity and response latency using labelled fabrics.
4. Compare the restored test schema against docs/hosted-columns.json. Run scripts/local-restore.sh as a non-root user with PostgreSQL 17 server and client binaries on PATH for a free synthetic backup and recovery drill. Never run a recovery drill over the live TMS project.

~~~json
{
  "business_id":"<tenant UUID>",
  "data":{"event":{
    "session":"<active session UUID>",
    "event_key":"scanner01-boot03-00001",
    "captured":"2026-12-24T08:00:00Z",
    "fibre":"cotton",
    "confidence":0.88,
    "model_version":"rf-01",
    "calibration":"c1"
  }}
}
~~~

## Version 6

See [the module audit](docs/phase2-audit.md) and [verification notes](docs/verification.md). Use the tracked migration files unchanged. A purchase reversal requires clearing prior payments and dependencies. Historical rates are suggestions only. See docs/verification.md for the current free-tier recovery scope and remaining device check.
