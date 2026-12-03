# Architecture

```
Browser (Angular SPA, Vercel project "frontend")
  ├─► Supabase Auth  ── send / verify 6–8 digit email code ──►  SMTP provider (e.g. Brevo) ──► user inbox
  │       └─ session (access + refresh token, renewed by the Supabase JS SDK)
  └─► Express REST API (Vercel project "backend", one Vercel Function)
          Authorization: Bearer <access token>
          ├─ verify JWT (JWKS / HS256, iss, aud, exp)
          ├─ load ACTIVE profile from Postgres on every request
          └─► Postgres.js (small module-scoped pool, prepare=false, TLS verify-full)
                 └─► Supabase transaction pooler ─► PostgreSQL: schema `shelfos`
```

## Backend layers (`backend/src`)

- `config.ts`: Zod-validated environment. Refuses demo mode in production/preview or against non-local DBs; requires TLS, `SUPABASE_URL` and an explicit CORS allowlist in production.
- `auth/identity.ts`: `SupabaseJwtAdapter` (production), `DemoIdentityAdapter` (local only), `RejectDemoHeaders` wrapper.
- `middleware/core.ts`: request IDs and structured access logs, authentication + active-profile check, role guard, Zod parsing, Postgres-backed rate limiter, sanitized error handler.
- `routes/`: HTTP contract and input schemas.
- `services/`: business rules and transactions (`loans.service.ts` is the only loan-creation path).
- `repositories/`: parameterized SQL only.

## Data model (`supabase/migrations`)

| Table | Key points |
| --- | --- |
| `profiles` | `id` = `auth.users.id` on Supabase (FK added when `auth.users` exists), `display_name`, unique lower-case `email`, `role` enum (`member`, `librarian`), `is_active`. App role can read it and touch `updated_at` only. |
| `books` | Required `title`, `author`; optional description, category, ISBN, cover URL, publisher, year, shelf; `total_copies ≥ 0`; `archived_at`. |
| `loans` | `member_id`, `book_id`, `borrowed_at`, `due_at` (`CHECK = borrowed_at + 336h`), `returned_at ≥ borrowed_at`, `returned_by` (set together with `returned_at`), `operation_id` unique per member. Partial unique index on active `(member_id, book_id)`. Active-loan indexes on member, book, due date. |
| `audit_events` | Append-only (trigger blocks update/delete): book create/edit/archive, borrow, return with actor. No PII beyond IDs. |
| `rate_limits` | Fixed-window counters for durable rate limiting across serverless instances. |

All foreign keys are `ON DELETE RESTRICT`: books and users with history are archived/deactivated, never deleted.

## Privileges

- `anon`, `authenticated` and `public` have no access to schema `shelfos`, and RLS is enabled on every table, so the Supabase Data API exposes nothing.
- The app connects as `shelfos_app`: `SELECT` on profiles (+ `UPDATE(updated_at)` so rows can be locked), `SELECT/INSERT/UPDATE` on books and loans, `SELECT/INSERT` on audit events. It cannot delete books or loans or change roles.
- Migrations, seed and provisioning use a separate privileged credential (`MIGRATION_DATABASE_URL`) on the operator's machine.

## Concurrency (PRD §4.1)

Borrow: READ COMMITTED transaction → lock member profile → re-check idempotency → lock book → separate
queries for archived state, member's active count, duplicate title and available copies → insert loan
with database time → audit → commit. Return: resolve the loan's member/book, then lock member → book →
loan, re-read, authorize, update only if still active. Copy changes and archive lock the book row and
re-count active loans first. Serialization failures and deadlocks (40001/40P01) are retried at most 3
times; they abort before commit, so a retry never replays an ambiguous commit. Unique constraints back
up every locked check.

## Frontend (`frontend/src/app`)

- `core/`: `ApiService` (typed HTTP + error mapping), `AuthService` (signals; Supabase SDK lazy-loaded), interceptor (bearer token / demo header, request ID, 401 handling), UI guards, formatting.
- `layout/shell.ts`: 216 px left navigation (drawer under 900 px), slim header, skip link, focus management on navigation.
- `features/`: login; member home, catalogue, my loans/history; book detail with role-specific actions; librarian overview, catalogue management (side-panel form), active loans/history.
- `shared/`: icons, status pills (text + icon, never colour alone), covers with generated fallback, loading/empty/error state, pager, native `<dialog>` confirmations.
- Performance: lazy routes, OnPush + signals, debounced (250 ms) cancellable search, initial JS ~90 KB gzip (budget 250 KB enforced by `npm run build:check`).
