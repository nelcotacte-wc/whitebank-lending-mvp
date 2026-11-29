# Design: AIM-9 Switch simulated service modes from the admin console

## Context

See proposal.md, "Why", for the motivation. Current state on main (b78aec9):

- **The fault-mode holder.** `apps/api/src/adapters/simulated-service-faults.ts` (`SimulatedServiceFaults`) holds one mode per service in memory, for all five services. It is seeded at start-up from `SIM_CREDIT_BUREAU_MODE`, `SIM_KYC_AML_MODE`, `SIM_CORE_BANKING_MODE`, `SIM_DISBURSEMENT_MODE` and `SIM_E_SIGNATURE_MODE` (`apps/api/src/config/app-config.ts`). It refuses `timeout_after_commit` for any service except core banking (`FaultModeNotAllowedError`). Its `setMode` is the test hook the e2e tests use (`testApp.app.get(SimulatedServiceFaults)`).
- **How a call reads its mode.** Each adapter reads its service's mode once, when a call starts (`applyCapturedFaultMode`). That function's comment already anticipates a live switch (AIM-9). So a switch never makes one call act on two modes, and no adapter changes here.
- **The fault state is global.** It is per process, not per tenant. One tenant is seeded (WhiteBank). §9 already states "throttle and fault state are in memory, so one API instance".
- **The admin console.** Its only page is the landing page (`apps/admin/app/(console)/page.tsx`), which reads `GET /api/v1/admin/home`. `lib/api-client.ts` builds paths from `API_V1_BASE_PATH` and supports only GET and POST.
- **The tenant administrator.** Leo Santiago (`tenant_admin`, admin console). `Principal` carries `userId`, `tenantId`, `displayName`, `role` and `console`.
- **Append-only tables.** They use a per-table `BEFORE UPDATE OR DELETE … EXECUTE FUNCTION forbid_update_delete()` trigger, plus `GRANT SELECT, INSERT … TO whitebank_app`. See `1796169600000-AddReviewOffersAndAcceptances.ts`. The DB spec pattern is `review-offers-acceptances.db.spec.ts`.
- **What `packages/base` can reach.** It cannot import `apps/api`. Base services reach adapters only through tokens from `packages/contracts`, which `SimulatedServicesModule` provides.
- **Lane A (4b, unmerged).**
  - It adds the migrations `1796256000000`, `1796342400000` and `1796428800000`.
  - It edits `migrations/index.ts`, the console-home service and the `role-access` requirement "Roles are checked on the server for every endpoint".
  - It does not touch the fault holder, the config, `apps/admin` or `simulated-services`.
  - Its loan-booking spec already defines BOOKING_FAILED with cause unavailable, the retry with the same key, and "Timeout after commit, then a safe retry". Its tests set the core's mode through `setMode`.

## Goals / Non-Goals

**Goals:**
- A runtime switch that reuses the existing holder and the adapters' read-once behaviour, without changing any adapter.
- A record of every mode change that agrees with the live mode, across restarts too.
- Role, mode and service rules enforced in the API. The admin page only reflects them.
- Nothing in this change waits on 4b, except the booking half of the demo, the docs that describe it, the rebuilt role-access table, and removing the AIM-9 "Not built yet" entry from console-home (D8).

**Non-Goals:**
- Running more than one API instance.
- Keeping a mode across a restart.
- Modes per tenant.
- New fault modes.
- Any change to `packages/base/src/booking` or the backoffice, and any console-home change beyond D8's one gated entry.

## Decisions

### D1: The live mode stays in memory, the env var stays the start-up default, and a table records changes
- **Choice:**
  - `SimulatedServiceFaults` remains the one source of the live mode in each API instance.
  - A restart returns every service to its `SIM_*_MODE` value.
  - A new append-only table, `simulated_service_mode_changes`, records each change. It never drives the mode.
- **Alternatives:**

