# Phase 1 decisions

Decisions taken while building the technical foundation, extending the register
in SO-ARCH-001 §26. Each one names what would make us revisit it.

## ADR-017 Search starts on PostgreSQL, behind a port

**Decision.** Asset discovery uses PostgreSQL full-text search (`tsvector`), `pg_trgm`
and PostGIS behind `AssetSearchPort`. OpenSearch (ADR-003) is deferred.

**Why.** One system of record removes index drift, the "withdrawn listing still
searchable" class of bug (ARCH §21.3 scenario 5) and ₹8–20k/month of infrastructure
before there is traffic. The port keeps the swap cheap.

**Revisit when** p95 search latency exceeds 300 ms at production volume, or we need
relevance features Postgres cannot give (synonyms across Indic scripts, learning to rank).

## ADR-018 SQS only, with a local adapter

**Decision.** `QueuePort` has two adapters: Amazon SQS and an in-process local queue with
the same retry and dead-letter behaviour. No BullMQ, so no Redis-backed job state.
Events are written to `platform.outbox_events` in the business transaction and relayed.

**Revisit when** we need delayed jobs beyond SQS's 15-minute limit at scale (use
EventBridge Scheduler before adding another queue).

## ADR-019 The borrower boundary is enforced by the database, not only the code

**Decision.** Borrower tables live in their own schema. The API's login role gets
`so_app` (no borrower access) and `so_borrower` **without inherit**; borrower queries run
only inside `tx.asBorrower(userId, …)`, which switches role and sets the row-level-security
subject. Administrative reads use `so_borrower_admin` and require a stated purpose.
Sensitive fields are AES-256-GCM encrypted in the application with rotating key ids.

**Why.** CTO rule 2 makes this a hard boundary. A bug in a marketplace query now fails
with `permission denied` instead of leaking a borrower. The integration tests prove it
with a non-superuser login.

## ADR-020 Vitest for every package, including the API

**Decision.** NestJS 12 ships as ES modules only. Jest's ESM support is still
experimental, so the API uses Vitest with SWC (for decorator metadata), like every other
package. Supertest is unchanged. This replaces "Jest" in ARCH §21.2.

## ADR-021 OTP-first authentication with rotating refresh tokens

**Decision.** Mobile OTP is the primary sign-in (PRD §4.2). Codes are HMAC-hashed and
bound to their challenge, limited per number and per IP, and locked after five attempts.
Access tokens are 15-minute HS256 JWTs. Refresh tokens are opaque, stored hashed and
rotated on every use; replaying a rotated token revokes the whole session family.
Sign-up and login never reveal whether a number is registered.

**Next.** RS256 with keys in KMS once a second service verifies tokens; TOTP/WebAuthn MFA
for admin and institutional roles (`MFA_REQUIRED_ROLES`); a production SMS provider with
DLT-registered templates.

## ADR-022 Plain SQL migrations with a small runner

**Decision.** Migrations are numbered `.sql` files applied by `@sarfaesi/database` in one
transaction each, under an advisory lock, with checksums that refuse edited history.

**Why.** The schema leans on PostGIS, pgvector, generated columns, triggers, RLS and
roles. An ORM migration DSL would hide most of that or need raw SQL anyway.

## ADR-023 Asset identity is modelled explicitly

**Decision.** `assets.assets` is the permanent record. `asset_aliases` keeps every way a
source names an asset; `asset_match_candidates` holds scored duplicate suspects for human
review; `asset_merges` is append-only merge history with a snapshot of the merged record.
Auctions are `auction_events` with immutable `auction_event_versions`; the current state
is a view. Every important value can cite `provenance.field_evidence`.

**Why.** CTO rule 1: never treat a notice as an isolated listing, never overwrite history.

## ADR-024 DPDP-aware defaults

- Consent is stored per purpose with the notice version and channel; `account` is required,
  everything else is opt-in and withdrawable.
- Text is passed through `redactPii` before any AI provider call; placeholders are restored
  locally.
- Domain events carry ids, not personal data.
- Production borrower data never enters development or test (seed data is synthetic).

## ADR-025 Every source connector ships blocked until we hold permission to collect

- A connector runs only when its descriptor says `policy: 'permitted'` or records a
  `permissionReference` (agreement id, letter date), **and** its id is listed in
  `INGESTION_ENABLED_CONNECTORS`. The environment alone cannot switch on a source whose
  terms forbid collection; a blocked attempt still writes a `connector_runs` row.
- BAANKNET (PSB Alliance) and Bank of Baroda terms forbid storing or reusing their content
  without written consent; SBI, Canara and Union Bank terms are not yet reviewed. All five
  ship blocked. Tests use synthetic fixtures only; no captures of real listings are kept.
- The HTTP client is polite by construction: robots.txt, per-host interval and crawl delay,
  page budget per run, stops on 401/403, identifies itself with a contact URL.

## ADR-026 Ingestion never merges or publishes on its own

- Each listing and each document is stored once by SHA-256 (`provenance.source_records`).
  Every field written to an asset or auction version cites its source and method in
  `field_evidence`, with a confidence.
- Precedence when sources disagree: manual > portal API > rules over notice text > AI. A
  disagreement on a price, date or status opens a `review_flags` row instead of a silent pick.
- New assets are drafts. Suspected duplicates (trigram address similarity, PIN, survey
  number, area) go to `asset_match_candidates` as `pending`; only a person merges.
- Auction changes append a version (the table rejects updates); a listing missing from two
  complete runs is marked removed and flagged, never treated as sold or cancelled.
- Borrower identity is removed from addresses and from the stored raw listing before
  anything is written; AI input goes through `redactPii`.

## ADR-027 Claude for notice extraction, behind the AI port

- `AI_DRIVER=anthropic` uses Claude (`claude-opus-5-5` by default) with structured output
  validated by Zod, and server-side refusal fallback. Every AI value must quote its span; a
  quote not found in the notice text cuts its confidence to 30%.
- Text layer first (`unpdf`); pages with almost no text go to OCR (`OCR_DRIVER=textract`,
  S3-backed). Both drivers default to `none`, so local runs and CI need no cloud account.
