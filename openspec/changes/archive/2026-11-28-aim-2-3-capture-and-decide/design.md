# Design: AIM-2 + AIM-3 Capture an application and decide it automatically

## Context

See proposal.md (Why) and the specs in this change for the required behavior.

What AIM-1 left that this design builds on:
- **Schema:** tenants, staff users, approval authorities, applicants (date of birth, employment type), personal loan v1 with grade rates, and rule set v1 as an immutable `jsonb` row (`RuleSetDefinition` in `packages/base/src/rule-sets/rule-set-definition.ts`). The `forbid_update_delete()` trigger already exists.
- **Database login:** the API connects as `whitebank_app`, which owns nothing and has only the grants each migration gives it. So far it can only SELECT.
- **Access:** every handler declares `@Public()` or `@Access({ console, roles })`, and a route audit refuses to start the API otherwise (ADR-002 R5).
- **Errors:** RFC 9457 problem details with a closed `ProblemCode` list in `packages/core/src/api/problem-codes.ts`.
- **Money:** `MoneyDecimal`, `toDecimal`, `formatAmount` and the `numeric` transformer in `packages/core/src/money/`. ADR-001 R1–R3 apply: `numeric(15,2)`, decimal strings in JSON, no JS numbers.
- **Packages:** `packages/contracts` is an empty scaffold. The backoffice landing page lists "Case list" as "Not built yet" (AIM-2).
- **Seed:** fixed ids in `seed-ids.ts`; it is repeatable with `ON CONFLICT DO NOTHING`.

Settled with the product owner before this proposal (2026-11-28):
- An outage refers now; the console control waits for AIM-9.
- Capture, submit and decide is one action; drafts wait for AIM-16.
- The loan officer enters the verified income.

## Goals / Non-Goals

**Goals:**
- One status machine and one transition function that every later slice extends by adding table rows and guards, never by writing status columns directly.
- A pure, deterministic decision engine. The same code path serves a live decision and a replay, so "replay matches" is a real proof rather than a second implementation.
- Each guarantee backed by the database as well as by code: idempotency, no duplicate open application, append-only history and decisions, immutable versions.
- No database transaction held open while a simulated service is called.

**Non-Goals:**
- Assignment, ownership or queues inside a role's view (AIM-17).
- Changing fault modes at runtime from a console, and persisting fault modes (AIM-9).
- Borrower-facing reason wording, pricing, offers and schedules.
- Re-deciding a case after an outage. The referral review (AIM-4) handles it.

## Decisions

### D1. Status machine: one closed set, one table, one function

- **Status set:** `ApplicationStatus` in `packages/core/src/api/application-status.ts` holds the 13 values and their staff labels. The database CHECK on `applications.status` lists the same 13, so later slices add no status migration (WITHDRAWN in AIM-15 would be the first).
- **Transition table:** `APPLICATION_TRANSITIONS` in `packages/base/src/application-lifecycle/transitions.ts` is a readonly list of `{ from, to, actor }`, where `actor` is a set of roles or `'system'`. This slice ships only the five rows in the application-lifecycle spec.
- **Guards:** later rows add a `guard` callback (maker-checker, authority, override reason), which runs inside the same transaction with the loaded application and actor.
- **`ApplicationLifecycle.move(manager, { applicationId, from, to, actor, expectedVersion, reason, changes })`:**
  1. Look up the row for `(from, to)`. If none → `InvalidStatusTransitionError` (409).
  2. Check the actor. A staff role not in the set, or a staff actor on a system row → `RoleNotAllowedError` (403).
  3. Run the guard, if any.
  4. `UPDATE applications SET status = $to, version = version + 1, updated_at = now() WHERE id = $id AND tenant_id = $tid AND status = $from AND version = $expected`.
  5. Zero rows → re-read. A version other than `expectedVersion` → `CONCURRENT_UPDATE`, whatever the status, because the concurrent winner of "Two moves from the same version" has always moved the status too. The same version but a different status → `INVALID_STATUS_TRANSITION`. (Corrected during apply: the first draft checked the status first, which gave the concurrent loser the wrong code.)
  6. Insert the `case_events` row with the next `sequence`.

  Everything uses the caller's `EntityManager`, so the move and its history share a transaction.
