# Design: AIM-7 + AIM-8 (slice 4a) Simulated core banking and disbursement

## Context

See proposal.md for why and what. The constraints that shape the approach:

- **Main, when 4a was planned,** had the money helper (`MoneyDecimal`, `toDecimal`, `roundToCentavo`, `formatAmount`, `numericTransformer` in `packages/core/src/money/`), `CLOCK`, the `whitebank_app` login with per-migration grants, and the `forbid_update_delete()` trigger function from the initial migration. `packages/contracts` is empty.
- **Slice 2 (AIM-2 + AIM-3)** is merged to main (PR #3). 4a was first planned and built from main while slice 2 was still uncommitted, so it copied slice 2's primitives (D1). It was then rebased onto slice 2's branch, and again onto main once slice 2 merged. Main is its base and its PR targets main.
  - Its D6 adds `packages/contracts/src/service-unavailable.error.ts` (`ServiceName`, `ServiceUnavailableError`, `PortCallOptions`).
  - It also adds `apps/api/src/adapters/simulated-service-faults.ts` (`SimulatedServiceFaults`, `FAULT_MODES`, `FaultMode`), `simulated-fault.ts` (`applyFaultMode`) and `SimulatedServicesModule`.
  - In shared files it adds an `enumeration()` reader in `app-config.ts`, the `SIM_*_MODE` variables, the contracts link in `apps/api/package.json`, and a migration with timestamp `1795910400000`.
- **ADR-001** fixes the money rules (R1–R8). R7 puts the schedule in the simulated core, not in the lending modules.
- **mvp-definition §5** keeps the core's records in a separate schema, so the simulation boundary and the core's ownership of the loan account are visible.
- **docs/architecture/** arrived on main after 4a was proposed. 4a matches it:
  - the core in its own `core_sim` schema behind `CoreBankingPort` and `DisbursementPort` (§3 in `02-context-and-containers.md`, §4 in `03-components-and-integrations.md`, §5 in `04-data.md`);
  - the modes normal, outage and timeout, plus timeout after commit for core banking (§4), and the safe retry after a core timeout (§8c in `06-sequence-flows.md`);
  - one account per application, one disbursement per account, and an amount no more than the principal (§9 in `07-security.md`).

  After the architecture review, this change closes four of its gaps (`10-gaps-and-decisions.md`): G-1 (the quote, D9), G-6 (the R4 amendment, D3), and G-7 and G-8 (D1). G-16 is the declared departure (proposal, "Architecture"). G-24 is left to slice 4b (Open Questions).

## Goals / Non-Goals

**Goals:**
- Code that sits on top of slice 2 and changes its files only where D1 lists them, by adding, never by changing what slice 2's code does.
- A core simulator that slice 4b can call as if it were an external system. Lending gets an account number back and never reads `core_sim` tables.

**Non-Goals:**
- A caller-side deadline. Slice 2's `ServiceCaller` owns the deadline (D6 there); in this slice the tests pass their own `AbortSignal`, and 4b's booking service adds the caller.
- Problem codes or HTTP mapping for the rejection codes. That arrives with 4b's endpoints.
- A seed for `core_sim`. Accounts only come from bookings.

## Decisions

### D1. The seam with slice 2: copy its primitives, extend them only by adding, list every shared file

The fault switch and the unavailable error are slice 2's design, and the user asked for the same pattern and names. 4a can't import them from main, because they aren't there yet. Two options were considered:

- **(a) 4a defines its own primitives** (for example `CoreSimFaults`, `CoreSimUnavailableError`). There'd be no textual conflict, but two fault switches and two unavailable errors would exist after both merge, and 4b would have to fold them together. Rejected: it goes against the asked-for pattern and leaves duplicate concepts.
- **(b) Chosen: 4a adds slice 2's primitive files at the same paths, with slice 2's content plus additions only.**
  - Git reports add/add conflicts in those files.
  - The resolution is always "take 4a's version": it's a superset, as long as slice 2 hasn't changed the file since it was copied. Each extended copy starts with a one-line comment naming its source, so the reviewer can diff it. The byte-for-byte copy (`simulated-fault.ts`) has no comment, so it stays identical.
  - Widening `ServiceName` must not break slice 2's own code. Slice 2 passes two-key seeds, for example `{ credit_bureau: 'normal', kyc_aml: 'normal' }`, in `simulated-services.module.ts`, `simulated-services.spec.ts` and `simulated-services.scenarios.spec.ts`. So 4a changes `FaultModes` to `Readonly<Partial<Record<ServiceName, FaultMode>>>`, and the constructor merges the seed over all-normal defaults. Every two-key seed of slice 2's then still type-checks unchanged.

| File | 4a content | Rebase resolution |
|---|---|---|
| `packages/contracts/src/service-unavailable.error.ts` | Slice 2's file; `ServiceName` gains `'core_banking' \| 'disbursement'` | Take 4a's. |
| `apps/api/src/adapters/simulated-fault.ts` | (Planned before the rebase; superseded by the 13.1 row below.) Slice 2's file, byte for byte. Its `applyFaultMode` falls through for any mode other than outage and timeout, so `timeout_after_commit` passes the pre-work check unchanged. | Identical: no conflict. |
| `apps/api/src/adapters/simulated-service-faults.ts` | Slice 2's file, plus `CORE_BANKING_FAULT_MODES = [...FAULT_MODES, 'timeout_after_commit']`. `FaultMode` widens to include it. `FaultModes` becomes a `Partial` record, merged over all-normal defaults for the four services. `setMode` refuses `timeout_after_commit` for any service but `core_banking`. | Take 4a's, then run `typecheck` to confirm slice 2's two-key seeds still compile. |
| `apps/api/src/adapters/simulated-fault.ts` | Edited after the code review (task 13.1): it exports the abort wait and a mode-taking `applyCapturedFaultMode`, and `applyFaultMode` delegates to it, so 4a's copies in `core-sim/` are removed. Slice 2's callers behave exactly as before. | Slice 2 is merged; plain edit on main. |
| `packages/contracts/src/abort-reason.ts` and its spec | Added after the first database run (task 11.6): an error from another realm counts as an error, so the caller's `TimeoutError` comes back as-is. Slice 2's callers get the same reason they did in production; only the Jest run changes. | Slice 2 is merged; plain edit on main. |
| `packages/contracts/src/index.ts` | Main's `export {}` replaced by the 4a exports | Keep both export lists. |
| `apps/api/package.json`, `pnpm-lock.yaml` | The contracts `workspace:*` link, the same line slice 2 adds | Identical hunk; if the lockfile still conflicts, run `pnpm install` and check the diff shows only workspace links. |
| `packages/base/src/migrations/index.ts` | One import and one array entry | Keep both, in timestamp order. |
| `apps/api/src/config/app-config.ts` | `simulatedCore: { coreBankingMode, disbursementMode }` and slice 2's `enumeration()` reader copied verbatim | Keep both config sections and one copy of `enumeration()`. |
| `apps/api/src/app.module.ts` | Imports `SimulatedCoreModule`; entity list `[...ENTITIES, ...CORE_SIM_ENTITIES]`; before the rebase, built its own `SimulatedServiceFaults` | Keep both module imports, and make both modules share the one faults instance (D7). Done at the rebase. |
| `.env.example`, `compose.yaml` | `SIM_CORE_BANKING_MODE`, `SIM_DISBURSEMENT_MODE` | Keep both blocks. |
| `README.md` | One link line to `docs/simulated-core.md`. The "external services … do not exist yet" and "Not built yet: … booking and disbursement" bullets are left alone here, because slice 2 changes the same lines. | Keep both, and rewrite those two bullets once for both slices: the bureau, KYC/AML, core banking and disbursement simulators exist; booking and disbursement flows wait for 4b. |
| `BACKLOG.md`, `docs/product/decisions.md`, `docs/adr/001-exact-money-and-rounding.md` | The 4a/4b slice line, AIM-7/AIM-8 "Change:" lines, the split entry, the dated interest-rounding amendment at the end of ADR-001 (D3) | Slice 2 edits other lines (its own "Change:" lines and entries). Keep both; the decisions.md entries stay newest first. |

Nothing else of slice 2's is touched: no files under `packages/base/src/applications`, `application-lifecycle`, `decisioning` or `scorecards`, no `credit-bureau` or `kyc-aml` adapters, no `simulated-services.module.ts`, no `packages/core/src/api/problem-codes.ts`, no `packages/base/src/database/database-config.ts`, and no `packages/base/src/testing/test-database.ts`. The core entities are registered in `app.module.ts` rather than in base's `ENTITIES` (D5) so that `database-config.ts` stays untouched.

**Specs after both are archived.** Slice 2's `simulated-services` spec says each simulated service has the modes normal, outage or timeout, and refuses any other mode at start-up. That wording was written for the bureau and KYC/AML. Core banking's `timeout_after_commit` lives in this change's own `simulated-core-banking` spec. Whichever change is archived second adds a MODIFIED delta to `simulated-services`, limiting that requirement to the credit bureau and KYC/AML, so the two main specs don't contradict each other.

**Rebase onto slice 2 (2026-11-28).** Slice 2 was committed and archived first, so 4a was moved onto `feat/AIM-2-3-application-and-decision` and ran the table above as its checklist:
- The three primitives are now slice 2's committed files with 4a's additions only. The source-comment lines are gone, because nothing is a copy any more. `simulated-fault.ts` was slice 2's, unchanged, at the rebase; it imports `abortReason` from contracts (slice 2 moved it there). Task 13.1 later made it the one home of the abort wait and the fault-mode step (D1 table).
- `app.module.ts` and the one faults instance: `SimulatedServicesModule.forRoot` gets all four modes from config, and `SimulatedCoreModule.register({ servicePorts })` imports that module for its `SimulatedServiceFaults`. This is the pattern slice 2's `SubmitApplicationModule.register` uses. `simulated-services.module.ts` itself is unchanged.
- `app-config.ts` keeps both config sections and one `enumeration()`. The contracts index keeps both export lists. `.env.example`, `compose.yaml` and the README bullet are merged as the table says. `apps/api/package.json` was identical, so slice 2's lockfile stands.
- `packages/base/src/migrations/index.ts` still needs 4a's one import and array entry after slice 2's two migrations. The repository's guard hook blocks agents from that file, so the human adds them.
- The spec line above is done: this change carries the `simulated-services` MODIFIED delta.

**Rebase onto main (2026-11-28).** Slice 2 merged to main (PR #3) with its commits rebased and one test-timeout commit added. Against the tree 4a had been built on, main changed ten files: AGENTS.md, BACKLOG.md, the new architecture docs and solutions-architect agent, the evidence log and three of slice 2's e2e test files. Only BACKLOG.md overlapped with 4a, and its three-way merge was clean. None of the files in the table above changed, so the D1 resolutions stand as done.

### D2. Where the schedule calculation lives

- **Placement:** `apps/api/src/adapters/core-banking/schedule/` holds pure functions: no Nest, no TypeORM, no I/O, no clock.
  - `calculateSchedule({ principal, monthlyAddOnRatePercent, processingFeeRatePercent, tenorMonths, valueDate })` returns `{ interest, totalOfPayments, processingFee, maturityDate, lines[] }`.
  - `checkReconciliation(schedule)` throws `ScheduleNotReconciledError` with the part that fails.
  - `addMonthsClamped(date, k)` works on `YYYY-MM-DD` strings in UTC, so the host's timezone can't shift a date.
- **Why inside the adapter:** ADR-001 R7 says the core computes the schedule, so placing it inside the core simulator keeps lending from computing its own. Putting it in `packages/core` was considered and rejected, because it would invite lending modules to compute schedules. Slice 3's offer (AIM-6) and a later disclosure (AIM-11) get their figures from the port's `quote` (D9); they never import the function.
- **Arithmetic:** only `MoneyDecimal`, `toDecimal`, `roundToCentavo` and `formatAmount` from `@whitebank-lending-mvp/core` (R2). The module never imports `decimal.js`. Lines are built from `k = 1..n−1` plus the remainder line. Reconciliation runs on every calculation (R6), even though the construction makes it hold, so a future change to the method can't pass silently.

### D3. Interest that isn't a whole number of centavos (ADR-001 gap)

- **The gap:** R4 says interest is "kept exact", and R1 stores it as `numeric(15,2)`. With principal in centavos and a one-decimal percent rate, interest can have three or more decimals. For example, 120001.00 × 1.6% × 36 = 69120.576. That's reachable even with whole-peso amounts.
- **Options considered:**
  - Keep the extra decimals: the total and last instalment would then carry fractions of a centavo, which `numeric(15,2)` can't store.
  - Refuse the booking: that blocks valid amounts.
  - **Chosen: round interest half-up to the centavo before the total is formed,** the same rule as R5 and R8.
- **Recorded:** the product owner chose this rule (task 2.1, done before any code). It was first written into R4 in place. After the architecture review (G-6), R4 is back to its accepted wording, and the rule is a dated "Amendments" section at the end of ADR-001, with the ₱20,001.25 rounding example (task 12.1). An accepted ADR's numbered rules then stay as they were accepted, and the amendment shows when and why the rule was added. The repayment-schedule spec cites R4 and the amendment.
- **Negative parts:** the last interest part is about I/n − (n−1)·e. Here e is the difference between the rounding errors of the instalment and the principal part, at most one centavo. So the last part can go negative only when interest ÷ tenor is under (n−1) centavos, about ₱0.35 at 36 months. Personal loan v1 (minimum ₱20,000, at least 1.2% a month) gives at least ₱240 a month, so it can't get there. The check refuses it anyway, and a `CHECK (interest_part >= 0)` backs it up in the database.
- **Upper bound:** the principal is capped at ₱1,000,000,000.00. At the worst rate and tenor (100% × 360) the total is still well inside `numeric(15,2)`, so oversized input is refused as `INVALID_REQUEST` instead of failing as a database overflow.

### D4. Ports and their types (packages/contracts)

Contracts stays free of frameworks and money libraries. Amounts and rates are decimal strings, as at the API boundary (R3). The adapter parses them with `toDecimal`.

```ts
// core-banking.port.ts
export const CORE_BANKING_PORT = Symbol('CORE_BANKING_PORT');
export interface CreateLoanAccountRequest {
  tenantId: string; idempotencyKey: string;            // UUIDs
  externalReference: string; borrowerReference: string; // opaque to the core, 1-64 chars
  principal: string; tenorMonths: number;
  monthlyAddOnRatePercent: string; processingFeeRatePercent: string;
}
export interface ScheduleLine { instalmentNumber: number; dueDate: string; instalment: string; principalPart: string; interestPart: string }
export interface LoanAccount extends SimulatedResult {           // simulated: true, provider, reference
  accountNumber: string; externalReference: string; borrowerReference: string;
  principal: string; tenorMonths: number; monthlyAddOnRatePercent: string; processingFeeRatePercent: string;
  interest: string; totalOfPayments: string; processingFee: string;
  valueDate: string; maturityDate: string; createdAt: string; schedule: ScheduleLine[];
}
export interface LoanQuoteRequest {                              // D9: terms only, no tenant, key or references
  principal: string; tenorMonths: number; monthlyAddOnRatePercent: string; processingFeeRatePercent: string;
}
export interface LoanQuote extends SimulatedResult {             // reference = quote reference, "SIM-QT-" + 16 hex
  principal: string; tenorMonths: number; monthlyAddOnRatePercent: string; processingFeeRatePercent: string;
  interest: string; totalOfPayments: string; processingFee: string;
  valueDate: string; maturityDate: string; schedule: ScheduleLine[];
}
export interface CoreBankingPort {
  quote(request: LoanQuoteRequest, options?: PortCallOptions): Promise<LoanQuote>;
  createLoanAccount(request: CreateLoanAccountRequest, options?: PortCallOptions): Promise<LoanAccount>;
  findLoanAccount(query: { tenantId: string; accountNumber: string }, options?: PortCallOptions): Promise<LoanAccount | null>;
  // named find… because it returns null (code standards: get… throws); a missing or malformed
  // accountNumber returns null and never reaches the query (TypeORM drops undefined filters)
}

// disbursement.port.ts
export const DISBURSEMENT_PORT = Symbol('DISBURSEMENT_PORT');
export interface DisburseRequest { tenantId: string; idempotencyKey: string; accountNumber: string; amount: string }
export interface Disbursement extends SimulatedResult { reference: string; accountNumber: string; amount: string; disbursedAt: string }
export interface DisbursementPort { disburse(request: DisburseRequest, options?: PortCallOptions): Promise<Disbursement> }

// service-rejected.error.ts
export type ServiceRejectionCode = 'INVALID_REQUEST' | 'IDEMPOTENCY_KEY_REUSED' | 'ALREADY_BOOKED' | 'ACCOUNT_NOT_FOUND' | 'ALREADY_DISBURSED';
export class ServiceRejectedError extends Error {
  constructor(readonly service: ServiceName, readonly code: ServiceRejectionCode,
              readonly details: { fields?: string[]; existingReference?: string } = {}) { … }
}
```

- `SimulatedResult` (`simulated: true`, `provider`, `reference`) is declared in `service-rejected.error.ts`'s sibling `simulated-result.ts`, a new file. Slice 2's result types repeat the three fields inline. 4b may make them extend it; that's optional and not a conflict.
- **A schedule that fails reconciliation** is reachable from extreme terms that pass the input rules. Principal 1.00 over 36 months rounds each principal part to 0.03 and leaves -0.05 on the last; a near-zero rate over a long tenor does the same to the last interest part. Personal loan v1's limits can't reach it, but a caller can send such terms. So the adapter maps `ScheduleNotReconciledError` to `ServiceRejectedError(INVALID_REQUEST, fields: ['schedule'])` and stores nothing. The pure calculation still throws its own error, so the reconciliation check stays visible in the schedule tests.
- **"Rejected" vs "unavailable":**
  - Rejected means the service answered no, so retrying won't help.
  - Unavailable means it didn't answer, so retrying with the same key is safe.

  4b maps the two differently: BOOKING_FAILED versus an exception to retry.

### D5. The `core_sim` schema (one migration in packages/base)

`packages/base/src/migrations/1796083200000-AddCoreSimSchema.ts`. The timestamp is later than slice 2's `1795910400000`. Order doesn't matter between the two, since they share no objects; this just keeps the list sorted.

| Table | Columns and constraints |
|---|---|
| `core_sim.loan_accounts` | `id uuid PK`, `account_number text UNIQUE DEFAULT 'SIM-LA-' \|\| lpad(nextval('core_sim.loan_account_number_seq')::text, 6, '0')`, `tenant_id uuid`, `idempotency_key uuid`, `external_reference text CHECK (length 1–64)`, `borrower_reference text CHECK (length 1–64)`, `principal numeric(15,2) CHECK > 0`, `tenor_months int CHECK 1–360`, `monthly_add_on_rate numeric(7,4) CHECK 0–100`, `processing_fee_rate numeric(7,4) CHECK 0–100`, `interest`, `total_of_payments`, `processing_fee numeric(15,2) CHECK >= 0`, `CHECK (total_of_payments = principal + interest)`, `value_date date`, `maturity_date date`, `created_at timestamptz`. `UNIQUE (tenant_id, idempotency_key)`, `UNIQUE (tenant_id, external_reference)`. |
| `core_sim.schedule_lines` | `loan_account_id uuid REFERENCES core_sim.loan_accounts`, `instalment_number int CHECK >= 1`, `due_date date`, `instalment`, `principal_part`, `interest_part numeric(15,2)`, each `CHECK >= 0`, `CHECK (instalment = principal_part + interest_part)`, `PRIMARY KEY (loan_account_id, instalment_number)`. |
| `core_sim.disbursements` | `id uuid PK`, `reference text UNIQUE DEFAULT 'SIM-DB-' \|\| lpad(nextval('core_sim.disbursement_reference_seq')::text, 6, '0')`, `tenant_id uuid`, `idempotency_key uuid`, `loan_account_id uuid REFERENCES core_sim.loan_accounts`, `amount numeric(15,2) CHECK > 0`, `disbursed_at timestamptz`. `UNIQUE (tenant_id, idempotency_key)`, `UNIQUE (loan_account_id)`. Index on `loan_account_id` comes from the unique constraint. |
| `core_sim.processed_keys` | `service text CHECK IN ('core_banking','disbursement')`, `tenant_id uuid`, `idempotency_key uuid`, `request_fingerprint text CHECK (length = 64)`, `resource_reference text`, `processed_at timestamptz`. `PRIMARY KEY (service, tenant_id, idempotency_key)`. |

- **Added after review:**
  - **Tenant tie:** `loan_accounts` has `UNIQUE (id, tenant_id)`, and `disbursements` references `(loan_account_id, tenant_id)`, so a disbursement can't carry another tenant's id.
  - **Amount check:** a `BEFORE INSERT` trigger on `disbursements` refuses an amount above the account's principal, so even a direct INSERT by `whitebank_app` can't break that rule.
  - **Sequence limits:** both sequences have `MAXVALUE 999999`, so the six-digit `lpad` can never truncate into a duplicate reference; the 1,000,000th number fails loudly instead.
- **No foreign keys to lending tables.** `tenant_id` and the external reference are opaque values, the way a real core would hold the bank's own identifiers. Sums across schedule lines (R6) are checked in the adapter before insert; a deferred constraint trigger was judged not worth the complexity.
- **Triggers:** `forbid_update_delete()` (from the initial migration) `BEFORE UPDATE OR DELETE` on all four tables.
- **Grants:** `GRANT USAGE ON SCHEMA core_sim`, `SELECT, INSERT` on the four tables, and `USAGE` on the two sequences, all to `whitebank_app`. No UPDATE, DELETE or TRUNCATE. The guard that creates the role if it's missing follows the GrantAppRoleReadAccess migration.
- **`down`:** `DROP SCHEMA core_sim CASCADE`.
- **Entities** live with the adapters: `apps/api/src/adapters/core-banking/loan-account.entity.ts`, `schedule-line.entity.ts`, `disbursement/disbursement.entity.ts` and `core-sim/processed-key.entity.ts`, each `@Entity({ schema: 'core_sim', name: … })` with `numericTransformer(2|4)`. `CORE_SIM_ENTITIES` is exported from `core-sim/`, and AppModule passes `entities: [...ENTITIES, ...CORE_SIM_ENTITIES]` (D1). The migration CLI doesn't need them.

### D6. Idempotency: ledger, fingerprint, races and the after-commit timeout

Every call to `createLoanAccount` and `disburse` runs these steps in order:

```
1 applyFaultMode(faults, service, options)        -- outage: throw; timeout: wait for abort
2 validate -> ServiceRejectedError(INVALID_REQUEST, fields)
3 fingerprint = sha256(canonical JSON of the request without tenantId/idempotencyKey,
                       amounts normalised with formatAmount, rates to 4 places)
4 DataSource.transaction:
    a  SELECT processed_keys WHERE (service, tenant, key)
         found + same fingerprint -> load and return the stored resource (replay)
         found + other fingerprint -> IDEMPOTENCY_KEY_REUSED
    b  business uniqueness pre-check (external_reference / loan_account_id)
         -> ALREADY_BOOKED / ALREADY_DISBURSED with the existing reference
       (disburse also loads the account by tenant + number: ACCOUNT_NOT_FOUND, amount <= principal;
        accounts are immutable, so no row lock is needed)
    c  core banking: calculateSchedule + checkReconciliation; value date = Clock in Asia/Manila
    d  INSERT resource (+ schedule lines) and the processed_keys row
5 on unique violation (23505) from step 4: roll back, run step 4a/4b once more read-only
     -> same key: replay;  other key, same case/account: ALREADY_BOOKED / ALREADY_DISBURSED
6 core banking only: if mode == timeout_after_commit -> wait for abort (the commit stands)
7 return the result
```

- **Two protections:** the ledger and the resource's own unique keys protect each other.
  - The ledger records "this key was processed, with this request" for both services, which AIM-9's screen can show.
  - The unique keys on the resource stop a duplicate even if the ledger logic is wrong.
- **Fingerprint:** SHA-256 from `node:crypto`.
- **Races:** the step-5 re-read is what makes the concurrent scenarios pass without serializable isolation. Both racers insert; the loser gets 23505 and replays the winner's row.
- **`timeout_after_commit`** waits after the transaction commits, so the caller's abort can't roll it back. A retry while the mode is still `timeout_after_commit` also hangs, because the mode applies to every call. The scenario sets the mode back to `normal` first, as AIM-9's demo will.
- **A deadline that has already passed (added at review):** in every mode, the create and disburse calls check the caller's signal when they start, before the fault mode is applied. An already-late call therefore reports the deadline even in `outage`, and that's the check the spec's "deadline already passed" scenarios need. They check again just before the transaction, which catches an abort raised after the call started but before any write, for example in the await of the fault-mode step. Today that await settles at once in `normal`; it would matter once AIM-9 reads the mode asynchronously. A unit test covers each check. If the signal has fired, the call rejects with its reason and stores nothing. The fault helpers in `simulated-fault.ts` behave as before for the bureau and KYC/AML. The checks don't cover a deadline that passes while the transaction waits on a racing row's lock, because that wait happens inside the transaction. A deadline that fires after the transaction has started can still commit, as in any real core. That's why 4b must treat a core or disbursement timeout as "outcome unknown: retry with the same key", never as "failed" (the D4 rule for unavailable).
- **References (added at review):** account numbers and external and borrower references must be 1 to 64 visible ASCII characters. A NUL would otherwise reach Postgres, which refuses it with a non-unique-violation error, turning a bad input into an unhandled failure.
- **No Asia/Manila library needed:** `Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' })` gives the value date.

### D7. Fault switch and configuration

- **Config:** `apps/api/src/config/app-config.ts` gains `simulatedCore: { coreBankingMode, disbursementMode }`.
  - `SIM_CORE_BANKING_MODE` is checked against `CORE_BANKING_FAULT_MODES`, `SIM_DISBURSEMENT_MODE` against `FAULT_MODES`, both with default `normal`.
  - The check uses slice 2's `enumeration()` reader, and errors name the variable, never the value.
  - `SIM_SERVICE_TIMEOUT_MS` is not used here: the deadline belongs to the caller (Non-Goals). 4b's booking caller may reuse it.
- **One faults instance:** slice 2's `SimulatedServicesModule.forRoot` creates the single `SimulatedServiceFaults` from all four configured modes. `SimulatedCoreModule.register({ servicePorts })` imports that module and provides `CORE_BANKING_PORT` and `DISBURSEMENT_PORT`, which inject the shared instance. This follows slice 2's `SubmitApplicationModule.register` pattern, so there's one switch and slice 2's module is unchanged. (Before the rebase, AppModule built the instance and passed it in; D1 records the change.)
  - Rejected alternative: each module creates its own instance. Two instances would hold separate states, and a test's `setMode` could silently miss.
- **Test hook:** e2e tests get `SimulatedServiceFaults` from the Nest container and call `setMode`, as in slice 2.

### D8. Testing and the parallel worktree

| Layer | Where | What |
|---|---|---|
| Schedule (pure) | Jest unit, `apps/api/src/adapters/core-banking/schedule/*.spec.ts` | ADR-001 worked example line by line, the half-up cases, fee, input refusals, due dates, reconciliation refusals, and a property-style loop over every v1 grade × tenor 6–36 × a few principals asserting R6. |
| Port types | `packages/contracts` type test | A result without `simulated: true` doesn't compile. |
| Migration | Jest DB test, `packages/base/src/migrations/core-sim-schema.db.spec.ts` | Unique keys, CHECKs, update and delete refused for the owner, `whitebank_app` refused DELETE, UPDATE and TRUNCATE, sequences usable. |
| Adapters | Jest e2e, `apps/api/test/simulated-core-banking.e2e-spec.ts`, `simulated-disbursement.e2e-spec.ts` | Every spec scenario through the Nest container and real Postgres. Races with `Promise.all`, timeouts with `AbortSignal.timeout(200)`, config refusal via `loadAppConfig`. |

- **Database cleanup:** a new `apps/api/test/support/core-sim.ts` truncates `core_sim` tables with the owner login between tests (TRUNCATE skips the row triggers). Base's `test-database.ts` stays untouched.
- **Test databases in this worktree:** the API uses `whitebank_test_4a`; base uses `whitebank_test_base_4a`. Both are created on first run by the existing `prepareTestDatabase`.
  - Base's script reads `TEST_DB_NAME` with a fallback. A single exported `TEST_DB_NAME` would give both packages the same database, and their tests would collide when run in parallel. So each package runs with its own variable, and no `package.json` changes.
- **No second Postgres:** the worktree uses the Postgres container the main checkout's Compose already runs (port 5433). Running `docker compose up` from the worktree directory would start a second project on the same port.

### D9. A read-only quote on the core (architecture G-1)

P2 and architecture §4 make the core the source of every figure that will be booked, and §8 has the offer take its figures from a core quote. So `CoreBankingPort` gains `quote(request)`.

- **Same calculation:** the quote calls the `calculateSchedule` that `createLoanAccount` uses, with the value date taken the same way (`Clock`, Asia/Manila). The same terms on the same day give exactly the same interest, total, fee, dates and lines as the account booked from them. No second schedule code exists to drift.
- **No writes:** the quote opens no transaction and touches no table, including the key ledger. It needs no idempotency key, because repeating it has no effect. Its request has no tenant or references either: it reads no tenant data, and slice 3 keeps the offer's own tenant and case.
- **Reference:** every port result carries a reference (§4). A quote has no stored record, so its reference is derived: "SIM-QT-" plus the first 16 hex characters of a SHA-256 over the canonical terms (normalised as in the create fingerprint, D6) and the value date. The same terms on the same day give the same reference, so slice 3 can store it with the offer and 4b can see which quote a booking matches. It's a label, not a key: nothing looks it up.
- **Validation:** the schedule-input part of the create checks (principal, tenor, rates). A bad term gives `INVALID_REQUEST` naming it, and terms that won't reconcile give `schedule`, exactly as for create (D4).
- **Fault modes:** the quote reads the mode once, at the start, like the other calls. `outage` fails at once, and `timeout` waits for the caller's abort. `timeout_after_commit` has nothing to commit, so it behaves as `timeout`, the same rule as `findLoanAccount`.
- **Rejected alternatives:**
  - Lending imports `calculateSchedule`: this breaks R7 and P2, which D2 already avoids.
  - A stored quote with an id: it would need a table, a ledger and expiry rules that slice 3 hasn't decided. A derived reference is enough for now.
- **Order of steps:** 1 read the mode and apply it; 2 validate; 3 value date from the clock; 4 calculate (reconciliation included); 5 build the labelled result.

## Risks / Trade-offs

- **[Risk, resolved at the rebase] Slice 2 changed a copied primitive before 4a moved onto it.** → It had: `simulated-fault.ts` now imports `abortReason` from contracts. 4a took slice 2's committed files and re-applied its additions (D1, "Rebase onto slice 2").
- **[Risk, resolved at the rebase] Two copies of `enumeration()` after the merge.** → The three-way merge did produce two; one was removed and the typecheck confirms it.
- **[Risk, resolved] 4a's PR depended on slice 2's.** → Slice 2 merged; 4a was rebased onto main and its PR targets main.
- **[Risk] This change adds a rule to an accepted ADR (D3).** → It's a product owner decision, recorded before any code (task 2.1), as a dated amendment rather than an in-place edit of R4 (G-6, task 12.1). The spec and the tests cite it.
- **[Risk] A quote and the booking made from it differ if the day changes.** The value date is the booking date, so a quote from yesterday has different due dates. → The quote returns its value date. The quote and the account match exactly only on the same day, and slice 3 or 4b decides how to treat an offer from an earlier day; the comparison is G-21's records-agree check.
- **[Trade-off] Entities live in apps/api, not packages/base.** This departs from AGENTS.md's "entities in packages/base/<feature>". It keeps the simulated core outside the lending modules (§5) and keeps `database-config.ts` out of the conflict list. The migration still sits in base, where every migration lives.
- **[Trade-off] Rejection codes aren't problem codes yet.** 4b decides how each maps to HTTP when it adds endpoints.
- **[Risk] A timeout-mode call without an abort signal never settles.** `PortCallOptions.signal` is optional, as in slice 2. → 4b's caller always passes a deadline signal (slice 2's ServiceCaller pattern). The security review suggested giving 4a's two new ports their own options type with a required signal now. That's deferred to 4b on purpose. 4a has no caller, and every port shares slice 2's `PortCallOptions` today. Requiring the signal is one decision for all ports, best made when 4b adds the caller and can change them together.
- **[Accepted] R6 is checked in the adapter, not by a database constraint across lines.** A stray INSERT by `whitebank_app` could add an extra schedule line. Each line's own CHECKs and the append-only triggers still hold, and a deferred cross-row trigger was judged not worth the complexity for a simulator.
- **[Risk] The fault mode could change during a call once AIM-9 adds a live control.** → The adapters read the mode once, when the call starts, and that mode governs the whole call.
- **[Risk] The in-memory fault mode resets on restart.** → The same accepted trade-off as slice 2's D6. AIM-9 decides on persistence.

## Carried to slice 4b from the reviews

- Pass the application id as `externalReference`. The core prevents double booking only through the tenant plus external reference unique key.
- `borrowerReference` is an opaque applicant id, never a name or government ID: the core stores it and returns it.
- `tenantId` comes from the server-side session, never from the request.
- The core takes the fee rate from the caller (0 to 100). ADR-001 R8's 2% is personal loan v1's rate, so the booking and quote callers must pass 2.0000 for that product (ADR-001 amendment, 2026-11-28, R8).
- Treat a core or disbursement timeout as "outcome unknown: retry with the same key" (D6).
- Decide whether the ports require an abort signal (Risks). 4b's proposal must close this: either make the signal required on both ports, or have the booking caller always pass a deadline and test that (architecture G-14). Note that 4a's ports also take `options?` as optional, where slice 2's ports require the `options` object. 4b aligns the two when it decides on the signal.
- `external_reference` is compared case-sensitively. Pass the application id exactly as Postgres returns it (lowercase), so one application can't get two accounts through different letter cases.
- Never log a raw database error from the core, or copy one into a decision record or case history: TypeORM's `QueryFailedError` carries the query parameters.
- `FaultMode` includes `timeout_after_commit` for every service at the type level. Only `assertModeAllowed` stops it at runtime. A separate core banking mode type would make the wrong state unrepresentable; 4b or AIM-9 decides.
- G-16: add a lint or review rule that lending modules never import `core_sim` entities, once lending first calls the ports.

## Migration Plan

1. Running `prepare-database` (or `docker compose up` from the main checkout once merged) applies `AddCoreSimSchema` after the existing migrations. The lending tables are unchanged.
2. Rollback: revert the migration (`DROP SCHEMA core_sim CASCADE`). Nothing on the lending side references it in this slice.

## Assumptions to carry to the design notes

These are numbered within the slice, because A-numbers overlap across documents (architecture G-20). The design notes (AIM-21) assign the final numbers.

- **4a-1:** Interest that isn't a whole number of centavos is rounded half-up before the total is formed (D3, ADR-001's 2026-11-28 amendment).
- **4a-2:** The value date is the booking date in Asia/Manila. Instalments fall due monthly on the same day of the month, clamped to the month's end. There's no business-day adjustment and no grace period.
- **4a-3:** The simulated core allows one loan account per external reference and one disbursement per account. Partial or split disbursements aren't supported.
- **4a-4:** The disbursement service pays the amount it is given, up to the principal. Net or gross (A-2) is decided by the lending side in 4b.
- **4a-5:** The core's records live in a separate `core_sim` schema in the same database, with no foreign keys to lending tables. A real core would be a separate system; the same database is a demo simplification.

## Open Questions

None that change the specs or tasks. Two A-items stay with 4b: A-2 (net or gross) and A-18 (who triggers disbursement). One architecture gap stays with a later slice:
- **G-24, the disbursement destination:** the port pays against the loan account and names no destination. 4b records the assumption, or adds a destination reference to the port.
