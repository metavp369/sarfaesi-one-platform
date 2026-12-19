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
