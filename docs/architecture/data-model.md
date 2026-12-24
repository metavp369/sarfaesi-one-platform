# Data model (Phase 1)

PostgreSQL 16 with PostGIS, pgvector and pg_trgm. Migrations: `database/migrations`.

| Schema          | Tables                                                                      | Who can reach it                        |
| --------------- | --------------------------------------------------------------------------- | --------------------------------------- |
| `platform`      | `schema_migrations`, `outbox_events`                                        | `so_app`                                |
| `identity`      | `users`, `roles`, `user_roles`, `otp_challenges`, `sessions`, `consents`    | `so_app`                                |
| `organisations` | `institutions`, `institution_aliases`, `organisations` (tenants), `members` | `so_app`                                |
| `provenance`    | `source_records`, `field_evidence`                                          | `so_app`                                |
| `assets`        | `assets`, `asset_aliases`, `asset_match_candidates`, `asset_merges`         | `so_app`                                |
| `auctions`      | `auction_events`, `auction_event_versions`, view `auction_events_current`   | `so_app`                                |
| `borrower`      | `profiles`, `cases` (RLS, encrypted fields)                                 | `so_borrower`, `so_borrower_admin` only |
| `legal`         | `sources`, `chunks` (`vector(1024)`, HNSW)                                  | `so_app`                                |
| `audit`         | `events` (append-only)                                                      | insert-only for app roles               |

```mermaid
erDiagram
  USERS ||--o{ USER_ROLES : has
  ROLES ||--o{ USER_ROLES : grants
  USERS ||--o{ SESSIONS : "refresh families"
  USERS ||--o{ CONSENTS : "per purpose"
  INSTITUTIONS ||--o{ INSTITUTION_ALIASES : "known as"
  ORGANISATIONS ||--o{ MEMBERS : contains
  ASSETS ||--o{ ASSET_ALIASES : "named by sources as"
  ASSETS ||--o{ ASSET_MATCH_CANDIDATES : "suspected duplicate"
  ASSETS ||--o{ ASSET_MERGES : "merge history"
  ASSETS ||--o{ AUCTION_EVENTS : has
  INSTITUTIONS ||--o{ AUCTION_EVENTS : conducts
  AUCTION_EVENTS ||--|{ AUCTION_EVENT_VERSIONS : "immutable versions"
  SOURCE_RECORDS ||--o{ FIELD_EVIDENCE : supports
  SOURCE_RECORDS ||--o{ AUCTION_EVENT_VERSIONS : "cited by"
  CONNECTOR_RUNS ||--o{ SOURCE_LISTINGS : saw
  SOURCE_LISTINGS }o--o| ASSETS : describes
  SOURCE_RECORDS ||--o| DOCUMENTS : "text and kind"
  DOCUMENTS ||--o{ EXTRACTIONS : "rule or AI run"
  SOURCE_LISTINGS ||--o{ REVIEW_FLAGS : raises
  USERS ||--o{ BORROWER_CASES : "owns (RLS)"
  BORROWER_CASES }o--o| ASSETS : "private link, one-way"
```

Rules enforced in the database, each covered by `database/test/integration`:

- Auction versions and asset merges cannot be updated or deleted, even by the owner.
- Versions must be appended in sequence; the event's `current_version` follows.
- One auction event per lender reference (case-insensitive).
- One source record per file checksum.
- Verified or rejected evidence must name its reviewer.
- Merged assets cannot be published; only `published` assets reach search.
- Administrative audit events for sensitive reads must state a purpose.

## `ingestion` schema (0010)

| Table             | Holds                                                                                   |
| ----------------- | --------------------------------------------------------------------------------------- |
| `connector_runs`  | one row per run, blocked ones included: status, completeness, counts, errors            |
| `source_listings` | each listing a connector has seen, its content hash, last sighting, misses, asset/event |
| `documents`       | per stored file: scan result, how its text was read, classified kind                    |
| `extractions`     | each rule or AI pass over a document, with model, fields and token use                  |
| `review_flags`    | analyst queue: removed listings, conflicts, low confidence, rejected files, PII found   |

- A listing is `removed` only after two consecutive complete runs miss it; partial runs never count.
- One open flag per kind, listing, asset, event and field.
