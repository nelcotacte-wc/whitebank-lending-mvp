# Design: AIM-27 Re-check a case referred after a provider outage

## Context

See proposal.md for the why, and for the product owner's answers to Q1 (no history entry) and Q2 (a re-check that finds a decline is decline-only).

What is on `main` at 97107a3 that shapes the approach:

- **The decision record.**
  - `decision_records` has `application_id … UNIQUE`, set in migration `1795910400000-AddApplicationsAndDecisions` (line 132).
  - It is append-only through the `forbid_update_delete` trigger, and `whitebank_app` has only SELECT and INSERT on it.
  - It has no kind or sequence column.
- **Readers that assume one record per application.** They go through `DecisionRecordsRepository.findByApplicationId` or `findByApplicationIds`. The second builds the case-list summaries in `application-read.service.ts` (about line 186), with a `Map` in which the last unordered row wins. The single-record readers are:
  - `referral-review/recommendation.service.ts`, `recommendation-guard.ts`, `approver-decision-rules.ts` and `viewer-authority.ts`;
  - `offers/offer.service.ts`;
  - `applications/application-read.service.ts`, which also serves the replay endpoint.

  Two database functions from slice 3 also read the single row with `SELECT … INTO decided FROM decision_records WHERE application_id = …`. Both are in `1796169600000-AddReviewOffersAndAcceptances`: `approval_decisions_guard_insert` (line 198) and `offers_guard_insert` (line 242).
- **The engine.**
  - `decisioning/engine/decide.ts` exports a pure `decide(input, ruleSet, scorecard, product)`.
  - `decisioning/engine/replay.ts` already re-runs it on a record's stored `inputs` and `serviceResults` with the stored versions.
  - `DecisionInput.application` holds `ageYears` and `decisionDate`, so the stored inputs carry the decision date.
- **Service calls.**
  - `decisioning/service-caller.ts` calls both ports under `callWithDeadline` and maps a failure to `Unavailable { cause, simulated, provider, at }`.
  - The adapters read the fault mode from the in-memory `SimulatedServiceFaults` when a call starts. AIM-9's admin switch changes that same instance (ADR-006 R2), so a re-check sees the switch on its next call.
- **S3-1** is `referral-review/approvability.ts` `approvabilityOf(record)`: no grade, then screening not run, then identity not verified.
- **Patterns to copy:**
  - Idempotency: `idempotency/replay.ts` `assertReplay`, `isUniqueViolationOn`, and `request_fingerprint` plus `UNIQUE (tenant_id, idempotency_key)`.
  - The row lock: `booking/application-lock.ts` `lockApplication`.
  - The `applications` write guard (`1795996800000-ApplicationsWriteGuards`) allows an update that raises the version by exactly one, with or without a status change.
  - The controller: `apps/api/src/applications/applications.controller.ts`, where routes are `@Post(':id/recommendation')`, `':id/offer'` and so on, with `@Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })`.
  - The route-access audit is generic, so a new route is covered without a hand-kept list.

## Goals / Non-Goals

**Goals:**
- A re-check is a decision record in every sense: inputs, both service results, versions, outcome and reasons, and it replays (NFR-011).
- One rule picks a case's current decision (its newest record), used by every reader in code and in the database.
- The database itself refuses a re-check record that breaks the line of records, changes anything other than the re-checked service's result, or targets a case that is not REFERRED.
- No lock is held across a simulated service call.

**Non-Goals:**
- Re-checking a case referred for any reason other than an unavailable service. An unverified identity is an answer, not an outage.
- An automatic re-check, or a retry with backoff (PRD IH-003 retries remain partial; listed for AIM-21).
- Replaying a chosen earlier record. Replay always works on the current decision.
- A case history entry for a re-check (Q1 option B).
- Any change to the browser journeys or to the UI/UX lane's files before its group 4a is on `main`.

## Decisions

### D1. Re-check records live in `decision_records`, not a new table

New columns:
- `kind text NOT NULL DEFAULT 'automated'`, with `CHECK (kind IN ('automated', 'recheck'))`;
- `sequence integer NOT NULL DEFAULT 1`;
- `supersedes_id uuid NULL REFERENCES decision_records(id)`;
- `rechecked_service text NULL`, with `CHECK (rechecked_service IN ('credit_bureau', 'kyc_aml'))`;
- `requested_by_user_id uuid NULL`, referencing the staff users table;
- `requested_by_role text NULL`;
- `idempotency_key uuid NULL`;
- `request_fingerprint text NULL`.

