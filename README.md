# TMS — Textile Management System

[Module plan](Plan.md) · [Backend design](Backend.md) · [Database dictionary](docs/Dictionary.md)

Hosted Textile uses migration `20261224053949` and the `trade` function. Do not replay the initial migration. Use a new migration for changes.

## Local development build

The migration, Supabase Edge Function and transactional tests are in this package. No linked project or credentials are included. Use a fresh disposable Supabase staging project for hosted validation. The migration assumes postgres owns the initial schema and can create a non-login role. It creates textile, textile_api and public.textile_changes. Inspect conflicts and backups before applying. Do not run on an unrelated project.

## Reproduce

Use Node 24 and npm. Run `npm ci`, `npm test` and `npx deno check supabase/functions/trade/index.ts`. Tests create a fresh in-memory PGlite database with minimal auth.users, auth.uid and role stubs. They exercise the migration and shared function logic under SET LOCAL ROLE textile_api. No external database is needed. Run `python3 generate.py` only when regenerating SQL from schema.txt and market.sql.

With Supabase CLI and Docker, run `supabase start` from this folder, then `supabase functions serve trade`. For a new authorised staging project inspect migrations before `supabase db push`, then deploy trade. Verify the connection supports transaction-local role switching. Gateway JWT verification is disabled in config because the handler validates the bearer token through Supabase Auth /auth/v1/user before opening any database transaction. Keep database credentials server-side.

## Calling the service

POST /functions/v1/trade/v1/{action} with Authorization Bearer user access token, apikey publishable key, Content-Type application/json and Idempotency-Key as a fresh lowercase UUID for writes. Keep the same UUID and identical JSON for retries. For create_business the key becomes the business ID.

~~~json
{"data":{"name":"Demo","phone":"0000000000","city":"Erode","address":"Demo","unit":"kg"}}
~~~

Subsequent calls use {"business_id":"...","data":{...}}. The response contains request_id and data. Use test.mjs as a working sequence of requests. Monetary amounts are integer paise. Use kg or piece. Decimal and bigint reads may be strings. Invite tokens are delivered by the owner. Join requires a confirmed matching email. Staff create quantity drafts. Owner posts priced lines. A negative sale ledger balance represents a credit due. Report data is JSON for later rendering.

Subscribe to public.textile_changes via Supabase Postgres Changes with business_id filter. After revision change call sync with cursor and refresh affected resources. Only minimal event information is exposed. Market reads require refresh across businesses. Use current tenant membership for private access. Public projections explicitly select market fields.

## Verification boundary

Local migration and scenario tests passed. The Edge Function passed Deno type checking. Hosted Auth, PostgREST, postgres.js transport, Realtime delivery, concurrent connections, backup restore and device firmware still require staging tests. Single-connection PGlite does not prove concurrency behaviour. The API enforces role actions. Database RLS isolates tenants under the server execution role. No direct client access to textile tables is intended.

This is a development build. Missing or partial items include full report filters and file rendering, automated alerts and email delivery, account reactivation, sale and payment reversals, cash refund settlement, fully rejected batch accounting, monthly closing, cross-business event delivery, bulk sync recovery, advanced search, contact edits, model approval and training pipeline. Scanner ingest currently requires an authenticated operator and paired secret. A device-only gateway is pending the hardware contract. Model candidates require separate review. No automatic production approval. Moderator actions currently require membership in the reporting tenant in addition to moderator status. Review least privilege, retention of command responses, stale updates, money rounding and rate limits before production.

The reference documents are planning targets. Use core.mjs and test.mjs as the current implementation contract. The generated schema adds moderators and revision metadata, uses user_id and model_version, and stores retry responses.
