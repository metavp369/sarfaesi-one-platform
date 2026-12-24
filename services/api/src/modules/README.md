# Backend domain modules

The API is a modular monolith (SO-ARCH-001 §4, ADR-007). Each module owns its
tables, logic and interfaces; modules talk through exported services, never
through each other's tables.

| Module                                                                 | Status              | Owns                                                             |
| ---------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------- |
| `identity`                                                             | Phase 1 (this PR)   | OTP login, sessions, refresh rotation, auth guard                |
| `users`                                                                | Phase 1             | user records, roles, consent records                             |
| `permissions`                                                          | Phase 1             | RBAC guard over the shared role catalogue                        |
| `audit`                                                                | Phase 1             | append-only audit log                                            |
| `health`                                                               | Phase 1             | liveness and dependency checks                                   |
| `assets`, `auctions`, `asset-verification`                             | Phase 2             | asset master, auction history, review queue (schema is in place) |
| `integrations`, `ingestion`                                            | Phase 3 (in review) | source connectors, document store, OCR, extraction, change watch |
| `property-intelligence`                                                | Phase 3             | reports                                                          |
| `subscriptions`, `payments`, `notifications`                           | Phase 4             | plans, payment ledger, multi-channel notifications               |
| `borrowers`, `borrower-cases`, `borrower-documents`, `legal-knowledge` | Borrower module     | private borrower boundary (schema + RLS in place)                |
| `professionals`, `assignments`, `appointments`                         | Professional module |                                                                  |
| `organisations`, `enterprise`, `analytics`                             | Enterprise module   | tenants, institutional portal                                    |

Rules every module follows:

1. Database access goes through `DatabaseService.transaction`, which runs as `so_app`.
   Borrower tables are reachable only inside `tx.asBorrower(userId, ...)`.
2. Every route is authenticated unless marked `@Public()`, and declares
   `@RequirePermissions(...)` from `@sarfaesi/shared-types`.
3. Request bodies are validated with schemas from `@sarfaesi/validation`.
4. State changes that other modules care about write an outbox event in the same transaction.
5. Sensitive reads and every admin action write an audit event.
