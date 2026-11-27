# Proposal: AIM-1 Walking skeleton

## Why

AIM-1 (BACKLOG.md, Must): every later item needs a running stack where seeded staff sign in and the API decides what each role may see and do. Right now the repository has only workspace tooling: no apps, no packages, no database, no sign-in. No dev environment is provided (A-21), so the judges' copy of the app is whatever starts from a clean clone with one Docker Compose command. This item makes that command work and puts the role boundary on the server from the first endpoint (capability 1; PRD LND-PLT-001, LND-NFR-007).

## What Changes

- Scaffold the four apps and four packages from the "Where to edit" table in AGENTS.md, all named `@whitebank-lending-mvp/<name>` and wired into the existing pnpm workspace and the turbo `build`, `test` and `lint` tasks:
  - `apps/api`: NestJS
  - `apps/backoffice`, `apps/admin`, `apps/web`: Next.js App Router. `apps/web` is a labelled placeholder only.
  - `packages/core`, `packages/contracts`, `packages/base`, `packages/ui`
- **Local stack:** one Docker Compose command starts PostgreSQL, runs migrations and the seed, then starts the API, the staff console (backoffice) and the admin console. It works from a clean clone with no `.env` file.
- **Database:** the first migration creates tenants, staff users, approval authorities, applicants, the versioned loan product with its grade rates, and versioned rule sets. Every table has a tenant id, and money columns follow ADR-001.
- **Seed:** repeatable and synthetic only.
  - Staff:
    - Paolo Tan, loan officer
    - Rina Aquino, approver: ₱1,000,000.00, grades A–C
    - Ben Castro, approver: ₱250,000.00
    - Marco Bautista, loan operations
    - Ella Reyes, loan operations supervisor
    - Leo Santiago, tenant administrator
  - The six applicants from mvp-definition §3.
  - The personal loan product: ₱20,000–₱500,000, 6–36 months, ₱300,000 auto-approval limit, add-on rates by grade, 2% fee.
  - Rule set v1.
- **Sign-in:** seeded email and password, checked by the API, which issues a short-lived signed token (JWT).
  - Passwords are stored only as hashes.
  - Sign-in is rate limited.
  - The JWT secret comes from the environment; `.env.example` holds only a placeholder.
- **Access:** every API route requires authentication unless it is declared public. Roles are checked on the server for every route. A request outside the caller's role gets 403; a request without a valid session gets 401.
- **Consoles:** each role lands on a console page that shows who is signed in and their role. Staff roles use the backoffice; the tenant administrator uses the admin console. Neither can open the other's console. Features that come in later items are shown as labelled placeholders.
- **Errors:** API errors are RFC 9457 problem details with a stable `code`. Invalid input returns 422.
- **Docs:** README run instructions (one command, seeded accounts, ports, what is simulated or not built yet), and an ADR for the sign-in and session design.

## Capabilities

### New Capabilities
- `staff-sign-in`: how seeded staff prove who they are. Covers sign-in to a console, credential failures, rate limiting, session expiry and sign-out.
- `role-access`: what a signed-in user may reach. Covers authentication by default, role checks on every endpoint, console separation, and the role landing page.
- `api-errors`: how the API reports failures. Covers problem details with stable codes and 422 for invalid input.
- `seed-data`: the synthetic reference data the system starts with. Covers staff and authorities, applicants, product, rule set v1, tenant id on every record, repeatability, and immutable versions.
- `local-stack`: how the system is started and checked locally. Covers one command from a clean clone, restart safety, fail-fast configuration, and the workspace build, test and lint tasks.

### Modified Capabilities
None. `openspec/specs/` is empty.

## Impact

**Modules created:**

| Module | Why |
|---|---|
| `apps/api` | Composition root, global guards, filter and pipe, auth and console controllers, migrate and seed commands. |
| `packages/core` | Roles, consoles and the console-to-role map; problem codes; shared request and response types; the `@Public`/`@Access` decorators and the role-check guard; the problem-details filter; the ADR-001 money helper and `numeric` transformer. |
| `packages/base` | Feature modules (tenancy, staff, staff-auth with sign-in and the authentication guard, applicants, products, rule sets), their entities, the first migration and the seed data. |
| `packages/contracts` | Scaffold only. The first port arrives with the simulated services in AIM-3. |
| `packages/ui` | Shared shadcn/ui primitives and the sign-in and landing building blocks. |
| `apps/backoffice`, `apps/admin` | Sign-in page, role landing page, sign-out, forbidden view, server-side API client. |
| `apps/web` | Placeholder page only. |

**API:**
- `POST /api/auth/sign-in` (public)
- `GET /api/backoffice/home`
- `GET /api/admin/home`
- `GET /api/health` (public)
- Swagger at `/api/docs`, outside production only. This is the one stated public exception besides sign-in and health.

**Dependencies:**
- Named by the product owner for this item: `@nestjs/jwt`, `bcryptjs`, `@nestjs/throttler`.
- The rest of the reference stack is installed for the first time.
- Every other package is listed in design.md (Decision 10), in Groups A and B. The product owner approved both groups on 2026-11-27.

**Systems:**
- Docker and Docker Compose (v2.24 or later) become a prerequisite for the local run.
- PostgreSQL runs as a container.

**Non-negotiables touched:**
- Server-side role enforcement (built here).
- Exact money (product amounts and rates follow ADR-001).
- Synthetic data only.
- No secrets or personal data in logs.

**Non-negotiables not exercised yet, with the reason:**
- Case history, decision records, idempotency and maker-checker: AIM-1 has no case state changes and no automated decisions. They start in AIM-2, AIM-3, AIM-5 and AIM-7.
- Simulated services: none are called yet. The first ones arrive in AIM-3.

**Out of scope:**
- Simulated bureau, KYC/AML and sanctions fixtures for the seeded applicants (AIM-3).
- Approval authority enforcement (AIM-5).
- The compliance user (Should).
- Refresh tokens, password change, SSO and MFA (Won't).
- An audit log of sign-in events.