- **Creation:** `ApplicationLifecycle.create(manager, …)` inserts at DRAFT, version 1, with the `(new) → DRAFT` row, and goes through the same table and actor check.
- **Optimistic version rather than `SELECT … FOR UPDATE`:** the version also travels to the console, so a user acting on a stale page gets `CONCURRENT_UPDATE` instead of silently overwriting. A row lock alone can't detect that. Later slices that need to serialize an external call (booking) can add `FOR UPDATE` on top.

**Planned lifecycle** (documentation for later slices; not in code until each slice adds its rows):

| From | To | Actor | Slice | Guard it brings |
|---|---|---|---|---|
| REFERRED | RECOMMENDED | loan officer | AIM-4 | override reason when it differs from the recommended terms (A-17) |
| RECOMMENDED | APPROVED | approver | AIM-5 | authority amount and grade (A-16) |
| RECOMMENDED | DECLINED | approver | AIM-5 | reason code |
| RECOMMENDED | REFERRED | approver (return) | AIM-5 | reason |
| AUTO_APPROVED, APPROVED | OFFER_ACCEPTED | loan officer (A-15) | AIM-6 | simulated e-signature recorded |
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | loan operations | AIM-7 | idempotency key |
| BOOKING_PENDING_CHECK | BOOKED | loan operations supervisor | AIM-7 | checker ≠ maker, same transaction |
| BOOKING_PENDING_CHECK | BOOKING_FAILED | system | AIM-7/9 | core error recorded |
| BOOKING_FAILED | BOOKED | loan operations supervisor (retry, same key) | AIM-9 | same key, checker ≠ maker |
| BOOKED | DISBURSED | open (A-18) | AIM-8 | disbursement key |

### D2. Submit flow and transaction boundaries

```
POST /api/applications  (Idempotency-Key: K)
  |
  | 1 validate body + header (422)            -- no DB writes
  | 2 SELECT application by (tenant, K)
  |      found, same user + fingerprint  --> 200 replay (stop)
  |      found, otherwise               --> 409 IDEMPOTENCY_KEY_REUSED (stop)
  | 3 load applicant, newest product version, its newest rule set
  |   and scorecard; check limits (422); pre-check open duplicate
  |      open case found --> look K up again: match --> 200 replay,
  |                          else 409 DUPLICATE_OPEN_APPLICATION
  | 4 call KYC/AML and credit bureau in parallel, each with a deadline
  |      (no transaction open)  --> Available(result) | Unavailable(cause)
  | 5 engine.decide(inputs, ruleSet, scorecard, product)   -- pure
  | 6 BEGIN
  |     create  (new)->DRAFT            + case_event 1   + 3 consents
  |     move    DRAFT->SUBMITTED        + case_event 2
  |     insert  decision_record
  |     move    SUBMITTED->outcome      + case_event 3
  |   COMMIT
  |      unique(tenant, K) or partial unique (open) violated
  |         --> look K up again: found --> step 2's answer (200 or 409 reused)
  |                              absent --> 409 DUPLICATE_OPEN_APPLICATION
  v
201 ApplicationDetail
```

- **Every duplicate result re-checks the key first.** Two requests with the same new key can race in two ways:
  - Request A commits between request B's key lookup (step 2) and its duplicate pre-check (step 3). B's pre-check then finds A's case.
  - At commit, Postgres reports the partial-index violation before the key violation.

  In both cases B must answer as a replay of A, not as a duplicate. So the pre-check hit and both constraint violations go through one `resolveConflict(K)`: look the key up again; a match is a 200 replay (or 409 `IDEMPOTENCY_KEY_REUSED` if the user or fingerprint differs); only no match is a real 409 `DUPLICATE_OPEN_APPLICATION`. This makes loan-applications › "Same key sent twice at the same time" deterministic.