Constraints:
- Drop `decision_records_application_id_key`.
- Add `UNIQUE (application_id, sequence)` and `UNIQUE (supersedes_id)`.
- Add `UNIQUE (tenant_id, idempotency_key)`.
- Add a partial unique index `ON decision_records (application_id) WHERE kind = 'automated'`, so one automated decision per application is still enforced.
- Add an index on `decision_records (requested_by_user_id)`, for the foreign key to `staff_users`.
- Add a shape CHECK:
  - an `automated` row has `sequence = 1` and every re-check column null;
  - a `recheck` row has `sequence > 1` and every re-check column set, with `requested_by_role = 'loan_officer'`.

Existing rows take the defaults (automated, sequence 1). The existing append-only trigger and grants already cover the new rows.

- **Why not a separate `decision_rechecks` table:** every reader would merge two sources: S3-1, the two slice 3 database guards, replay, the offer's grade and the case page. And a re-check result *is* an automated decision record: same inputs shape, versions, outcome and reasons (standard 3, NFR-011). One table with one "newest" rule is less code and fewer ways to read the wrong row.
- **Why `supersedes_id` and `sequence` both:** `UNIQUE (supersedes_id)` stops two re-checks of the same record. `UNIQUE (application_id, sequence)` gives an order that is cheap to read with `ORDER BY sequence DESC LIMIT 1`, and makes concurrent inserts collide.

### D2. A database guard for re-check rows

A BEFORE INSERT trigger, `decision_records_guard_recheck`, runs on `kind = 'recheck'` rows. Each of these conditions refuses the row with `check_violation`:

- the superseded row is missing, or belongs to another application or tenant;
- the superseded row's sequence is not `NEW.sequence - 1`;
- `loan_product_id`, `rule_set_id`, `scorecard_id`, `engine_version` or `inputs` differ from the superseded row's;
- the superseded row's `service_results -> <key> ->> 'status'` is not `'unavailable'`, where `<key>` is `creditBureau` or `kycAml` for `rechecked_service`;
- `NEW.service_results -> <key> ->> 'status'` is not `'available'`;
- the other service's entry is not equal, as jsonb, to the superseded row's;
- the application belongs to another tenant than the row, or its status is not `'REFERRED'`;
- the requester is not an active staff user of the row's tenant whose role equals `requested_by_role`.

It is a plain SELECT, with no SECURITY DEFINER and no grant widened, like slice 3's guards.

- **Alternative:** service-only checks. Rejected. AGENTS.md wants records and rules enforced in the database too, and the slice 3 guards set that bar.

### D3. Both slice 3 guards read the current decision

A new migration replaces `approval_decisions_guard_insert` and `offers_guard_insert` with `CREATE OR REPLACE FUNCTION`. The bodies are copied unchanged except for one line:

```
SELECT * INTO decided FROM decision_records
WHERE application_id = NEW.application_id
ORDER BY sequence DESC LIMIT 1;
```

The `recommended_terms` branch of `offers_guard_insert` also requires `decided.kind = 'automated'`. An offer on recommended terms exists only for an AUTO_APPROVED case, and only an automated decision gives that status.

The `approve` branch of `approval_decisions_guard_insert` also refuses when `decided.outcome = 'AUTO_DECLINED'`, so the decline-only rule for a re-check that finds a decline (decision-recheck, Q2) holds in the database as well as in the service. `down` restores the slice 3 body without this term.

The slice 3 migration file is not edited.

### D4. One way to read the current decision

`DecisionRecordsRepository.findByApplicationId` is renamed, not kept alongside:
- `findCurrentByApplicationId(manager?, applicationId)` returns the newest record by sequence;
- `findAllByApplicationId(applicationId)` returns every record, newest first.

- `findByApplicationIds` is renamed too, to `findCurrentByApplicationIds`, which returns exactly one row per application, the newest (`DISTINCT ON (application_id) … ORDER BY application_id, sequence DESC`). The case list therefore shows the current decision's grade and first reason.

The rename turns every old caller into a compile error, and each is moved to "current". The case detail reads every record once (`findAllByApplicationId`) and picks the automated decision (sequence 1) and the current one (the newest) from that list (D7). Replay calls `replay(current, …)`.

### D5. The re-check service

A new module, `packages/base/src/decision-recheck/`: `DecisionRecheckService`, `recheck-rules.ts` (pure), `recheck-fingerprint.ts`, `dto/recheck.dto.ts`, and the module file. The module is a dynamic `DecisionRecheckModule.register(...)` imported in `AppModule`, like `SubmitApplicationModule` and `OfferFlowModule`. Importing it from `ApplicationsModule` would be circular, because `ApplicationLifecycleModule` imports `ApplicationsModule`. The flow follows `recommendation.service.ts`:

