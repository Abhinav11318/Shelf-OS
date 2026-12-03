# PRD traceability and open decisions

Source of truth: *Library Management System PRD v1.0*. Status as of the initial build.

## Functional requirements

| ID | Status | Where |
| --- | --- | --- |
| FR-01 Catalogue | Done | `GET /books` (search, availability filter, pagination 20/50); member grid/list with cover fallback, loading/empty/error states |
| FR-02 Book detail | Done | `GET /books/:id` borrow eligibility + reason (member), circulation summary + Edit/Archive (librarian) |
| FR-03 Borrow | Done | `POST /loans`, 14-day server due date, confirmation, success with due date, conflicts shown verbatim |
| FR-04 My loans | Done | `/my-loans`: due/overdue badges, Return, count out of 3, empty state links to catalogue |
| FR-05 Member return | Done | Confirmed, ownership checked, idempotent |
| FR-06 All active loans | Done | `/loans`: search member/book, all/overdue filter, overdue first then nearest due |
| FR-07 Librarian return | Done | Actor + timestamp recorded, audit event |
| FR-08 Catalogue management | Done | Create/edit side panel, copies ≥ active loans, archive only with no active loans, history kept |
| FR-09 Dashboard | Done | Member: active, remaining slots, overdue. Librarian: titles, available copies, active, overdue |
| FR-10 History (P1) | Done | Member `/history`; librarian `/circulation-history` |

## Business rules and QA

| ID | Evidence |
| --- | --- |
| BR-01 … BR-07 | DB constraints in `0001_core_schema.sql`; services in `backend/src/services`; tests in `backend/test/loans.test.ts`, `books.test.ts` |
| QA-01 / QA-02 Auth & RBAC | `backend/test/auth.test.ts` (signature, issuer, audience, expiry, inactive profile, forged role claims, demo header refused). Real OTP delivery is a manual production check. |
| QA-03 Catalogue | `books.test.ts`, e2e |
| QA-04 Borrow | `loans.test.ts`, e2e |
| QA-05 Concurrency | `concurrency.test.ts` (real transactions: last copy, 8-way race, same-member limit race, duplicate operationId, concurrent returns, shrink-vs-borrow) |
| QA-06 Return | `loans.test.ts`, `concurrency.test.ts`, e2e |
| QA-07 Due boundary | `http.test.ts` (frozen clock at the exact threshold, DB CHECK, SQL overdue filter) |
| QA-08 Durability | CI: migrations and seed repeated; seed refuses production. Redeploy persistence and restore test are manual (runbook §4–5). |
| QA-09 UI / a11y | e2e at 360/768/1440 px, keyboard skip link and focus; labelled controls, text + icon statuses, ≥ 44 px primary targets, reduced motion. A full screen-reader/contrast audit is a manual pre-release step. |
| QA-10 Release | Deep-link rewrite, CORS tests, input validation/XSS-safe rendering, CI secrets scan, prod build excludes demo mode. Cold/warm timings and email delivery are measured on the real deployment. |

## Choices made where the PRD left room

- **Express** (not NestJS), as the PRD selected.
- **BR-07 enforced** (one active loan per title per member) as proposed, pending owner confirmation. To drop it, add a migration removing `loans_active_member_book_uq` and the check in `loans.service.ts`.
- **Repeated borrow with the same `operationId`** returns `200` with the original loan (`meta.replayed: true`); a new loan returns `201`.
- **Rate limits** are stored in Postgres (30 writes/min/user); Supabase Auth applies its own limits to OTP.
- **Icons** use Lucide geometry (ISC) in a local component, because `lucide-angular` does not support Angular 22 yet.
- **Covers**: no third-party book APIs; fictional seed books use generated neutral covers. A cover URL must be `/covers/<file>` in the frontend or an https URL on an allow-listed host.

## Decisions pending owner validation (PRD §12.2)

1. Final product name (working name: ShelfOS).
2. Verified SMTP sender/domain and provider account (release blocker for production OTP).
3. Vercel/Supabase account access and non-commercial eligibility.
4. Confirm the duplicate-title restriction (BR-07) and the catalogue fields.
5. Approve local demo mode and the permission-gated production deployment, given assignment privacy.