- **Service calls outside the transaction:** they are reads (an enquiry and a screening) with no side effects, so calling them twice in a race is harmless, and a timeout (up to 3 s) never holds locks. Everything that changes state is in the one transaction in step 6, so a crash leaves either no case or a fully decided case. There is never a case stuck in SUBMITTED.
- **The step 2 and step 3 pre-checks** are for fast, clear answers. The database constraints in step 6 are what actually enforce idempotency and duplicates under concurrency.
- **Fingerprint:** SHA-256 (`node:crypto`) of the validated body as canonical JSON (sorted keys, amounts as normalised two-decimal strings). The fingerprint and the creating user's id are stored on the application. A replay must match both, otherwise 409.
- **The key binds only on commit:** a request refused with 422 or 409 stores nothing, so the console can resubmit a corrected form with the same key.
- **Response codes:** 201 for a new case. 200 with an `Idempotent-Replayed: true` header for a replay.

### D3. Data model (one new migration)

`AddApplicationsAndDecisions<timestamp>`. Every table has `tenant_id uuid NOT NULL REFERENCES tenants(id)` and a `tenant_id` index.

| Table | Key columns and constraints |
|---|---|
| `scorecards` | `loan_product_id`, `version text CHECK (~ '^v[0-9]+$')`, `definition jsonb CHECK object`, `UNIQUE (loan_product_id, version)`. `forbid_update_delete` trigger. |
| `applications` | `reference text UNIQUE`, default `'APP-' \|\| nextval('application_reference_seq')`, starting at 1001. `applicant_id`, `loan_product_id`, `product_code`, `rule_set_id`, `scorecard_id` (all set at insert: the pinned versions). `amount`, `declared_monthly_income`, `verified_monthly_income` are `numeric(15,2)` with CHECK `> 0`. `tenor_months int CHECK > 0`. `status text CHECK (13 values)`. `version int NOT NULL DEFAULT 1`. `submission_key uuid`, `submission_fingerprint text`, `created_by uuid REFERENCES staff_users`. `created_at`, `updated_at`. `UNIQUE (tenant_id, submission_key)`. Partial unique index `applications_one_open_per_applicant ON (tenant_id, applicant_id, product_code) WHERE status NOT IN ('AUTO_DECLINED','DECLINED','BOOKED','DISBURSED')`. |
| `application_consents` | `application_id`, `consent_type CHECK IN ('credit_bureau_check','data_processing','terms_and_conditions')`, `text_version`, `channel CHECK = 'branch_assisted'`, `recorded_by`, `given_at`. `UNIQUE (application_id, consent_type)`. Append-only trigger. |
| `case_events` | `application_id`, `sequence int`, `actor_type CHECK IN ('staff','system')`, `actor_user_id` (nullable FK), `actor_role` (nullable). CHECK: staff rows have user and role; system rows have neither. `from_status` (nullable), `to_status`, `reason text NOT NULL CHECK length > 0`, `changes jsonb` (before/after), `occurred_at`. `UNIQUE (application_id, sequence)`. Append-only trigger. |
| `decision_records` | `application_id UNIQUE`, `outcome CHECK IN ('AUTO_APPROVED','REFERRED','AUTO_DECLINED')`, `score int NULL`, `grade text NULL`, `reason_codes text[]`, `loan_product_id`, `rule_set_id`, `scorecard_id`, `engine_version text`, `inputs jsonb`, `service_results jsonb`, `evaluation jsonb`, `recorded_at`. CHECK: AUTO_APPROVED has empty `reason_codes`, the other outcomes have at least one. Append-only trigger. |

- **Append-only** reuses `forbid_update_delete()` (BEFORE UPDATE OR DELETE).
- **Grants to `whitebank_app`:**
  - SELECT on `scorecards`.
  - SELECT, INSERT on `application_consents`, `case_events`, `decision_records`.
  - SELECT, INSERT, and a column-level `UPDATE (status, version, updated_at)` on `applications`. The API can't rewrite an amount, a key or a pinned version even by mistake.
  - USAGE on `application_reference_seq`.
  - No DELETE or TRUNCATE anywhere.
- **The test harness** adds the new tables to its truncate list, children first.
- **Write guards on `applications`** (a second migration, `ApplicationsWriteGuards`, added after the security review): a BEFORE INSERT trigger requires `status = 'DRAFT'` and `version = 1`, and a BEFORE UPDATE trigger requires `NEW.version = OLD.version + 1`. So even the API's own login can't insert a decided case or move a version backwards; the transition table itself stays in code.

### D4. Scorecard v1 and the seed