1. **Idempotency first.** Look up `(tenant, Idempotency-Key)` in `decision_records`. If found, `assertReplay(user, fingerprint)`, then return `{ applicationId, replayed: true }`. The fingerprint covers `applicationId`, `service` and `version`.
2. **Pre-check, outside a transaction, with no lock.**
   - Load the application in the tenant (404 otherwise), then the current decision.
   - `recheckRules.check(application, current, service, version)` refuses with:
     - `RECHECK_NOT_AVAILABLE` (409) when the status is not REFERRED;
     - `CONCURRENT_UPDATE` when the version is stale;
     - `RECHECK_NOT_AVAILABLE` when the current decision's entry for the service is not unavailable, or when its engine version is not replayable by this build.

   The order is the same as recommend's: status, then version, then the rule.
3. **Call one service.** Add a public `ServiceCaller.callOne(service, request)` that reuses `call` and the same deadline. The request is built from the application's applicant, the same way submit builds it. If the result is unavailable, throw `RecheckServiceUnavailableError` (503 `DEPENDENCY_UNAVAILABLE`), a sibling of `SimulatedServiceUnavailableError`. The existing class can't produce the spec's "still unavailable … Nothing was changed. Try again when it is back." Nothing is written, so the key stays free.
4. **Decide.** Swap the fresh outcome into `current.serviceResults` and run `decide({ application: current.inputs, services }, ruleSet, scorecard, product)`, with the definitions loaded by `current`'s ids. These are the same loaders replay uses.
5. **Write, in one short transaction.**
   - `lockApplication`. Re-check that the status is still REFERRED, the version still equals the request's, and the newest record is still `current`. Otherwise refuse with `CONCURRENT_UPDATE`.
   - Insert the record: `kind 'recheck'`, `sequence = current.sequence + 1`, `supersedes_id = current.id`, plus the requester, key and fingerprint.
   - Raise the application version with a conditional update: `version = version + 1, updated_at = now() WHERE id AND version = :expected AND status = 'REFERRED'`. One row must be affected.
   - A unique violation on the idempotency key is re-read and replayed or refused, as recommend does. A violation on `supersedes_id` or `(application_id, sequence)` becomes `CONCURRENT_UPDATE`.
6. **No history entry** (Q1 option B). The record carries who, role, when, service and outcome.

### D6. API

`POST /api/v1/applications/:id/recheck`:
- Body: `{ service: 'credit_bureau' | 'kyc_aml', version: number }`, whitelisted, so an unknown field gets 422.
- Header `Idempotency-Key` (UUID), read with the `@IdempotencyKey` decorator.
- `@Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })`.
- Answers 200 with `{ case: ApplicationDetail }` (`CaseResponse`, the same as recommendation, approval-decision and offer-acceptance), and `Idempotent-Replayed: true` on a replay.
- Swagger lists 403, 404, 409 (`RECHECK_NOT_AVAILABLE`, `CONCURRENT_UPDATE`, `IDEMPOTENCY_KEY_REUSED`), 422 and 503.

### D7. Core contracts (`packages/core`)

- **Problem codes:** add `RECHECK_NOT_AVAILABLE` (409, title "Re-check not available") to `problem-codes.ts`, and a `RecheckNotAvailableError`.
- **Approvability reasons:**
  - Add `NotApprovableReason.RecheckDeclined`, with the spec's text.
  - Update the `no_grade` and `screening_not_run` texts to the spec's new wording.
- **New file `api/recheck.ts`:**
  - `RecheckRequest`;
  - `RECHECK_MESSAGES` (validation wording);
  - `RECHECK_RESULT_TEXT` (the three result phrasings);
  - `RECHECK_UNAVAILABLE_TEXT(serviceName, cause)`.
- **Views:**
  - The decision record view gains `kind`, `sequence`, `recheckedService` and `requestedBy { name, role }`.
  - `ApplicationDetail.decision` keeps its meaning: the automated decision. Today's case page draws the outcome banner, the "Outcome" fact (`case-detail-view.tsx`) and the booking checklist's "Auto-approved" or "Approved" label (`booking-panel.tsx`) from it, and all three must stay right with or without group 6.
  - It gains `currentDecision`: the newest record, in the same view shape plus the re-check fields. For a case never re-checked it is the same record as `decision`.
  - It also gains `decisionRecords`, a newest-first summary list.
  - Apart from the two reads below, no existing field changes meaning, so the change is additive under ADR-005 R3.
  - Two existing v1 reads now take the newest record instead of the only one: the case-list summary's grade and first reason, and `GET /applications/:id/decision-record/replay`. These are not breaking under R3. For every case that was never re-checked, the values are byte-for-byte the same. A different value appears only on a case that has a re-check, which could not exist before this change. The only caller is the in-repo staff console.
  - `CaseActions` gains `recheck: SimulatedServiceKey[]`: the services this viewer may re-check now. It is computed on the server in `toCaseActions`, using the same rule as D5 step 2 and the viewer's role.