| Option | Survives restart | Multi-instance | Demo safety | Cost |
|---|---|---|---|---|
| **In memory, plus a change record (chosen)** | No: back to env | Each instance has its own mode (one instance today) | A restart always clears an outage left on | Small. The holder exists, and adapters stay synchronous |
| A table as the live source, read on every call | Yes | Consistent | An outage left on survives a restart and the next demo starts broken | A DB read on every simulated call. The env var's meaning changes to "seed when no row exists". Adapters become async on mode reads |
| A table as the source, cached in memory and refreshed | Yes | Eventually consistent | As above | Cache invalidation and a refresh interval for one instance |

- **Why:**
  - The brief keeps the env vars as the start-up default.
  - Its safety goal is that a demo can't leave a service in outage by accident.
  - Losing a mode on restart is the safe failure for a simulator.
  - §9 and §11 already accept in-memory state and one instance.
- **Recorded in:** a new ADR-006 (tasks group 1).

### D2: A restart that resets a mode is recorded
- **Choice:** when the API starts, the base service reads each service's most recent entry, across tenants, because the mode is global. Where that entry's "to" is not the service's start-up mode, it appends one entry for each tenant in `tenants`: source `start_up`, no user, from the recorded "to", to the start-up mode. One tenant is seeded today, so that is one entry per reset (ADR-006 R4, R5; PRD LND-NFR-007).
- **Alternatives:**
  - **Record nothing at start-up.** The record would then say "outage" while the API runs `normal`, which is the misleading state AIM-9 exists to prevent.
  - **Record every service on every start.** That adds noise. Each e2e boot would add five rows.
- **Why:** with D2, the newest entry for a service always ends in its live mode, as long as only the admin endpoint changes it. Calling `SimulatedServiceFaults.setMode` directly (tests only) bypasses the record; production changes go through the port, via `SimulatedServiceModesService.change`, which records first.

### D3: A contracts port for the switch; the record lives in packages/base
- **`packages/contracts`:**
  - `SIMULATED_SERVICE_FAULT_MODES`, a `Record<ServiceName, readonly FaultMode[]>` that moves the allowed-mode lists out of `apps/api`. `apps/api` re-exports the existing names, so its imports keep working.
  - The `FaultMode` type.
  - A `SimulatedServiceModeSwitch` port, `{ currentMode(s), startUpMode(s), setMode(s, m) }`, with its token `SIMULATED_SERVICE_MODE_SWITCH`.
- **`SimulatedServiceFaults`** implements the port. It keeps its seed as `startUpMode`, and `SimulatedServicesModule` provides the token.
- **`packages/base/src/simulated-service-modes/`:**
  - the entity and repository;
  - `SimulatedServiceModesService`, which handles `list`, `change`, `listChanges` and the start-up reconciliation (D2);
  - the DTOs and the module.
- **The controller** lives in `apps/api/src/simulated-services/simulated-service-modes.controller.ts`, beside the other controllers, with `@Access({ console: Console.Admin, roles: [Role.TenantAdmin] })` on the class.
- **Alternatives:**
  - Put everything in `apps/api`. That puts a table and its migration outside `packages/base`, against AGENTS.md "Where to edit".
  - Let base import the holder. The package boundary forbids that.

### D4: The endpoints and their validation

| Route | Body | Answers |
|---|---|---|
| `GET /api/v1/admin/simulated-services` | — | 200: `{ services: [{ service, name, simulated: true, mode, startUpMode, allowedModes, lastChange }] }`, in a fixed order: bureau, KYC/AML, e-signature, core banking, disbursement. `lastChange` is the caller's tenant's newest entry for that service, or null |
| `PUT /api/v1/admin/simulated-services/:service/mode` | `{ mode }` | 200: the service's row. 404 for an unknown `:service`. 422 for a missing, unknown or disallowed mode, or an extra field |
| `GET /api/v1/admin/simulated-services/mode-changes` | — | 200: `{ changes: [...] }`, newest first, at most 50 |

- **Path validation:** `:service` is checked against the five names by a small pipe or a guard in the service. An unknown name gets `NotFoundError` (404 `NOT_FOUND`).
- **Body validation:**
  - The DTO checks `mode` with `@IsIn(all four modes)`, and the global pipe rejects unknown fields, so these get 422 from the existing validation pipe.
  - Whether the service allows the mode depends on the path. The service checks it against `SIMULATED_SERVICE_FAULT_MODES[service]` and throws `ValidationFailedError` with `errors: [{ field: 'mode', … }]`. The 422 shape matches api-errors.