- **Shape:** `ScorecardDefinition` in `packages/base/src/scorecards/scorecard-definition.ts`, stored as `jsonb`, with ratios and the multiple as decimal strings:

  ```
  basePoints 552
  creditHistory { pointsPerYear 10, maxYears 8 }
  fileDepth { full 45, thin 5, none -10 }
  debtToIncome [ {below "0.25", points 45}, {below "0.35", points 25},
                 {below "0.45", points 0}, {below null, points -35} ]
  employment { employed 30, self_employed 0 }
  recentMissedPayment { yes -40, no 0 }
  recommendedAmount { incomeMultiple "4", roundDownTo "10000.00" }
  ```

- **Why our own points, not the prototype's PL-Score formula:** the prototype's formula (base 560, 11 points a year) cannot produce 742. Every combination misses by at least a few points, so it can't reproduce mvp-definition §3's persona scores. These points keep the prototype's characteristics and file and DTI values, and change only the base (552) and the per-year points (10), so that Maria gives 742 and Joel 612 exactly.
- **Persona check** (bureau fixtures in D6, inputs in the automated-decision spec):

  | Applicant | Base | History | File | DTI | Employment | Total | Grade | Outcome |
  |---|---|---|---|---|---|---|---|---|
  | Maria Santos | 552 | 7 y +70 | +45 | 14.1% +45 | +30 | 742 | A | approve |
  | Joel Reyes | 552 | 0 | thin +5 | 30% +25 | +30 | 612 | C | refer (thin, band) |
  | Liza Navarro | 552 | 6 y +60 | +45 | 20% +45 | +30 | 732 | B | refer (mismatch 20%) |
  | Nico Villareal | 552 | 8 y +80 | +45 | 43% 0 | +30 | 707 | B | refer (DTI) |
  | Rafael Gomez | 552 | 8 y +80 | +45 | 12.5% +45 | 0 | 722 | B | refer (above ₱300k) |
  | Ramon Cruz | knockout: not scored | | | | | | | decline |

  Each referred persona apart from Joel is referred by exactly its named trigger, so tests are unambiguous. Rafael's grade B and ₱500,000 keep AIM-5's authority demo (Ben refused, Rina allowed) working.
- **Unreachable boundaries:** every score is 552 plus multiples of 5, so exact band boundaries (600, 700) can't be reached through real inputs. The boundary scenarios are tested on the band function directly.
- **Seed:** `SEED_IDS.scorecardV1` and `SEED_SCORECARD_V1` are added to the seed data; `runSeed` inserts with `ON CONFLICT DO NOTHING`. The rule set stays v1, unchanged.
- **Current version:** a submission uses the newest product version for code `PL`, then the newest rule set and scorecard for that product version (highest numeric `vN`).

### D5. The decision engine (pure) and replay

`packages/base/src/decisioning/engine/` has no Nest, no TypeORM and no I/O. All arithmetic on amounts and ratios goes through the core money helper (`MoneyDecimal`, `toDecimal`, `formatAmount` from `@whitebank-lending-mvp/core`), per ADR-001 R2. The engine never imports decimal.js itself.

```
decide(input: DecisionInput, ruleSet, scorecard, product): DecisionResult

DecisionInput = {
  application: { amount, tenorMonths, declaredMonthlyIncome, verifiedMonthlyIncome,
                 employmentType, ageYears, decisionDate },
  services: { creditBureau: Available<BureauReport> | Unavailable<'outage'|'timeout'>,
              kycAml:       Available<KycAmlResult> | Unavailable<'outage'|'timeout'> } }
```

1. **Derived values** (`MoneyDecimal`, exact): `dti = obligations / verified`; `incomeVariance = |declared − verified| / verified`. Each is null when the bureau is unavailable (DTI only).
2. **Knockouts** with the data available: age from `ageYears`; sanctions only if KYC/AML is available; existing default only if the bureau is available. A knockout that can't be evaluated is "not evaluated". Any failure → AUTO_DECLINED with every failed knockout's code; triggers are not evaluated; no score.
3. **Score** only if the bureau is available. Points per characteristic, then the grade from the rule set's cut-offs.
4. **Decline band:** a score below `bands.referMinScore` → AUTO_DECLINED `DECLINE_SCORE_BAND`.
5. **Triggers** (exact comparisons, strict "above"):
   - `dti > maxRatio`
   - `incomeVariance > maxVariance`
   - `fileDepth = thin`
   - `amount > product.autoApprovalLimit`
   - `referMinScore ≤ score < approveMinScore`
   - Engine rules, not in the rule set: `REF_BUREAU_UNAVAILABLE` and `REF_KYC_AML_UNAVAILABLE` when the service is unavailable, and `REF_IDENTITY_NOT_VERIFIED` when KYC/AML answers with identity not verified (added after the security review, so an unverified identity can never auto-approve).
