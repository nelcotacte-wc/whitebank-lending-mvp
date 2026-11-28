# Tasks: AIM-7 + AIM-8 (slice 4a) Simulated core banking and disbursement

**Dependencies:** none are added. The internal link `"@whitebank-lending-mvp/contracts": "workspace:*"` in `apps/api` was planned here and now comes from slice 2. If a task finds it needs anything else, stop and ask the product owner.

**Base branch:** `main`, with slice 2 merged (PR #3). Groups 1–10 were built from main with slice 2's primitives copied, rebased onto slice 2's branch (task 11.3, design D1), then onto main once slice 2 merged (task 11.5).

**Slice 2 boundary (design D1):**
- Don't create or edit anything under `packages/base/src/applications`, `application-lifecycle`, `decisioning` or `scorecards`, in the `credit-bureau` or `kyc-aml` adapters, or in `simulated-services.module.ts`, `problem-codes.ts`, `database-config.ts`, `test-database.ts` or `app-config.spec.ts`.
- Slice 2's files are edited only as D1's table says.

**Commands in this worktree.** These are the full test run; never a bare `pnpm test`:
- Build first: `pnpm turbo run build`.
- Base package: `TEST_DB_NAME=whitebank_test_base_4a pnpm --filter @whitebank-lending-mvp/base test`.
- API: `TEST_DB_NAME=whitebank_test_4a pnpm --filter @whitebank-lending-mvp/api test`. One spec file: `TEST_DB_NAME=whitebank_test_4a pnpm --filter @whitebank-lending-mvp/api exec jest <path>`.
- Everything else: `pnpm turbo run test --filter='!@whitebank-lending-mvp/base' --filter='!@whitebank-lending-mvp/api'`.
- Postgres is the container the main checkout's Compose runs, on port 5433. Don't run `docker compose up` from the worktree.

**Testing rhythm:**
- After each code group (3–8): run `typecheck` and `lint` for the changed packages, plus that package's unit tests for the group's own code only.
- After group 8: the qa-tester writes the scenario tests once, from the specs only (group 9).
- Then the full test run until it's green (group 11).

**Scenario references** use the spec folder and scenario name, for example repayment-schedule › "ADR-001 worked example".

**Commits:** the human makes every commit, one per layer, each with one ticket key:
- `[AIM-7]`: the decision records (group 2), groups 3–7 (contracts and primitives, schedule, migration, fault switch and config, core banking adapter) and the AIM-7 docs.
- `[AIM-8]`: the disbursement parts of groups 3 and 8.

## 1. Worktree set-up [implementer]

- [x] 1.1 Run `pnpm install --frozen-lockfile` in the worktree. Verify: it finishes without changing any tracked file (`git status` shows only this change's `openspec/` folder), and `pnpm turbo run build` passes.
- [x] 1.2 Run the base and API suites once against the new `_4a` databases, as the baseline. Verify: both pass on unchanged main code, and `SELECT datname FROM pg_database` shows `whitebank_test_4a` and `whitebank_test_base_4a`, created by `prepareTestDatabase`.

## 2. Decisions recorded before code [documenter, product-analyst]

- [x] 2.1 [documenter] Clarify ADR-001 R4 with the product owner's interest-rounding rule (design D3): "When the exact interest is not a whole number of centavos, it is rounded half-up to the centavo before the total of payments is formed." Add the ₱20,001.25 / 6 / grade B rounding example and the "R4 clarified (2026-11-28)" status (moved to a dated amendment by 12.1). Verify: the worked example is unchanged, and repayment-schedule › "Interest that is not a whole number of centavos rounds half-up" quotes the same numbers (1680.105 → 1680.11, total 21681.36).
- [x] 2.2 [product-analyst] Record the product owner's 4a/4b split: a decisions.md entry in the file's format, the BACKLOG.md slice list (line 7) showing 4a and 4b, and AIM-7's and AIM-8's "Change:" lines naming this change. Verify: the entry follows the existing format, and both BACKLOG lines name `aim-7-8-simulated-core-and-disbursement`.

## 3. Contracts: ports, results and errors [backend-dev]

- [x] 3.1 Add `packages/contracts/src/service-unavailable.error.ts`, copied from slice 2's file, with a first-line comment naming the source. Extend only `ServiceName` with `'core_banking' | 'disbursement'` (design D1). Verify: `diff` against slice 2's file shows only the comment and that union line. (Superseded by 11.3: now slice 2's committed file with only the union line changed.)
- [x] 3.2 Add `simulated-result.ts` (`SimulatedResult`: `simulated: true`, `provider`, `reference`) and `service-rejected.error.ts` (`ServiceRejectionCode`, `ServiceRejectedError` with `service`, `code`, `details`), per design D4. Verify: a contracts unit test builds each code and reads back `service`, `code` and `details`.
- [x] 3.3 Add `core-banking.port.ts`: `CORE_BANKING_PORT`, `CreateLoanAccountRequest`, `ScheduleLine`, `LoanAccount`, `CoreBankingPort` (design D4). Verify: a type test shows a `LoanAccount` without `simulated: true` doesn't compile.
- [x] 3.4 Add `disbursement.port.ts`: `DISBURSEMENT_PORT`, `DisburseRequest`, `Disbursement`, `DisbursementPort`. Verify: the same type test for `Disbursement`.
- [x] 3.5 Export the new files from `packages/contracts/src/index.ts`. Add `"@whitebank-lending-mvp/contracts": "workspace:*"` to `apps/api/package.json` and run `pnpm install`. Verify: `pnpm --filter @whitebank-lending-mvp/contracts build typecheck lint test` pass, and `git diff pnpm-lock.yaml` shows only the workspace link.

## 4. Repayment schedule calculation [backend-dev]

- [x] 4.1 Add `apps/api/src/adapters/core-banking/schedule/calculate-schedule.ts` (design D2, D3), using only the core money helper.
  - It validates inputs, including the ₱1,000,000,000.00 principal cap and tenor 1–360, and refuses with the names of the invalid inputs.
  - It computes interest (rounded half-up), total, fee, instalments, and principal and interest parts with the remainder on the last line.

  Verify: a unit test reproduces ADR-001's worked example line by line (interest 69120.00, 35 × 5253.33 + 5253.45, principal 35 × 3333.33 + 3333.45, interest parts 1920.00, fee 2400.00), and a grep finds no `decimal.js` import in the folder.
- [x] 4.2 Add `check-reconciliation.ts`: it refuses a schedule whose instalments, principal parts or interest parts don't sum to the total, principal or interest, or that has a negative part, naming the failing part. It runs inside `calculateSchedule` and throws `ScheduleNotReconciledError`, which is not a `ServiceRejectedError` (design D4). Verify: unit tests feed hand-built schedules one centavo short, and one with a part of -0.01.
- [x] 4.3 Add `due-dates.ts`: `addMonthsClamped` on `YYYY-MM-DD` strings, plus the maturity date. Verify: unit tests for 2026-12-15 and 2027-01-31 over 6 months, and a run with `TZ=America/Los_Angeles` gives the same dates.
- [x] 4.4 Add a unit test that loops every personal loan v1 grade rate (1.2–2.0%) × tenor 6–36 × principals 20000.00, 20000.03, 20001.25, 120001.00 and 500000.00, and asserts that each schedule reconciles with no negative part. Verify: `pnpm --filter @whitebank-lending-mvp/api typecheck lint` pass, and the schedule unit tests pass with `TEST_DB_NAME=whitebank_test_4a … exec jest src/adapters/core-banking/schedule`.

## 5. The core_sim schema [backend-dev]

- [x] 5.1 Add `packages/base/src/migrations/1796083200000-AddCoreSimSchema.ts` per design D5. It creates:
  - the schema, the two sequences and the four tables, with their CHECKs and unique keys;
  - `forbid_update_delete()` triggers on all four tables;
  - the `whitebank_app` grants: USAGE on the schema, SELECT and INSERT on the tables, USAGE on the sequences.

  `down` drops the schema. Add it to `MIGRATIONS` after the existing entries. The repository's guard hook blocks agents from `migrations/index.ts`, so the human adds that import and entry. Verify: migrations run up, down and up again on `whitebank_test_base_4a`.
- [x] 5.2 Add `packages/base/src/migrations/core-sim-schema.db.spec.ts`. Verify that:
  - a second account for the same tenant and key, or for the same external reference, is refused;
  - a second disbursement for the same account is refused;
  - `total_of_payments <> principal + interest` and a negative interest part are refused;
  - an update or delete is refused for the owner;
  - `whitebank_app` is refused UPDATE, DELETE and TRUNCATE but can SELECT and INSERT, and gets numbers from both sequences.

  Run with `pnpm --filter @whitebank-lending-mvp/base typecheck lint` and the base suite on `whitebank_test_base_4a`.

## 6. Fault switch and configuration [backend-dev]

- [x] 6.1 Add `apps/api/src/adapters/simulated-fault.ts`, a byte-for-byte copy of slice 2's file with no comment added, plus `simulated-service-faults.ts`, copied with a source comment and the additions in design D1:
  - `CORE_BANKING_FAULT_MODES`;
  - the widened `FaultMode`;
  - `FaultModes` as a `Partial` record merged over all-normal defaults;
  - `setMode` refusing `timeout_after_commit` except for `core_banking`.

  Verify: `diff` shows `simulated-fault.ts` identical and only those lines different in the other file. (Superseded by 11.3: after the rebase both are slice 2's committed files, with no source comment, and only the additions above.) A new unit test, `core-sim-faults.spec.ts`, covers the refusal, the defaults, and that a two-key seed `{ credit_bureau, kyc_aml }` compiles and leaves the other two services `normal`.
- [x] 6.2 In `apps/api/src/config/app-config.ts`, copy slice 2's `enumeration()` reader verbatim (superseded by 11.3: slice 2's own copy is used) and add `simulatedCore: { coreBankingMode, disbursementMode }`, read from `SIM_CORE_BANKING_MODE` (with `CORE_BANKING_FAULT_MODES`) and `SIM_DISBURSEMENT_MODE` (with `FAULT_MODES`), default `normal` (design D7). Verify: a new unit test, `simulated-core-config.spec.ts`, shows that:
  - unset values give `normal`;
  - each valid value is accepted;
  - `broken` and `SIM_DISBURSEMENT_MODE=timeout_after_commit` are refused with an error that names the variable but not the value.
- [x] 6.3 Add both variables to `.env.example` (with a comment listing the modes) and to the API service in `compose.yaml` as `${SIM_CORE_BANKING_MODE:-normal}` and `${SIM_DISBURSEMENT_MODE:-normal}`. Verify: `docker compose config` (run read-only from the worktree) shows both with default `normal`.

## 7. Simulated core banking adapter [backend-dev]

- [x] 7.1 Add the entities from design D5:
  - `core-banking/loan-account.entity.ts` and `schedule-line.entity.ts`;
  - `core-sim/processed-key.entity.ts`;
  - `CORE_SIM_ENTITIES` in `core-sim/index.ts`.

  Also add `core-sim/request-fingerprint.ts`: SHA-256 of canonical JSON, with amounts normalised via `formatAmount` and rates to four places. Verify: a unit test shows "120000" and "120000.00" give the same fingerprint, and a different principal gives a different one.
- [x] 7.2 Add `core-banking/simulated-core-banking.adapter.ts` implementing `createLoanAccount` per design D6:
  1. Apply the fault mode, then validate the request.
  2. Compute the fingerprint.
  3. In one transaction: replay or `IDEMPOTENCY_KEY_REUSED` from the ledger, then the `ALREADY_BOOKED` pre-check, then the schedule (with the value date from `CLOCK` in Asia/Manila), then insert the account, its lines and the ledger row.
  4. On a 23505 unique violation, re-read once.
  5. Then the after-commit wait for `timeout_after_commit`.

  `ScheduleInputError` and `ScheduleNotReconciledError` map to `INVALID_REQUEST` (the latter naming `schedule`, design D4) before anything is stored.

  Results carry `simulated: true`, provider "Simulated core banking" and the account number as reference. Verify: `pnpm --filter @whitebank-lending-mvp/api typecheck lint` pass.
- [x] 7.3 Add `findLoanAccount`: it applies the fault mode (`timeout_after_commit` behaves as `timeout`) and returns the account with its lines ordered by instalment number, or `null` for an unknown account or another tenant's. Verify: typecheck and lint pass.
- [x] 7.4 Add `core-sim/simulated-core.module.ts`: `SimulatedCoreModule.forRoot(faults)` provides `CORE_BANKING_PORT`, with `DISBURSEMENT_PORT` added in 8.2. Wire it in `app.module.ts`:
  - build one `SimulatedServiceFaults` from `config.simulatedCore`;
  - pass `entities: [...ENTITIES, ...CORE_SIM_ENTITIES]`;
  - import the module.

  Verify: the existing health e2e test passes on `whitebank_test_4a` (the API boots with the new module), and `CORE_BANKING_PORT` and `SimulatedServiceFaults` resolve from the test app's container. (Superseded by 11.3: the module is now `SimulatedCoreModule.register({ servicePorts })`, and slice 2's `SimulatedServicesModule` builds the one instance from all four modes.)

## 8. Simulated disbursement adapter [backend-dev]

- [x] 8.1 Add `disbursement/disbursement.entity.ts`, add it to `CORE_SIM_ENTITIES`, and add `disbursement/simulated-disbursement.adapter.ts` per design D6:
  - apply the fault mode, then validate the amount (positive, two places);
  - fingerprint the request;
  - in one transaction: replay or `IDEMPOTENCY_KEY_REUSED`, load the account by tenant and number (`ACCOUNT_NOT_FOUND`), check amount ≤ principal (`INVALID_REQUEST`), check for an existing disbursement (`ALREADY_DISBURSED`), then insert the disbursement and the ledger row;
  - on 23505, re-read once.

  Results carry `simulated: true`, provider "Simulated disbursement" and the reference. Verify: api typecheck and lint pass.
- [x] 8.2 Provide `DISBURSEMENT_PORT` from `SimulatedCoreModule`. Verify: the port resolves from the test app's container, and the health e2e test still passes.

## 9. Scenario tests from the specs [qa-tester]

- [x] 9.1 Write `apps/api/src/adapters/core-banking/schedule/repayment-schedule.scenarios.spec.ts` covering every repayment-schedule scenario. Verify: the file passes with `TEST_DB_NAME=whitebank_test_4a … exec jest <file>`.
- [x] 9.2 Write `apps/api/test/simulated-core-banking.e2e-spec.ts` covering every simulated-core-banking scenario. Add `apps/api/test/support/core-sim.ts` to truncate `core_sim` between tests with the owner login. Verify: it passes on `whitebank_test_4a`, including:
  - the concurrent-key and concurrent-reference races (`Promise.all`);
  - `timeout_after_commit` followed by a retry with the same key;
  - "Reads follow the fault mode";
  - "Late evening UTC is the next day in Manila", with `CLOCK` overridden in the test app to 2026-12-14T17:30:00Z;
  - "Nothing is half-stored", forced by a failing trigger the test adds on `core_sim.schedule_lines` with the owner login and drops afterwards;
  - the config refusals through `loadAppConfig`.
- [x] 9.3 Write `apps/api/test/simulated-disbursement.e2e-spec.ts` covering every simulated-disbursement scenario. Verify: it passes on `whitebank_test_4a`, including both races and the `timeout_after_commit` start-up refusal.
- [x] 9.4 Write `apps/api/src/adapters/core-sim-no-http-client.spec.ts` covering both "No route to a real provider" scenarios: no file under `core-banking/`, `disbursement/` or `core-sim/` imports `http`, `https`, `net`, `undici`, `axios` or `node-fetch`, or calls `fetch`. Verify: it passes, and fails when a `fetch(` line is added temporarily.
- [x] 9.5 Cover "Core records cannot be changed or deleted" and "Disbursement records cannot be changed or deleted" through the adapters' tables in 9.2 and 9.3; task 5.2 covers the database side. Verify: every scenario in the three specs is named in a test title (grep each scenario name).

## 10. Docs [documenter]

- [x] 10.1 Write `docs/simulated-core.md`:
  - what the simulated core and disbursement services do and don't do;
  - the `core_sim` schema;
  - the fault modes and their variables;
  - the idempotency rules, including the after-commit retry;
  - the slice's assumptions 4a-1 to 4a-5.

  Add one link line to `README.md`. Verify: every variable named in `.env.example` and `compose.yaml` appears in the doc, and the link resolves.

## 11. Integration checks [implementer]

- [x] 11.1 Run the full test run from the header (build, base, API, everything else), plus `pnpm turbo run typecheck lint`. Verify: all green, with no skipped or weakened test.
- [x] 11.2 Check the slice 2 seam (design D1): `git diff --name-only --diff-filter=M main` lists only files in D1's table, plus the decision records from group 2 (ADR-001, decisions.md, BACKLOG.md). `git diff --name-only main` lists nothing under the boundary paths in this file's header. Verify: paste both lists into the item's AI evidence entry.
- [x] 11.3 Rebase onto slice 2's branch and run D1's checklist: take slice 2's committed primitives and re-apply only 4a's additions; one shared `SimulatedServiceFaults` through `SimulatedCoreModule.register({ servicePorts })`; one `enumeration()`; `wait-for-abort.ts` uses contracts' `abortReason`; no lockfile edit. Verify: no conflict markers, `pnpm turbo run typecheck lint` green, the API unit tests (`jest src`) and the contracts tests green.
- [x] 11.4 Add the `simulated-services` MODIFIED delta (fault-mode and start-up check requirements limited to the bureau and KYC/AML, plus the "Core banking's extra mode is not a bureau mode" scenario). The qa-tester writes that scenario's test from the spec, in `apps/api/src/config/simulated-core-config.spec.ts` (slice 2's `app-config.spec.ts` stays untouched). Verify: `pnpm exec openspec validate aim-7-8-simulated-core-and-disbursement --strict` passes, and the new test passes.
- [x] 11.5 Rebase onto main once slice 2 has merged: move the branch to main without a commit, take main's version of every file 4a doesn't change, and three-way merge any file both changed (only BACKLOG.md). Verify: the same 4a file list as before, nothing staged, no conflict markers, `pnpm turbo run typecheck lint` green, and the API unit tests and the contracts tests green. Done twice: after slice 2 merged (PR #3), and again after the architecture split (PR #5), which touched no 4a file.
- [x] 11.6 Fix what the first database run found (design D6 and D1). (a) The create and disburse conflict checks read the ledger, then the account or disbursement, each with its own snapshot, so a concurrent winner committing in between turned a same-key replay into `ALREADY_BOOKED` or `ALREADY_DISBURSED`. Re-read the ledger before refusing. (b) Contracts' `abortReason` replaced a `TimeoutError` from another realm (Jest's vm context) with a generic error. Accept an error from any realm, with a contracts unit test. Verify: the 4a e2e suites green twice in a row, and 11.1 green.

## 12. Architecture review follow-ups: G-1, G-6, G-8

- [x] 12.1 [documenter] ADR-001 (G-6, design D3): put R4 and the status line back to their accepted wording (`git show main:docs/adr/001-exact-money-and-rounding.md`). Add a final `## Amendments` section with one dated entry, "2026-11-28: interest rounding (R4)", giving the rule ("When the exact interest is not a whole number of centavos, it is rounded half-up to the centavo before the total of payments is formed"), why (R1 stores `numeric(15,2)`; design D3), and the ₱20,001.25 / 6 / grade B example (1680.105 → 1680.11, total 21681.36). Set the status to "Accepted (2026-11-27); amended 2026-11-28". Point the R4 rounding references in `docs/simulated-core.md` at the amendment. Verify: `git diff main -- docs/adr/001-exact-money-and-rounding.md` shows only the status line and the new section, and the worked example is unchanged.
- [x] 12.2 [backend-dev] Contracts (design D4, D9): add `LoanQuoteRequest`, `LoanQuote` and `quote(request, options?)` to `core-banking.port.ts`, with doc comments in the file's style, and export the new types from the index. Verify: `pnpm --filter @whitebank-lending-mvp/contracts typecheck lint test`, and a type-level test in `core-sim-ports.spec.ts` that `LoanQuote` carries `simulated`, `provider` and `reference`.
- [x] 12.3 [backend-dev] Adapter (design D9): implement `quote` in `SimulatedCoreBankingAdapter`. Read the mode once and apply it (`timeout_after_commit` as `timeout`), validate the schedule terms only, take the value date as create does, call the same `calculateSchedule` (reconciliation failure gives `INVALID_REQUEST` naming `schedule`), and derive the reference "SIM-QT-" + 16 hex from a SHA-256 of the canonical terms and the value date, reusing the create fingerprint's normalisation. No transaction and no repository call. Also point the code comments in `apps/api` that cite "R4" for interest rounding at ADR-001's amendment (12.1). Verify: unit tests beside the adapter for the reference (same terms and day give the same reference; a different term or day gives another), and `pnpm --filter @whitebank-lending-mvp/api exec jest src` green.
- [x] 12.4 [qa-tester] From the spec Scenarios only, add tests for the new and changed scenarios:
  - simulated-core-banking: "Quoting the ADR-001 example", "The quote equals the booked schedule", "A quote stores nothing", "Quote with invalid terms", "Quote labels" and "Quotes follow the fault mode", in `apps/api/test/simulated-core-banking.e2e-spec.ts`;
  - simulated-services: "Core banking's extra mode is allowed", in `apps/api/src/config/simulated-core-config.spec.ts`.

  Verify: each scenario name appears in a test title, and the files pass on `whitebank_test_4a`.
- [x] 12.5 [documenter] `docs/simulated-core.md`: describe the quote (what it returns, that it stores nothing, its reference, its fault modes). Verify: the doc names every operation on both ports.
- [x] 12.6 [implementer] Run the affected tests: build; contracts; `jest src`; the `test/simulated` e2e suites on `whitebank_test_4a`; `typecheck lint`; `openspec validate --strict`. Verify: all green.

## 13. Review fixes [backend-dev, documenter, qa-tester]

- [x] 13.1 [backend-dev] Code review findings 3–5 and 7–10:
  - One abort wait and one fault-mode application: `simulated-fault.ts` exports the wait and `applyCapturedFaultMode`, `applyFaultMode` delegates to it, and the `core-sim/` copies go (design D1). The read-side rule (`timeout_after_commit` as `timeout`) lives in one helper.
  - One home for `RATE_PLACES` and `formatRate`, plus one canonical-terms helper used by both fingerprints and the quote result.
  - `quote.spec.ts` asserts the abort reason, not just any rejection.
  - `CoreSimRecordMissingError` for a ledger row whose account is missing.
  - `load`/`loadOrFail` renamed `findAccount`/`getAccount`.
  - One read of the new account after insert.
  - The duplicated comment in the disbursement adapter removed; `SimulatedCoreModule` imported from the `core-sim` barrel.

  Verify: no behaviour change, so `jest src` and the `test/simulated` e2e suites stay green.
- [x] 13.2 [backend-dev] Security findings 1 and 2 (design D6):
  - References and account numbers must be 1 to 64 visible ASCII characters.
  - The create and disburse calls check the caller's signal just before the transaction.

  Verify: unit tests for both, plus `jest src` green.
- [x] 13.3 [qa-tester] From the spec Scenarios only: "Account number with a control character" (core banking and disbursement) and "Deadline already passed" (core banking and disbursement), in the two e2e files. Also rename the test for simulated-services › "Core banking's extra mode is not a bureau mode" so its title carries the scenario name (code review finding 6). Verify: each scenario name appears in a test title, and the files pass on `whitebank_test_4a`.
- [x] 13.4 [documenter] Code review findings 2 and 11, and the spec review's README finding:
  - `docs/simulated-core.md`: the amount is checked by the adapter and backed by a database trigger, and the tenant tie is a foreign key. Describe the deadline check and the visible-ASCII rule for references.
  - ADR-001's amendment: the extra decimals happen even on a whole-peso principal, and a sentence that the 2% fee is personal loan v1's rate, passed to the core on each call.
  - README "Simulated services and fault modes": add `SIM_CORE_BANKING_MODE` and `SIM_DISBURSEMENT_MODE`, note core banking's fourth mode, and link `docs/simulated-core.md`.

  Verify: every statement matches the code and the migration.
- [x] 13.5 [implementer] Full test run as in 11.1, then a fresh re-review by the reviewer and security-reviewer agents. Verify: all green, and both reviews are clean. (Round 2: security clean; code review raised the items in 13.6, now fixed.)
- [x] 13.6 [backend-dev, documenter] Code review round 2:
  - [backend-dev] A unit test per adapter for the check just before the transaction: a fault switch that aborts the signal while the mode is read, so the call rejects with that reason and no database access happens.
  - [backend-dev] One exported `throwIfAborted` in `simulated-fault.ts`.
  - [backend-dev] An accurate error when the insert returns no account number.
  - [backend-dev] One pattern for reading back a database-assigned reference: INSERT … RETURNING in both adapters.
  - [backend-dev] The reference pattern built from `MAX_REFERENCE_LENGTH`.
  - [backend-dev] `ScheduleNotReconciledError`'s doc matched to design D4.
  - [backend-dev] One shared `unreachableDataSource` test helper.
  - [backend-dev] The "never edit once committed" header on the new migration.
  - [backend-dev] The contracts' JSDoc says "1 to 64 visible ASCII characters".
  - [documenter] The reference rule and the deadline-check wording in `docs/simulated-core.md`, to match design D6.

  Verify: no behaviour change; `jest src`, the full API suite and `typecheck lint` green.
- [x] 13.7 [backend-dev, documenter] Code review round 3:
  - [backend-dev] One `unreachableDataSource` that records nested access (`manager.findOneBy`, `transaction`), used by `find-loan-account.spec.ts` too. The shared `AbortingFaults` goes beside it.
  - [backend-dev] `insertDisbursement` extracted like `insertAccount`, parsing the amount once.
  - [backend-dev] A named core-sim error for an insert that returns no row, in both adapters.
  - [backend-dev] JSDoc on `DisburseRequest.accountNumber`; the `findLoanAccount` comment rewrapped.
  - [backend-dev] No unexplained `!` in `core-sim-schema.db.spec.ts`.
  - [backend-dev] One merged import in `disburse-aborted-signal.spec.ts`.
  - [documenter] ADR-001: a separate dated amendment entry for R8 (the fee rate is the product's, passed by the caller), so the R4 entry names only R4.
  - [main session] Design D1 and the proposal's Impact rows name the `simulated-fault.ts` and `abort-reason.ts` edits; Carried to 4b gains the fee-rate duty.

  Verify: no behaviour change; `jest src`, the full API suite, the base suite and `typecheck lint` green.

## Workflow follow-up

- `/spec-review`, then a manual check, then `/code-review` in fresh context: the reviewer agent, plus the security-reviewer agent (money, records, config and database grants). Repeat until each is clean.
- Write the item's entry in `docs/ai-evidence/log.md`: task and context, what Claude produced, how it was verified, what was corrected.
- The human does the ownership check and makes the per-layer commits.
- Archive on the branch (`/opsx:archive`) and check the three new specs under `openspec/specs/`. Then the solutions-architect agent updates the delivery view (§13) and the gaps (G-1, G-6, G-7 and G-8 closed; G-16 declared) in `docs/architecture/`.
- If main moves before the PR is opened, rebase onto it again as in 11.5.
- PR title: `[AIM-7][AIM-8] Simulate the core banking and disbursement services`, based on `main`. The human opens and merges it.