- **PUT, and no idempotency key:**
  - PUT sets an absolute target, so a repeat with the same mode is a no-op: 200 and no record (spec "Setting the mode a service already has").
  - AGENTS.md requires idempotency keys for submit, approve, book and disburse. A mode switch is a simulator control, not a lending action.
- **Response labels:** every row carries `simulated: true` and the provider name the adapters already use.

### D5: One change at a time per process, with the record written before the mode is applied
- **Choice:** `change(principal, service, mode)` runs inside an in-process lock: a promise chain per service. Inside the lock it:
  1. reads `from = currentMode(service)`;
  2. returns the unchanged row if `from === mode`;
  3. inserts the entry in its own transaction;
  4. after the commit, calls `setMode(service, mode)`;
  5. returns the row.
- **What this guarantees:**
  - If the insert fails, the mode is unchanged and the caller gets a problem detail.
  - Because changes are serialised, each entry's "from" is the previous entry's "to" (spec "Two changes arrive together").
- **Alternative:** a Postgres advisory lock. That is only needed with several instances, which D1 already rules out.
- **Limitation:** a crash between the commit and `setMode` leaves a record of a change that was not applied. The restart that follows resets the mode, and D2 appends the reset, so the record ends true.

### D6: The table
- **Table:** `simulated_service_mode_changes`, created by migration `1796515200000-AddSimulatedServiceModeChanges`.
- **Columns:**
  - `id uuid` primary key;
  - `service text`, checked against the five names;
  - `from_mode` and `to_mode text`, checked against the four modes, with `from_mode <> to_mode`;
  - `source text`, checked `in ('tenant_admin','start_up')`;
  - `changed_by_user_id uuid null`, with a foreign key to staff users;
  - `changed_by_role text null`;
  - `tenant_id uuid not null`, with a foreign key to `tenants` (PRD LND-NFR-007: a tenant identifier on every record);
  - `changed_at timestamptz default now()`.
- **Database checks:**
  - `source = 'tenant_admin'` requires a user and a role.
  - `source = 'start_up'` requires both to be null.
  - Every entry has a tenant, whatever its source.
  - `to_mode = 'timeout_after_commit'` requires `service = 'core_banking'`, and so does `from_mode`.
- **Indexes:** `(tenant_id, changed_at desc)` for the tenant's list, and `(service, changed_at desc)` for the start-up check across tenants.
- **Immutability:** a `forbid_update_delete` trigger, and `GRANT SELECT, INSERT` to `whitebank_app`.
- **Tests:** the reset helper that truncates tables adds this one.
- **Tenant:** modes are global (Non-Goals), but every entry carries a tenant. `listChanges` returns only the caller's tenant's entries (ADR-006 R5).

### D7: The admin page
- **Layout:** the console landing page keeps `LandingView` and gains a "Simulated services" section underneath. There is no new route, so the modes are visible as soon as Leo signs in. The section loads `GET …/simulated-services` and `…/mode-changes` server-side.
- **Each service** is a `Card` with:
  - a `SimulatedBadge`;
  - the service name;
  - a mode pill: neutral for Normal, warning for any other mode;
  - "Starts as: <mode>";
  - a `Select` that lists only `allowedModes`;
  - an Apply button, disabled while a request is pending or while the chosen mode is the current one.
- **Warning:** an `Alert` at the top names each non-normal service.
- **Confirmation:** choosing a non-normal mode opens `ConfirmDialog` with a fixed sentence per mode (`simulated-service-text.ts`):
  - outage: "Calls to the simulated <name> will fail at once until you switch it back." The bureau's sentence adds "New applications will be referred.";
  - timeout: "Calls to the simulated <name> will get no answer until the service timeout passes.";
  - timeout after commit: "The simulated core will store each booking but give no answer. A retry with the same key is safe."
