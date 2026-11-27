# Proposal: AIM-2 + AIM-3 Capture an application and decide it automatically

## Why

AIM-2 and AIM-3 (BACKLOG.md, Must, slice 2) cover the first real lending behavior. AIM-1 left a running stack, seeded staff, applicants, personal loan v1 and rule set v1, but there is still no case and no decision. This slice delivers mechanics capabilities 2 and 3:
- A loan officer captures and submits an application that respects the product limits and survives a refresh.
- The system decides it automatically (knockouts, then a scorecard on simulated bureau data, then bands and referral triggers) and keeps a decision record that can be reproduced.
- F1 (Maria Santos) ends auto-approved and F2 (Joel Reyes) ends referred, the two cases the video and AIM-4 onwards build on.

The status machine and case history arrive here too, because every later slice adds transitions to them.

## What Changes

- **Application status machine (whole lifecycle):**
  - The 13 statuses in mvp-definition §4 become one closed set, enforced by the database.
  - One transition table and one transition function check the current status, the actor's role and the record version. Every move appends a case history entry in the same transaction.
  - A move that is not in the table is refused with 409.
  - This slice adds only its own transitions: created → DRAFT → SUBMITTED → AUTO_APPROVED, AUTO_DECLINED or REFERRED. Later slices add theirs, together with the guards they need (maker-checker, authority).
- **Case history:** append-only, with who, role, when, from, to and a reason, plus before and after values. The database refuses any update or delete.
- **Application capture and submit (AIM-2):**
  - The loan officer picks a seeded applicant and enters an amount and tenor within personal loan v1's limits, declared monthly income, and verified monthly income (from the payslip they checked).
  - All three consents (credit bureau check, data processing, terms) are required. They are stored with their version, time, channel and the officer who recorded them.
  - Out-of-limit or incomplete input is rejected with 422 and per-field errors.
  - Submitting is one action with an `Idempotency-Key`. Repeating it with the same key returns the same case and never creates a second one; the database enforces this with a unique key.
  - A second open application for the same applicant and product is refused with 409 (enforced by a partial unique index).
  - The case pins the product version and rule set it was decided with (PC-006).
- **Case list and case page (AIM-2, A-20):**
  - Staff see only the cases their role may see. The filter is applied in the API, both in the list query and when a single case is opened.
  - In this slice that means the loan officer sees every case. Approvers and loan operations see an empty list that explains which stage brings a case to them.
  - The case page shows the applicant, the request, the consents, the decision and the history, at phone and desktop width.
- **Automated decision (AIM-3):**
  - Runs on submit, in this order:
    1. Gather the simulated KYC/AML and credit bureau results.
    2. Knockouts (age, sanctions, existing default). Any failure declines the case without a score.
    3. Scorecard v1.
    4. Bands and referral triggers from rule set v1 (mvp-definition §3).
  - Outcome is auto-approve, refer or auto-decline. Every decline and referral carries readable reason codes.
  - The recommended terms (amount and tenor) are part of the automated outcome, since AIM-4's override reason is measured against them (A-17).
- **Decision record and replay check:**
  - One immutable record per decision: raw inputs, provider results (labelled simulated), derived values, rule results, score breakdown, grade, outcome, reasons, recommended terms, and the product, rule set, scorecard and engine versions.
  - A replay check recomputes the outcome from the stored inputs and stored versions and reports whether it matches the stored one. It is shown on the case page.
- **Scorecard v1:** a versioned, immutable, seeded record, like rule set v1. It is tuned so Maria scores 742 (A) and Joel 612 (C), as mvp-definition §3 says.
- **Simulated KYC/AML and credit bureau:**
  - Each sits behind its own port in packages/contracts and gives deterministic results per seeded applicant (IH-007).
  - Every result is labelled simulated in the API, the UI and the decision record.
  - Each has a fault switch (normal, outage, timeout). It is set at API start-up from configuration and in tests through a test hook.
  - A service that is unavailable never approves and never invents a score. The case is declined only when the data that is available is enough to decline it; otherwise it is referred with a "service unavailable" reason.
  - AIM-9 adds the admin-console control, the core-banking timeout and the demo.
- **Docs:** README (new endpoints, the fault switch variables, persona outcomes, what is simulated), and the slice's assumptions carried to the design notes.

## Capabilities

