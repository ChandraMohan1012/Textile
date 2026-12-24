# Database dictionary

Each row has id UUID primary key, created_at timestamptz and version bigint for optimistic edits. Every table except businesses has business_id UUID referencing businesses.id. Each parent has unique (business_id,id). Use both fields in child foreign keys. The explicit cross-business buyer_business references businesses.id. References to auth.users use the user's UUID. Optional fields end in ?. All other fields are required. Local names map to database columns directly.

Diagrams show parent to many children. Shared tenant and user links are omitted. Dashed lines cross sections. See the register below each graph for fields.

## Access

![Access relationships](Access.svg)

Table | Purpose | Fields and types
---|---|---
businesses | Tenant root | name (text), phone (text), address (text), city (text), logo_path (text)?, timezone (text), default_unit (kg or piece), pilot (boolean)
members | Current access | user (auth.users), role (text), active (boolean), locale (text), preferences (jsonb)
invites | Single use access | email (text), role (text), token_digest (text), expires (timestamptz), accepted_at (timestamptz)?
parties | Private trading contacts | name (text), phone (text), company (text)?, address (text)?, buys (boolean), supplies (boolean), archived (boolean), preferences (jsonb)
materials | Versioned grade specification | fibre (text), category (text), colour (text), grade (text), archived (boolean)
rates | Private price history | material (FK materials), party (FK parties)?, side (text), unit (kg or piece), price (bigint paise), effective (timestamptz)

## Receiving

![Receiving relationships](Receiving.svg)

Table | Purpose | Fields and types
---|---|---
drafts | Quantity only work queue | author (auth.users), party (FK parties), kind (text), lines (jsonb), state (text)
batches | One purchase lot | reference (text), supplier (FK parties), unit (kg or piece), received (numeric(15,3)), received_at (timestamptz), state (text)
devices | Paired scanner | serial (text), credential_ref (text), heartbeat (timestamptz)?, enabled (boolean)
sessions | Manual or sensor run | batch (FK batches), device (FK devices)?, operator (auth.users), state (text), started (timestamptz), ended (timestamptz)?
models | Approved model release | version (text), calibration (text), metrics (jsonb), artifact_path (text), status (text)
samples | Reviewed training evidence | garment_key (text), label (text), evidence (text), readings (jsonb), split (text), calibration (text)
scans | Immutable input | session (FK sessions), device (FK devices)?, event_key (text), fibre (text), confidence (numeric(5,4))?, model (FK models)?, captured (timestamptz), source (text), state (text)
corrections | Manual decision history | scan (FK scans), replacement (text)?, reason (text), reviewer (auth.users)
lots | Physical stock bucket | batch (FK batches), material (FK materials)?, bucket (text), available (numeric(15,3)), low_limit (numeric(15,3))?
movements | Signed quantity journal | lot (FK lots), delta (numeric(15,3)), kind (text), operation (uuid), actor (auth.users), reason (text)?, reversed (FK movements)?
waste | Reject or loss evidence | movement (FK movements), cause (text), disposition (text)

## Finance

![Finance relationships](Finance.svg)

Table | Purpose | Fields and types
---|---|---
bills | Posted liability or claim | reference (text), party (FK parties), batch (FK batches)?, side (text), issued (date), due (date)?, discount (bigint paise), delivery (bigint paise), total (bigint paise), reversal (FK bills)?
lines | Historical transaction prices | bill (FK bills), material (FK materials)?, lot (FK lots)?, unit (kg or piece), quantity (numeric(15,3)), rate (bigint paise), cost (bigint paise), amount (bigint paise), returned_line (FK lines)?
payments | Cash and bank entries | party (FK parties), direction (text), amount (bigint paise), method (text), external_ref (text)?, paid (timestamptz), reversal (FK payments)?
allocations | Payment applied to bill | payment (FK payments), bill (FK bills), amount (bigint paise)
expenses | Direct or period expense | batch (FK batches)?, category (text), amount (bigint paise), method (text), spent (date), template (FK templates)?
templates | Recurring suggestions | category (text), amount (bigint paise), next_due (date), frequency (text)
receipts | Frozen issue snapshot | number (text), bill (FK bills)?, payment (FK payments)?, snapshot (jsonb), issued (timestamptz)
exports | Private generated files | requester (auth.users), format (text), filters (jsonb), path (text)?, state (text), expires (timestamptz)

## Operations

![Operations relationships](Operations.svg)

Table | Purpose | Fields and types
---|---|---
alerts | User reminders | recipient (auth.users), topic (text), target (uuid), due (timestamptz), state (text)
commands | Retry protection | actor (auth.users), key (uuid), payload_digest (text), result_ref (uuid)
audit | Append only change history | actor (auth.users)?, action (text), target (uuid), reason (text)?, operation (uuid)
outbox | Committed change notifications | sequence (bigint), topic (text), target (uuid), delivered (timestamptz)?

## Market

![Market relationships](Market.svg)

Table | Purpose | Fields and types
---|---|---
profiles | Consented business details | display_name (text), city (text), business_type (text), buys (boolean), sells (boolean), contact (text), verification (text), visible (boolean)
quotes | Buyer rate versions | material (FK materials), unit (kg or piece), price (bigint paise), minimum (numeric(15,3)), city (text), terms (text), expires (timestamptz), state (text), previous (FK quotes)?
listings | Seller advertisements | lot (FK lots), quantity (numeric(15,3)), asking (bigint paise), city (text), photos (jsonb), state (text)
enquiries | Inbound interest held by seller | listing (FK listings), buyer_business (uuid), quantity (numeric(15,3)), desired (date), note (text)?, state (text)
cases | Moderation queue | reporter (auth.users), target (uuid), kind (text), reason (text), reviewer (auth.users)?, decision (text)?, resolved (timestamptz)?