- **Applying a change:** a Server Action calls the PUT through `api-client`, which is widened to PUT, then revalidates the page.
- **Errors:** a 401 from any call redirects to `/session/end`. A failed landing call keeps the existing `ErrorView` and `NotAllowedView`. A failed modes or changes call shows its message and request id in an `Alert` inside the section, and the landing view stays.
- **Recent changes:** a list, newest first, with "API start-up" as the actor for `start_up` entries.
- **Widths:** single column at phone width, two columns from `md`.
- **Deviations and review fixes (groups 5 and 9):**
  - The top warning is `NonNormalWarning`, passed to `LandingView`'s new `notice` slot, so it is the first thing inside `<main>`, before the heading. The section is passed as `LandingView`'s new `children`, at the end of `<main>`. Both slots are optional, and other callers are unchanged.
  - The warning is `Alert variant="attention"`, a new variant on the info-soft tokens that `StatusPill` uses for attention, announced with `role="status"`. Failed requests keep the destructive alert.
  - The mode pill uses a new shared `TonePill` (neutral or attention, with an icon). `StatusPill` is typed to application statuses, and admin has no icon library of its own.
  - Card titles are h3 (`CardTitle` takes `as`), so the headings run h1, h2 for the section, then h3.
  - Each card has a `role="status"` line ("Applying…", then "<service> is now <mode>."), and its heading takes focus while pending and after the response. The chosen mode resets when the live mode changes. The card is not keyed on its mode, because remounting on success would drop the status line and focus.
  - The change list is local to `apps/admin`, not the shared `HistoryTimeline`, which is typed to case events. Follow-up: make the timeline item generic in `packages/ui`.
  - The Server Action validates its input with Zod from the core name lists, and rethrows any error that is not an API problem, so the page's error boundary shows it.
  - `ConfirmDialog`'s confirm button stays primary for disruptive switches. A destructive variant would change the booking dialogs too. Follow-up.

### D8: Gate and the booking half of the demo
- **Gate:** tasks group 1 opens with the human merging 4b's main into this branch. The specs, the record, the endpoints and the admin page don't wait for it.
- **After the merge:**
  1. Rebuild the `role-access` delta from the merged spec, adding the three rows to 4b's table.
  2. Renumber nothing: AIM-9's migration timestamp already follows 4b's.
  3. Add one API e2e test for "Failure demo through the admin switch". It drives the switch through the HTTP endpoint and the booking through 4b's endpoints.
  4. Write the README demo.
  5. Remove `{ key: 'simulated-services', … item: 'AIM-9' }` from `UPCOMING_FEATURES.admin` in `console-home.service.ts`. The admin list becomes empty. Update `console-home.service.spec.ts`: the tenant administrator's upcoming list no longer names AIM-9 (G-41). This is the only console-home edit. It is made after the merge, on 4b's version of the file.
- No booking code changes. If the e2e test shows a booking defect, it goes back to lane A's owner, and this change doesn't fix it.

### D9: ADR-006, not an ADR-003 amendment
- **ADR-003's scope:** it decides booking and payout rules (R1 to R8). AIM-9 changes none of them. It only provides a way to trigger the core's existing modes.
- **ADR-006's scope:** "Simulated service modes at runtime". Each rule is grounded in the PRD, then the prototype, then the mechanics, as ADR-003 does. It covers:
  - R1: a fault mode is a simulator control (LND-IH-007), not tenant configuration, so it has no maker-checker or versioning (LND-PC-005, LND-WF-005), as in the prototype's switch;
  - D1, D2 and D5's limitation;
  - a tenant on every entry (LND-NFR-007);
  - partial coverage of LND-IH-007, IH-008, IH-003 and PLT-004.

  It is drafted in group 1 as Proposed. The product owner accepts it before any code.
- **Related records:** A-30 and A-19 in `docs/product/brief.md` are updated to point to it (product-analyst).