6. **Outcome:** any trigger → REFERRED; otherwise AUTO_APPROVED. An unavailable service always adds its trigger, so it can never approve.
7. **Recommended terms** (approve and refer only): `min(amount, floor(verified × multiple / roundDownTo) × roundDownTo)`. Below `product.minAmount` → none, with the note in the spec.

- **Engine version:** `ENGINE_VERSION = 'engine-v1'` is stored on every record. A change in engine logic that would change outcomes bumps it, and replay refuses a record whose engine version it does not implement (it reports this as "cannot replay", never as a match).
- **Age:** computed by the caller from the date of birth and the `Clock`, as the calendar date in Asia/Manila (a Philippine bank). Both `ageYears` and `decisionDate` are stored inputs, so a replay never depends on today's date.
- **Replay:**
  1. Load the record, its stored rule set and scorecard rows by id, and the product row.
  2. Rebuild `DecisionInput` from `inputs` and `service_results`.
  3. Call the same `decide`.
  4. Compare outcome, score, grade, reason codes (as a set) and recommended terms.

  It returns `{ matches, engineVersion, versions, stored, replayed, differences[] }`. It is read-only and writes no history.
- **What the record stores:**
  - `inputs`: the application block above.
  - `service_results`: each service's full result or `{ status: 'unavailable', cause }`, always with `simulated: true`, the provider name and the time, so a failed call is labelled in the stored record too, not only in the view.
  - `evaluation`: derived values, the rule results `{ id, kind: knockout|trigger|band, result: pass|fail|warn|not_evaluated, value, threshold }` (`id` from the closed `RuleId` set in core; the decline band is the `band` kind, so it never reads as a referral trigger), the score breakdown, the reasons with their parameters, and the recommended terms.

  Amounts and ratios are decimal strings throughout.

### D6. Ports, simulated adapters and the fault switch

- **Ports** (`packages/contracts/src/`):
  - `credit-bureau.port.ts`: `CreditBureauPort.getReport({ tenantId, applicantId, customerRef }, { signal }) → Promise<CreditBureauReport>`.
  - `kyc-aml.port.ts`: `KycAmlPort.screen(…) → Promise<KycAmlResult>`.

  Every result type carries `simulated: true`, `provider` and `reference`. Each port has an injection token (a `Symbol`) and throws `ServiceUnavailableError { service, cause: 'outage' | 'timeout' }`. Contracts stays framework-free. `packages/base` (the service caller) and `apps/api` (the adapters) each gain a `workspace:*` dependency on it. These are internal links, not new packages.
- **Adapters:**
  - `apps/api/src/adapters/credit-bureau/simulated-credit-bureau.adapter.ts` with `fixtures.ts`, keyed by customer reference (the table in the simulated-services spec, plus synthetic report references such as `SIM-CB-0001`).
  - `apps/api/src/adapters/kyc-aml/` likewise. Ramon Cruz matches the entry "SIMULATED WATCHLIST ENTRY 0003" on "Simulated sanctions list".

  The adapters import no HTTP client, so a real provider cannot be reached.
- **Fault switch:**
  - `SimulatedServiceFaults` (in `apps/api/src/adapters/`) is an injectable, in-memory map from service to mode, seeded from config at start-up.
  - Outage: the adapter throws `ServiceUnavailableError(outage)` at once.
  - Timeout: the adapter waits on the abort signal and never resolves on its own.
  - The test hook is the same provider: e2e tests get it from the Nest container and call `setMode`. No HTTP endpoint changes it in this slice; AIM-9 adds the admin endpoint and console.
