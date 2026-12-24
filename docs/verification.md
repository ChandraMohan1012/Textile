# TMS hosted verification

Target project Textile. Operations migration 20261224054823. Edge Function trade version 4.

| Scenario | Observed |
|---|---|
| Three isolated QA users signed in via password grant | HTTP 200 for each |
| Owner invited staff and accountant using one-time join codes | Both accepted |
| Staff profit request and access to unrelated stock | HTTP 403 |
| Duplicate purchase with identical operation key | Same bill ID |
| Two simultaneous sales of 7 kg against 10 kg | One 200, one 409, 3 kg remain |
| Accountant profit on 7 kg at ₹80 with ₹50 cost | ₹210 gross |
| Collection, payment reversal and sale reversal | Gross returns to zero |
| Realtime subscription with member token | Joined and received a postgres_changes event |
| Collection report in PDF and Excel | HTTP 200, PDF page readable and XLSX data parsed |
| 36 private tables | RLS enabled and no direct authenticated table grants |
| Security advisor | Leaked password protection disabled in hosted Auth |

The transport test exposed JSON double encoding on the first build. The deployed driver now preserves JSON objects. Repeating the same receive call verifies that retry lookup succeeds. QA used synthetic data only.

Local tests additionally checked simulated credentialed scans, device disable, manual corrections, reactivation, refund limits, monthly closing, complete rejection, reminders, moderation, report queries and a PGlite backup reload. Hosted backup restoration, physical sensor calibration, ML accuracy, external email delivery, mobile push delivery and full offline client behaviour were not tested.

After verification, all three temporary identities and both QA businesses were removed and a count query confirmed zero remaining QA records in those two sets.

## Version 5 · Phase 2 follow-up

- Generated ten report types in Tamil for PDF and XLSX. Tested receipt output with a Tamil customer and verified numeric cell values. Downloaded and opened both report formats through the deployed function.
- Sent simulated device packets to the live gateway. Invalid secret returned 401, a valid packet returned 200 and an unapproved model stayed held. A repeated event returned the same scan ID. Disabling the device caused 401. Removed the temporary user and tenant and verified zero remaining matches.
- Restored local test data and matched columns and PostgreSQL types against 36 hosted tables and one view. This did not restore a managed backup.
- Tested simulated invitation success, absent configuration, retries and provider failures. Hosted invitation preflight returned 503 without provider configuration. No mail was sent.
- The latest security advisor check still flagged leaked password protection. Supabase requires Pro or higher for this option. No plan change was made.

[Password protection](https://supabase.com/docs/guides/auth/password-security) · [Backup options](https://supabase.com/docs/guides/platform/backups)

## Version 6

Migration 20261224062451 and deployed trade v6. The test suite exercised all 94 switch actions plus membership discovery. Rejected unrelated identities were also checked. This measures route coverage, not every branch. All local scenarios, mail simulations, exports, schema comparison and Deno type checks passed.

Repeated hosted authentication, concurrent stock sale, retry, role separation, payment reversal, sale reversal and Realtime event checks. Verified advance allocation, dependent purchase cancellation denial, subsequent allowed cancellation, billing search, inventory and analytics. Verified RLS and denied direct client table grants on 36 tables.

scripts/restore-drill.sql ran on hosted PostgreSQL using a synthetic business. 81 rows across 14 populated tables round-tripped in 32 temporary tables. Excluded device credentials, invitations, command responses and privileged moderators. This is not a managed snapshot restore. Removed QA fixtures and verified zero matching identities and tenants. Real invitation delivery still requires a configured sender and authorised recipient.
