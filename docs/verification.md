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