- **Deadline:** `ServiceCaller` in `packages/base/src/decisioning/` enforces it with `AbortSignal.timeout(SIM_SERVICE_TIMEOUT_MS)` and maps an abort or a `ServiceUnavailableError` to `Unavailable(cause)`. The deadline is the caller's, so it would hold for a slow real adapter too. Both calls run with `Promise.all`, so the worst case is one timeout, not two.
- **Config** (`apps/api/src/config/app-config.ts`, `.env.example`, Compose): `SIM_CREDIT_BUREAU_MODE` and `SIM_KYC_AML_MODE` (`normal` | `outage` | `timeout`, default `normal`); `SIM_SERVICE_TIMEOUT_MS` (100–10000, default 3000). Errors name the variable, never the value, like the existing `EnvReader`. These checks extend local-stack's "Configuration is checked when the API starts" and are specified in simulated-services, next to the behavior they configure.

### D7. API surface and shared types

- **Controllers** in `apps/api/src/applications/`, all `@Access({ console: Backoffice, roles })` per the role-access table, so the route audit covers them.
- **DTOs:** class-validator DTOs in `packages/base/src/applications/dto/`. Amounts use `@IsString() @Matches(/^\d{1,13}(\.\d{1,2})?$/)`. A JSON number fails `IsString`, so it gets 422. `whitelist` and `forbidNonWhitelisted` are already global, so an unknown field gets 422.
- **Product limits** are checked in the service against the stored product row and raised as `ValidationFailedError` with a field error, so the 422 shape is the same as the pipe's.
- **Header:** `@IdempotencyKey()` lives in `packages/core/src/http/idempotency-key.decorator.ts`, beside the other shared decorators (AGENTS.md "Where to edit"), because approve, book and disburse (AIM-5, AIM-7, AIM-8) reuse it. It reads `Idempotency-Key`, checks it is a UUID, and raises `ValidationFailedError([{ field: 'Idempotency-Key', … }])`.
- **New problem codes** in `packages/core/src/api/problem-codes.ts`:
  - `DUPLICATE_OPEN_APPLICATION` (409)
  - `IDEMPOTENCY_KEY_REUSED` (409)
  - `INVALID_STATUS_TRANSITION` (409)
  - `CONCURRENT_UPDATE` (409)

  Each has its title; its type follows the existing `/problems/<kebab>` rule.
- **Framework-free API types** (`packages/core/src/api/applications.ts`):
  - `ApplicationFormOptions`
  - `SubmitApplicationRequest`
  - `ApplicationSummary`: list rows, with the first reason's staff text.
  - `ApplicationDetail`: applicant, request, consents, `decision: DecisionView`, `history: CaseEventView[]` newest first, `version`.
  - `DecisionView`
  - `ReplayResult`
  - `ReasonCode` with `REASON_TEXT` templates
  - `ConsentType` with `CONSENT_TEXT_VERSIONS`
  - `INPUT_MESSAGES` additions (the exact strings in the loan-applications spec)

  The console imports these, so the API and the console word the same problem the same way.
- **History actor mapping:** `case_events` stores system rows with `actor_type = 'system'` and NULL `actor_user_id` and `actor_role` (D3). `CaseEventView` maps them to `actor: { kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' }`. Staff rows map to the user's display name and `ROLE_LABELS[role]`. So the application-lifecycle spec's role "system" is this mapping, not a stored role value, and `staff_users.role` never gains a "system" value.
- **No personal data in logs:** the duplicate problem's `detail` names the applicant. Today `ProblemDetailsFilter` logs only unexpected (500) errors, never a `DomainError`'s detail, and the request logger logs method, path, status, duration and request id with no bodies. This change keeps it that way: 4xx problem details are returned, never logged. Paths carry only UUIDs, never names or references. A test in task 6.6 checks that a 409 duplicate writes no log line containing the applicant's name.
- **Reason wording:** templates take the decision's parameters. Percentages are rounded half-up to one decimal, with a trailing ".0" dropped ("43%", "14.1%"); pesos are formatted from decimal strings.
- **Landing data:** `ConsoleHome` gains `available: { key, label, href }[]`, chosen by the server per role. "Case list" is shown for all staff roles; "New application" for the loan officer only. "case-list" leaves `UPCOMING_FEATURES`. The landing view renders `available` as links.