### D8. Approvability reads the current decision, decline first

`approvabilityOf(current)` checks `kind === 'recheck' && outcome === AUTO_DECLINED` first. A knockout also leaves the grade null, so without this order, a re-check that finds a sanctions match would read "the credit bureau was unavailable". After that come the existing three checks. `recommendedTermsOf(current)` gives the terms the recommendation is compared with.

### D9. Case page (gated on the UI/UX lane's group 4a)

- **The re-check panel.** Add `apps/backoffice/app/(console)/cases/[id]/recheck-panel.tsx`, shown when `actions.recheck` is not empty, with one button per service.
  - It uses the existing confirm dialog, as `approver-panel.tsx` does, and whatever destructive and primary variants group 4a leaves.
  - The server action `recheckAction` in `actions.ts` copies `recommendAction`. The API client gets `recheckApplication(idempotencyKey)`.
  - After success, the page shows the `role="status"` notice in the form group 4a item 1 sets up.
  - Refusals map through the existing `stateFor(error)`; 503 shows the API's detail.
- **What reads which decision.** The banner, the outcome fact and the booking checklist keep reading `decision`. The score, grade, reasons, rules, terms and versions on the decision section, the recommendation panel's automated recommendation, and the approver panel's grade read `currentDecision`.
- **The decision section.** It shows the re-check result line (`RECHECK_RESULT_TEXT`) and a short list of earlier records, labelled "Automated decision" or "Re-check of <service>", each with who and when.
- **Wording.** No heading or label that the browser journeys assert is renamed.

### D10. Version bump without a history entry

A re-check raises the case version, so any page opened before it gets `CONCURRENT_UPDATE` on its next action. Its view of approvability or recommended terms may be stale. The lifecycle spec never ties the version to the number of history entries. Expected result of the backend task's check: no code or test assumes they are equal. The version is used only for optimistic locking, through `ApplicationLifecycle.move` and the `applications` write guard. If one does, the task stops and reports it.

## Risks / Trade-offs

- **[Risk] A reader missed in the move to "current"** would read an arbitrary row. → The D4 rename covers both the single and the list reads, so every old caller fails to compile. The DB specs cover both triggers with a re-check row (decision-recheck › "Database checks an approval against the current decision", "… an offer …").
- **[Risk] The `CREATE OR REPLACE` bodies drift from slice 3's.** → Copy them verbatim and change one SELECT (plus the `kind` guard in offers). Every slice 3 DB spec must pass unchanged.
- **[Risk] Up to the service timeout (3 s by default) per re-check in timeout mode.** → No lock is held during the call (D5 step 3), and the lock is re-validated afterwards.
- **[Trade-off] The fault mode lives in memory per API instance (ADR-006 R2).** A re-check sees the mode of the instance that serves it. That is one instance in this MVP, already a known limit (G-43, §9).
- **[Trade-off] The audit trail is split between history and decision records** (Q1 option B, the same as offers under G-34). → The case page shows the re-check in the decision section, and G-27 (the wider audit view) stays open.
- **[Trade-off] A re-checked case's banner says "Referred for review"** even when no referral reason remains, because the case *is* still referred. → The re-check result line says so in words, and the status pill doesn't change.
- **[Risk] The UI gate misses the cut-off.** If group 4a isn't on `main` by about 16:00, when no new code starts, the UI group is not started.
  - The API, tests and docs still ship, and the re-check is listed in the AIM-21 design notes as API-only, shown through Swagger.
  - Because `decision` stays the automated decision (D7), today's case page stays correct for a re-checked case: banner, outcome and booking checklist. It just doesn't show the re-check yet; the server still enforces every rule.
  - Before archive, the UI requirements are taken out of the deltas: decision-recheck's "The case page offers the re-check to a loan officer", and automated-decision's "The case page explains the decision" MODIFIED block. That way, the archived specs claim only what is built.
- **[Risk] Decline-band persona.** No seeded applicant scores 577. → The decline-band re-check is tested at the rules and service level with a stubbed bureau result. The API e2e test covers Ramon Cruz's sanctions knockout with the real simulator.

## Migration Plan

- One migration, `AddDecisionRechecks`, timestamped after `1796601600000-TieModeChangeActorToTenant` and registered in `migrations/index.ts`. It contains D1's columns and constraints, D2's trigger, and D3's two replaced functions.
- Up on an existing database: existing rows become `automated` with sequence 1, so nothing breaks.
- `down` reverses everything: it restores the slice 3 function bodies and `UNIQUE (application_id)`, and drops the trigger, the indexes and the columns. It fails if any re-check row exists, because it can't delete append-only rows, and it says so in its error. That is acceptable for this release.
- Rollback of the code alone is unsafe once a re-check row exists: the old readers would see two rows. Roll back code and schema together.