### D10: A rate limit on mode changes (added 2026-11-29, product owner)
- **Choice:** a named throttler, `mode_change`, on the PUT route only: 10 requests per administrator (tracked by the session's user id, not the network address) within 60 seconds. `ClockThrottlerStorage` counts in fixed 60-second windows, as the sign-in throttle does, so up to 20 changes can fall within one 60-second span that straddles two windows; the spec wording ("within 60 seconds", as staff-sign-in) matches that. It reuses the existing `ThrottlerModule` and its `ClockThrottlerStorage`, so tests move the clock instead of waiting. The guard runs after the role check and before validation, so every accepted-role request counts, including a refused or a no-op one, and an over-limit request reaches neither the service nor the record.
- **Answer:** 429 `TOO_MANY_MODE_CHANGES` as a problem detail, a new code in `packages/core/src/api/problem-codes.ts`, with a plain `Retry-After` header and no `X-RateLimit-*` headers, as the sign-in throttle does. `problem-details.filter.ts` maps an untyped 429 to `TOO_MANY_SIGN_IN_ATTEMPTS`, so the new guard throws its own typed domain error carrying the new code; the filter's existing sign-in behaviour and its test stay as they are.
- **Reads** (`GET` list and `GET mode-changes`) are not limited.
- **Why:** the security review found nothing stops a script holding an admin token from toggling without limit, and each toggle adds a permanent row to an append-only table. The product owner made the limit a must. Ten a minute is far above a demo's pace.
- **Admin console:** the card already shows the API's problem sentence; the 429 detail says what happened and to wait.
- **Alternative:** a limit per service. Rejected: a script could still cycle the five services.

### D11: The database ties an entry's administrator to its tenant (added 2026-11-29, product owner)
- **Choice:** a new migration, `1796601600000-TieModeChangeActorToTenant`, rather than an edit to `1796515200000`, which is already applied to the test databases. It:
  1. adds `UNIQUE (id, tenant_id)` on `staff_users` (`staff_users_id_tenant_key`), which a composite foreign key needs;
  2. replaces the single-column foreign key on `changed_by_user_id` with `FOREIGN KEY (changed_by_user_id, tenant_id) REFERENCES staff_users (id, tenant_id)`.

  A start-up entry has no user, so under `MATCH SIMPLE` the key is not checked for it, and the existing check already requires both columns empty for `start_up`.
- **Why:** the server already takes both values from the session, so this is defence in depth (security review, low). It mirrors `loan_accounts_id_tenant_key` in the core schema.
- **Down:** restores the single-column key and drops the unique constraint.

## Risks / Trade-offs

- [A mode is per instance, so a second API instance would disagree] → One instance is the stated limit in §9 and §11. ADR-006 says that more than one instance needs a shared store.
- [Calling `SimulatedServiceFaults.setMode` directly bypasses the record] → Only tests call it directly, and the class comment and `docs/simulated-core.md` say so. Production reaches it only through the port, from `SimulatedServiceModesService.change`, after the entry is committed.
- [A crash between the commit and `setMode`] → D5: the restart resets the mode, and D2 records the reset.
- [A merge conflict in `migrations/index.ts` and in the `role-access` delta with 4b] → Expected and named in the proposal. The human resolves the index by keeping both lists in timestamp order, and the delta is rebuilt after the merge (D8).
- [Every e2e boot runs the start-up reconciliation against the shared test DB] → It writes only when the last entry differs. Tests truncate the table in their reset, and each worktree uses its own `TEST_DB_NAME`.
- [An admin leaves core in `timeout_after_commit` and bookings hang until the deadline] → The page's top warning, the confirmation text, and the restart default.
- [Global modes affect every tenant, but each tenant's record shows only its own administrator's changes] → One tenant is seeded. ADR-006 R5 states this. Per-tenant modes come with per-tenant providers in phase 2.
- [A reader takes the mode switch for configuration and expects maker-checker (LND-PC-005, WF-005)] → ADR-006 R1 says why it isn't, citing LND-IH-007 and the prototype. The design notes repeat it.

## Migration Plan

- Two additive migrations: `1796515200000` creates the table (D6), and `1796601600000` ties the actor to the tenant (D11). Rollback runs their `down`s in reverse: restore the single-column key and drop the `staff_users` unique constraint, then drop the trigger and the table. Nothing else depends on the table or the new constraint.
- No data migration is needed.
- The env vars and their defaults are unchanged.