### D8. Case visibility

- **`CASE_VIEWS: Record<StaffRole, readonly ApplicationStatus[]>`** in `packages/base/src/applications/case-views.ts`, next to the transition table. Later slices edit both together.
- **List:** `WHERE tenant_id = $tid AND status = ANY($views)`, newest first, capped at 200 rows (no paging yet; recorded as a limitation).
- **Single case:**
  - Load by id and tenant. Missing → 404 `NOT_FOUND`, which also covers other tenants.
  - Status outside the role's view → 403 `ROLE_NOT_ALLOWED`, detail "Your role (Approver) can't open this case at its current stage."
  - Replay uses the same check.
- **Why 403 and not 404 for an out-of-view case:** the console can then show the "not allowed" view the role-access spec already defines. Ids are random UUIDs, so the existence leak is negligible.

### D9. Staff console (backoffice)

- **Routes** under `apps/backoffice/app/(console)/`:
  - `cases/page.tsx`: list. A table at desktop width, stacked cards below 768 px (moved from 640 px after the design review: six columns were cramped at 640–767 px).
  - `cases/[id]/page.tsx`: case page. `?replay=1` loads the replay result on the server, so "Run replay check" is a plain link with no client state.
  - `applications/new/page.tsx` and `applications/new/actions.ts`.
- **The new application form** is `ApplicationForm` in `packages/ui/src/components/application-form.tsx`, following the AIM-1 `sign-in-form.tsx` pattern. pnpm keeps each package's dependencies separate, and only `packages/ui` depends on react-hook-form and @hookform/resolvers, so the form has to live there to avoid a manifest change.
  - It is a client component taking `options: ApplicationFormOptions`, `idempotencyKey`, `action` (the Server Action) and `initialState`.
  - It builds its Zod schema from the options (product limits come from the API, not constants) in `application-form-schema.ts`.
  - It uses native `<select>` and checkbox inputs styled like the shadcn primitives, so no new Radix packages are needed.

  `apps/backoffice/app/(console)/applications/new/page.tsx` only loads the options, generates the key and renders `ApplicationForm` with the action from `actions.ts`.