### New Capabilities
- `application-lifecycle`: the application status set, the transition table and function, illegal-move and concurrent-update conflicts, and the append-only case history.
- `loan-applications`: capturing and submitting an application, input and consent validation, idempotent submit, the duplicate-open-application rule, and the role-filtered case list and case page.
- `automated-decision`: the decision pipeline order, knockouts, scorecard, bands and triggers, reason codes, recommended terms, the immutable decision record and the replay check, and the outcome when a service is unavailable.
- `simulated-services`: the simulated KYC/AML and credit bureau, with per-persona results, simulated labels and the outage/timeout switch.

### Modified Capabilities
- `seed-data`: the seed also creates scorecard v1 for personal loan v1, and the "cannot be changed" rule extends to scorecards.
- `role-access`: the "every role against every endpoint" table gains the new application endpoints.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `packages/contracts` | First ports: `CreditBureauPort` and `KycAmlPort`, with their result types (labelled simulated) and injection tokens. |
| `packages/core` | New problem codes (`DUPLICATE_OPEN_APPLICATION`, `IDEMPOTENCY_KEY_REUSED`, `INVALID_STATUS_TRANSITION`, `CONCURRENT_UPDATE`). Framework-free API types for applications, decisions and history. `ApplicationStatus`, reason codes and their staff wording, and input messages. The shared `@IdempotencyKey()` decorator, which approve, book and disburse reuse later. |
| `packages/base` | New feature modules: `applications` (capture, submit, list and read policy), `application-lifecycle` (transition table, transition function, case history), `decisioning` (pure decision engine, decision records, replay) and `scorecards`. One migration adds the tables, the append-only triggers and the API login's grants. The seed adds scorecard v1. |
| `apps/api` | Application controllers; simulated adapters in `src/adapters/credit-bureau/` and `src/adapters/kyc-aml/`, with fixtures and the fault switch; config for the fault modes and the service timeout. |
| `apps/backoffice` | New application page and its Server Action, case list and case page (decision summary, decision record with replay result, history). The landing page links to the case list. |
| `packages/ui` | The application form component (react-hook-form and Zod live here, as with the AIM-1 sign-in form), plus a shared status pill, simulated badge, reason list, history timeline and money display. |

**API:**
- `GET /api/applications/form-options`: seeded applicants and the current personal loan limits (loan officer).
- `POST /api/applications`: capture, submit and decide, with the `Idempotency-Key` header required (loan officer).
- `GET /api/applications`: role-filtered list (all staff roles).
- `GET /api/applications/:id`: case page data, including the decision record and history (staff roles that may see the case).
- `GET /api/applications/:id/decision-record/replay`: replay check (staff roles that may see the case).

**Dependencies:** no external package is added to any manifest.
- The form component lives in `packages/ui`, which already depends on react-hook-form, Zod and @hookform/resolvers. `apps/backoffice` keeps only the Zod it already has.
- Native select and checkbox elements styled with Tailwind avoid new Radix packages.
- Money arithmetic goes through the core money helper (ADR-001 R2).
- New internal `workspace:*` links: `packages/base` → `packages/contracts` and `apps/api` → `packages/contracts`.

If implementation finds a need for anything else, it stops and asks.

**Database:** one new migration. It adds `applications` (with a reference sequence), `application_consents`, `case_events`, `decision_records` and `scorecards`, with update/delete triggers on the append-only and versioned tables, and grants the API login only the privileges each table needs. No applied migration is edited.

**Non-negotiables exercised:**
- Server-side role and record visibility.
- Idempotent submit backed by a unique key.
- No duplicate open application.
- Version column on the application for concurrent moves.
- Case history in the same transaction.
- Immutable, reproducible decision records.
- Simulated services behind ports, each with an outage/timeout trigger and labelled results.
- Exact money (ADR-001).
- Synthetic data only.

**Not exercised yet:** maker-checker and authority limits (AIM-4/5, AIM-7); the confirmation dialogs for approve, decline, book and disburse (those actions arrive later).

**Out of scope:** saving and resuming drafts (AIM-16); withdraw (AIM-15); request information (AIM-14); the admin-console fault control and the core timeout (AIM-9); work-queue tabs and SLA chips (AIM-17); masked government ID (AIM-13); the borrower-facing wording of reason codes; pricing and the schedule (the offer and booking slices).
