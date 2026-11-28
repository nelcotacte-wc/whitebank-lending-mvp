# Proposal: AIM-7 + AIM-8 (slice 4a) Simulated core banking and disbursement

## Why

AIM-7 and AIM-8 (BACKLOG.md, Must) end the loan journey: a booked loan gets a loan account and repayment schedule in a simulated core, then a disbursement. Their riskiest parts don't depend on applications at all:
- exact money and rounding (ADR-001);
- a core that computes and reconciles the schedule itself (ADR-001 R7);
- idempotency that holds even when the core commits and the caller times out.

Slice 2 (AIM-2 + AIM-3) is merged to main, and slice 3 (AIM-4 + AIM-5 + AIM-6) hasn't started. This change is based on main and reuses slice 2's fault-switch pattern. Building this simulated-core side now takes that risk off the critical path. Slice 4b (after slice 3) adds the lending side: the booking flow, maker-checker, statuses, case history and screens.

This splits the AIM-7 + AIM-8 slice into two changes and two PRs. The product owner decided the split; it's recorded in decisions.md (2026-11-28, "Split the AIM-7 + AIM-8 slice into 4a … and 4b …") and in BACKLOG.md's slice list.

## What Changes

- **Repayment schedule calculation (AIM-7), pure and exact per ADR-001:**
  - Add-on interest = principal × monthly add-on rate × tenor. Total of payments = principal + interest.
  - Instalments are rounded half-up to the centavo, with the remainder on the last. Principal parts follow the same rule, and each interest part is the instalment minus its principal part.
  - Processing fee = 2% of principal (the product's fee rate), rounded half-up.
  - A schedule is refused unless instalments, principal parts and interest parts each reconcile to the centavo.
  - Due dates are monthly from the value date, clamped to the month's end.
  - Uses the core money helper only. The ADR's ₱120,000 / 36 / grade C example is a test.
- **Ports in packages/contracts:**
  - `CoreBankingPort` (AIM-7): quote a loan (the schedule, fee and totals, storing nothing), create a loan account with its schedule, and read an account and its schedule. The quote and the account use the same calculation, so slice 3's offer equals what 4b books (architecture G-1, P2).
  - `DisbursementPort` (AIM-8): disburse an amount to an account.
  - Every result carries `simulated: true`, `provider` and `reference`. Rejections use one closed set of codes.
- **Simulated core banking adapter (AIM-7)** in `apps/api/src/adapters/core-banking/`:
  - The core computes the schedule (R7) and stores the account and its schedule lines in a separate `core_sim` schema.
  - A repeat with the same idempotency key returns the same account and never creates a second one, even when two calls race.
  - The same key with a different request is refused. A second key for the same external reference (the lending case) is refused as already booked.
- **Simulated disbursement adapter (AIM-8)** in `apps/api/src/adapters/disbursement/`:
  - Disburses the amount the caller gives (net or gross is still open, A-2) to an existing simulated loan account, with the same idempotency rules.
  - Allows one disbursement per account.
- **One new migration** for the `core_sim` schema:
  - Tables: loan accounts, schedule lines, disbursements, and a ledger of processed idempotency keys.
  - Unique constraints: one account per key, one account per external reference, one disbursement per key, one disbursement per account.
  - Append-only triggers. The API login gets SELECT and INSERT only.
- **Fault switches** for both services, following slice 2's design D6 in pattern and naming:
  - Modes: normal, outage, timeout, plus `timeout_after_commit` for core banking, where the core commits and the caller gets no answer.
  - Set at start-up from `SIM_CORE_BANKING_MODE` and `SIM_DISBURSEMENT_MODE`; invalid values stop the API.
  - No admin endpoint yet (AIM-9).
- **Docs:** a short `docs/simulated-core.md` (modes, idempotency, what is simulated), linked from the README, and the slice's assumptions carried to the design notes.

## Capabilities

### New Capabilities
- `repayment-schedule`: how a loan's interest, instalments, principal and interest parts, processing fee and due dates are calculated and reconciled (ADR-001).
- `simulated-core-banking`: the simulated core that quotes loans without storing anything, and creates and reads loan accounts with their schedules, idempotent by key, one account per external reference, immutable records, labelled simulated, with its fault modes and start-up configuration.
- `simulated-disbursement`: the simulated disbursement service that pays a given amount against a simulated loan account, idempotent by key, one per account, immutable, labelled simulated, with its fault modes and start-up configuration.

### Modified Capabilities
- `simulated-services` (slice 2's, on main): its fault-mode and start-up check requirements allow only normal, outage and timeout. The MODIFIED delta keeps those three for the credit bureau and KYC/AML, and allows core banking's `timeout_after_commit` as well (architecture G-8). Two scenarios are added: the API starts with core banking in `timeout_after_commit`, and the bureau refuses that mode at start-up (design D1).

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `packages/contracts` | New `core-banking.port.ts`, `disbursement.port.ts` and `service-rejected.error.ts`. Slice 2's `abort-reason.ts` now accepts an error from another realm (design D1, task 11.6). Adds the two new service names to slice 2's `ServiceName` in `service-unavailable.error.ts` (design D1). |
| `apps/api` | New adapters in `src/adapters/core-banking/` (with the schedule calculation in `schedule/`) and `src/adapters/disbursement/`. Shared core-simulator pieces in `src/adapters/core-sim/`. Extends slice 2's `simulated-service-faults.ts` by adding only. After review, it also edits slice 2's `simulated-fault.ts`, which now exports the shared abort wait, fault-mode step and `throwIfAborted`, with slice 2's behaviour unchanged (design D1). Config for the two modes; the new module and its entities wired in `app.module.ts`, sharing slice 2's one fault switch. |
| `packages/base` | One migration in `src/migrations/` and its database test. Nothing under `applications`, `application-lifecycle` or `decisioning`. |
| `docs` | `docs/simulated-core.md` and a README link. The interest-rounding rule as a dated amendment at the end of ADR-001, with R4 left as accepted (design D3, architecture G-6), a decisions.md entry for the 4a/4b split and BACKLOG.md's slice list, all recorded before any code. |

**Architecture (docs/architecture/):**
- **Implements:**
  - §4: `CoreBankingPort` quote (no write), create and find, and `DisbursementPort`, with their fault modes, including timeout after commit.
  - §5: the core owns the loan account, schedule lines, disbursements and the key ledger in `core_sim`.
  - §8c: the core side of booking with a timeout and a safe retry.
  - §9: the controls for one account per application, one disbursement per account, and an amount no more than the principal, enforced by the core adapter and `core_sim`'s unique keys and trigger.
  - P2: the core calculates every quote and schedule; lending never does.
- **Closes:**
  - G-1: `CoreBankingPort.quote` reuses the schedule function (design D9). Slice 3's offer calls it; ADR-004 can record the rule when slice 3 is proposed.
  - G-6: the R4 change becomes a dated amendment in ADR-001 (design D3).
  - G-7: one fault switch and the shared files (design D1).
  - G-8: the `simulated-services` MODIFIED delta.
- **Leaves open:** G-24, the disbursement destination, for slice 4b.
- **Departure, declared:** G-16. The core shares the database and the API login, and its entities live in `apps/api`, not `packages/base` (design D5 and Trade-offs). It's MVP-only; `core_sim` has no foreign key to lending tables, and lending code never reads it.

**API:** no new HTTP endpoints. The ports are called in-process; slice 4b adds the booking and disbursement endpoints.

**Dependencies:** no package or workspace link is added. The `"@whitebank-lending-mvp/contracts": "workspace:*"` link in `apps/api` comes from slice 2. Fingerprints use `node:crypto`. If implementation finds a need for anything else, it stops and asks.

**Database:** one new migration creating the `core_sim` schema, its four tables, one sequence per reference type, triggers and grants. No applied migration is edited. The lending tables aren't touched, and no foreign key crosses into `core_sim`, so the simulation boundary shows in the schema.

**Overlap with slice 2:** this change avoids slice 2's folders. It edits a small, named set of slice 2's files, only by adding, listed in design D1. Its PR targets main, where slice 2 is merged.

**Non-negotiables exercised:**
- Exact money and the documented rounding rule.
- Idempotency by key plus database uniqueness.
- One loan account per application and one disbursement per booking, enforced in the database.
- Immutable records.
- Simulated services behind ports, with outage and timeout triggers, labelled.
- Synthetic data only.

**Not exercised yet (slice 4b):** maker-checker, application statuses and transitions, case history, role-access rows, confirmation dialogs, and the "records agree" check across the decision record, account, schedule and disbursement.

**Out of scope:** the booking flow, maker-checker, application statuses or transitions, case history entries, disbursement amount rules (net vs gross), screens, and the admin fault control (AIM-9).