- **Idempotency key:** the page generates it on the server with `crypto.randomUUID()` and puts it in a hidden field. The Server Action forwards it, and `useFormStatus` disables "Submit application" while pending ("Running checks…"). A double-click or a retry after a network error sends the same key.
- **After submit:** on 201 or 200 → `redirect('/cases/<id>')`. On 422 → field errors are mapped onto the form. On 409 duplicate → a form-level alert with a link to the open case (its reference comes from the problem's detail and an `openApplicationId` extension field).
- **API client** (`lib/api-client.ts`): new calls with Zod response schemas, reusing `ApiProblem`. A 403 renders `NotAllowedView`; other failures render `ErrorView`, as the landing page already does.
- **Shared components** in `packages/ui`: `StatusPill`, `SimulatedBadge`, `OutcomeBanner`, `ReasonList`, `RuleResultList`, `ScoreBreakdown`, `HistoryTimeline`, `Money`.
- **Peso formatting:** `Money` uses `Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(decimalString)`. Node 22 and current browsers format decimal strings exactly, without a float. A unit test pins "189119.88" and "5253.45".

### D10. Testing approach

| Layer | Tool | What |
|---|---|---|
| Engine | Jest unit tests (base) | Table-driven: the persona table, every knockout, the band boundaries on the band function, the trigger boundaries (DTI 0.40, variance 0.15, amount 300000.00 and 300000.01), unavailable combinations, recommended terms (round down, below minimum), reason text, replay match and replay difference. |
| Lifecycle | Jest DB tests (base) | Table enforcement, actor check, version conflict with two concurrent moves, rollback when the history insert fails (forced with a deferred constraint or a failing trigger in the test schema), append-only triggers, and the `whitebank_app` grant refusals. |
| Seed | Jest DB tests (base) | Scorecard v1 content, immutability, tenant id, and a second run that changes nothing (extends the AIM-1 tests). |
| API | Jest e2e with supertest (apps/api) | Every endpoint scenario: validation messages, idempotent replay, the same-key race (`Promise.all`), the duplicate race, role table rows, out-of-view 403, 404/422 ids, fault modes through `SimulatedServiceFaults`, timeout with `SIM_SERVICE_TIMEOUT_MS=200`, replay after a scorecard v2 is inserted by the owner login, and config refusal. |
| Console | Vitest + Testing Library | Form errors and kept values, duplicate alert, submit button disabled while pending, list empty state per role, case page banners and labels, not-allowed view, 360 px layout assertions (no fixed widths; overflow classes) as in AIM-1. |

Browser journeys (Playwright) stay in AIM-10.

## Risks / Trade-offs

- **[Risk] The officer attests to verified income, so an officer could enter the declared figure to avoid the mismatch trigger.** → It is recorded with the officer's id in the decision inputs and the history. Listed as assumption A-24 and a limitation in the design notes. Document upload and OCR are out of scope (F4).
- **[Risk] Fault modes are in memory per API process, so a restart returns them to the configured start-up value.** → This is the safe default (normal unless configured). It is correct for the single API instance this MVP runs. AIM-9 decides whether the admin control persists them.
- **[Risk] A later slice adds a transition row without its guard.** → Each slice's spec states its transition rows, and the qa-tester writes one refusal test per guard. Because the table is data, the reviewer can diff it.
- **[Risk] The timeout mode makes a submit take up to `SIM_SERVICE_TIMEOUT_MS`.** → The console shows "Running checks…" with the button disabled. The default is 3 s, so the worst case stays well under the console's 10 s request timeout. The config refuses values above 10 s.
- **[Trade-off] One decision per application (unique `application_id`).** A case referred during an outage is not re-decided when the service returns. The officer reviews it in AIM-4 with the outage visible in the record.
- **[Trade-off] Visibility is by status only, with no assignment.** Within a role everyone sees the same cases (A-20); queues and ownership are AIM-17.
- **[Trade-off] The list has no paging; it is capped at 200 rows.** That is enough for the demo data. Listed as a limitation.
- **[Trade-off] Fixtures live in code, keyed by customer reference.** They are deterministic and reviewable, but adding an applicant needs a code change to give them a bureau report. Others get file depth "none".

## Migration Plan

1. The new migration runs through `prepare-database` (Compose start or `pnpm --filter @whitebank-lending-mvp/api migrate`). It touches no existing table except grants. The `down` drops the new tables, the sequence and the grants in reverse order.
2. The seed adds scorecard v1 with `ON CONFLICT DO NOTHING`, so an existing AIM-1 database gains it on the next start, with nothing else changed.
3. Rollback (local only): run `down`. No data outside the new tables is affected.

## Assumptions to carry to the design notes

These go into `docs/product/brief.md`'s assumptions log, continuing from A-23:
- **A-24:** The loan officer enters verified monthly income from the payslip they checked, because OCR is out of scope and the prototype's OCR fallback is manual entry.
- **A-25:** Scorecard v1's points are our own. They keep the prototype's characteristics, with the base and per-year points tuned to mvp-definition §3's persona scores (742 and 612).
- **A-26:** An unavailable bureau or KYC/AML service never approves and never invents a score. The case declines only on knockouts the available data can evaluate, and is otherwise referred.
- **A-27:** The recommended amount follows the prototype's formula (prototype-analysis §4.4): the lower of the requested amount and 4 × verified income, to ₱10,000. The prototype says only "rounded to ₱10,000"; we round down so a recommendation never exceeds what income supports, and store the step in scorecard v1. Below the product minimum, nothing is recommended.
- **A-28:** Case views by role are by status. The loan officer sees all cases; approvers see recommended and decided cases; loan operations and the supervisor see cases from offer acceptance onwards.
- **A-29:** Capture, submit and decide is one action. Drafts arrive with AIM-16.
- **A-30:** Fault modes are set from configuration at API start-up and held in memory. The runtime control is AIM-9.
- **A-31:** An application is open unless it is AUTO_DECLINED, DECLINED, BOOKED or DISBURSED (PRD analysis A-6). WITHDRAWN joins the closed list in AIM-15.
- **A-32:** Monthly obligations come from the simulated bureau report, not from the applicant.
