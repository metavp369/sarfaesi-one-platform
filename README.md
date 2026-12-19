# SARFAESI ONE platform

**India's Distressed Asset Intelligence Network.** _Transparency Before Transaction._

One backend and one data engine for the public website, signed-in web apps, Android and
iOS, the admin control centre and the institutional portal. Architecture: SO-ARCH-001;
product scope: Master PRD v1.0 (all seven modules).

## Repository layout

```text
apps/
  web/            Next.js: public site + buyer, borrower, professional, enterprise areas (en/hi/mr)
  admin/          Next.js: admin control centre
  mobile/         React Native app (Phase 1: shared wiring only, see its README)
services/
  api/            NestJS modular monolith, /api/v1
packages/
  shared-types/   RBAC catalogue, domain enums, API contracts
  validation/     Zod schemas shared by clients and API
  design-tokens/  Brand tokens -> TS + Tailwind v4 theme (navy #062B59, orange #FF9700)
  ui/             React components on the tokens
  i18n/           English, Hindi, Marathi catalogues and translator
  api-client/     Typed client with refresh-token rotation
database/         SQL migrations, runner, seed, database security tests
docker/           Local PostgreSQL image (PostGIS + pgvector)
docs/architecture Data model and Phase 1 decisions (ADR-017 onwards)
infrastructure/   Terraform (next phase)
```

## Getting started

Requires Node 22.12+, pnpm 10 (`corepack enable`) and Docker.

```bash
pnpm install
docker compose up -d                  # Postgres+PostGIS+pgvector, Redis, MinIO
cp .env.example .env                  # database tooling
cp services/api/.env.example services/api/.env
pnpm build                            # shared packages
pnpm db:migrate && pnpm db:seed       # schema, lender reference data, local admin
pnpm dev                              # API :3001, web :3000, admin :3002
```

- API docs: http://localhost:3001/api/docs
- Sign in locally as the seeded admin with mobile `9000000001`. With `OTP_DEV_ECHO=true` the
  code comes back in the API response (development only; refused in staging and production).

## Everyday commands

| Command                                      | What it does                                                   |
| -------------------------------------------- | -------------------------------------------------------------- |
| `pnpm lint` / `pnpm typecheck` / `pnpm test` | Across every workspace, via Turborepo                          |
| `pnpm test:integration`                      | Database and API tests against Postgres (`DATABASE_ADMIN_URL`) |
| `pnpm db:status`                             | Applied and pending migrations                                 |
| `pnpm format`                                | Prettier                                                       |

## Ground rules

1. **Borrower privacy is a database boundary.** Borrower tables are reachable only through
   `tx.asBorrower(...)`; the application role has no grants on them. See ADR-019.
2. **History is append-only.** Auction versions, asset merges and audit events cannot be
   updated or deleted.
3. **Every fact has a source.** Use `provenance.source_records` and `field_evidence`.
4. **Every route is authenticated** unless marked `@Public()`, and declares its permissions.
5. **Migrations are never edited** once merged; add a new numbered file.
6. **Every user-facing string** exists in English, Hindi and Marathi.
