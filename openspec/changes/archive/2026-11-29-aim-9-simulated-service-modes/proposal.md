# Proposal: AIM-9 Switch simulated service modes from the admin console

## Why

The mechanics require an outage or timeout trigger for every simulated service, and a demonstrable failure with a safe retry (capability 6). Today each mode is set only from an environment variable when the API starts (assumption A-30). To show a failure in the demo, someone has to restart the API with a different variable, and nothing records that the mode changed. A-19 places the trigger in the admin console, behind the tenant administrator role. AIM-9 (BACKLOG.md, Must) delivers that control.

Slice 4b (lane A, `feat/AIM-7-8-lending-booking`, not merged yet) narrowed AIM-9's scope. 4b builds the booking half: the booking exception, the retry with the same key, and the handling of `timeout_after_commit`. Bureau outage → referral has been on main since slice 2. What AIM-9 keeps is the runtime switch, its record, the admin page, and a demo path that uses them.

## What Changes

- **Admin endpoints under `/api/v1/admin/simulated-services`, for the tenant administrator only**, enforced on the server:
  - read each simulated service's current mode, its start-up mode and the modes it allows;
  - change one service's mode while the API runs, with no restart;
  - read the record of mode changes.

  Every staff role gets 403 `ROLE_NOT_ALLOWED`. An unknown mode, or a mode the service does not have (such as `timeout_after_commit` for the credit bureau), gets 422 `VALIDATION_FAILED`. An unknown service gets 404. The route-access audit covers the new routes like any other.
- **The five services:** `credit_bureau`, `kyc_aml`, `core_banking` (including `timeout_after_commit`), `disbursement` and `e_signature`. The allowed modes are unchanged from today's start-up rules.
- **The live mode stays in memory in each API instance** (the existing `SimulatedServiceFaults` holder). The `SIM_*_MODE` variables stay the start-up default, and a restart returns every service to it. A change does not survive a restart. This is deliberate: a restart can never leave a service in outage by accident. design.md D1 states the trade-off against a table-backed mode.
- **An append-only record of every mode change**: tenant, service, from, to, when, and who (user and role). Every entry carries a tenant (PRD LND-NFR-007). A restart that returns a service to its start-up mode is recorded too, for each tenant, with the start-up configuration as its source, so the record always matches what the API is doing (LND-PLT-004 covers system actions).
- **Rate limit:** at most 10 mode changes per administrator per minute; over the limit gets 429 `TOO_MANY_MODE_CHANGES` and records nothing (design D10, ADR-006 amendment 2026-11-29). Reads are not limited.
- **Database hardening:** a new migration ties each entry's administrator to the entry's tenant with a composite foreign key (design D11).
- **No maker-checker on a switch.** A fault mode is a simulator control (LND-IH-007), not tenant configuration (LND-PC-005, LND-WF-005). It takes effect at once and is recorded, as the prototype's "Simulate outage" does. ADR-006 R1 states the trade-off. Setting the mode a service already has records nothing. The database refuses any update or delete.
- **Admin console page:**
  - each service's current mode, labelled "Simulated", with its start-up default;
  - a warning at the top whenever any service is not `normal`;
  - a control to switch each service's mode, with a confirmation before a mode that makes calls fail;
  - the recent mode changes.

  It works at phone and desktop width.
- **Calls already running keep their mode.** A call reads its service's mode once, when it starts, so a switch applies to calls that start after it. The adapters already behave this way.
- **Unchanged:** the "Simulated" labels on results, case pages and the decision record. The decision record already stores an unavailable service's cause.
- **Docs:** a short demo path in the README.
  - Switch the bureau to outage, capture an application, and see it Referred, with the bureau shown as unavailable.
  - Switch core banking to `timeout_after_commit`, check a booking, and see the exception. Switch core banking back to `normal`, retry, and see the loan booked once.

  `docs/simulated-core.md` loses its "no HTTP endpoint" note. The booking steps are written and tested only after 4b is on this branch.
- **Gate:** before any work touches the booking-exception screens, `packages/base/src/booking` or console-home, slice 4b must be on main and merged into this branch. The human runs that merge (a merge, not a rebase). This change plans no edit to the booking code or the booking-exception screens. It makes one gated edit to console-home: the admin landing page lists "Simulated service controls (AIM-9)" as "Not built yet", and that entry is removed once the control exists (G-41). The gate also covers the booking half of the demo test, its docs, and the rebuilt role-access table. The admin control, the endpoints and the mode store can be built before it.
- **ADR:** a new ADR-006, "Simulated service modes at runtime", records D1 (where the mode lives, the restart rule and the record). ADR-003 needs no amendment. It decides booking and payout rules, not how fault modes are set, and AIM-9 changes none of its rules. The proposal-verifier is asked to judge this.

## Capabilities

### New Capabilities
- `simulated-service-modes`: covers how the tenant administrator sees and changes each simulated service's fault mode while the API runs:
  - who may read and change modes, and which modes each service allows;
  - when a change takes effect, and what a restart does;
  - the append-only record of changes;
  - what the admin page shows.

### Modified Capabilities
- `simulated-services`: "Each simulated service can be switched to an outage or a timeout" changes. It now says the mode is set at start-up as a default, and can be changed while the API runs (simulated-service-modes). The other requirements are unchanged. The start-up requirements in `simulated-core-banking`, `simulated-disbursement` and `simulated-e-signature` still hold as written: they describe the start-up value, which stays the default. So those specs do not change.
- `role-access`: the endpoint table in "Roles are checked on the server for every endpoint" gains the three new admin rows, tenant administrator only. Lane A's 4b change modifies the same requirement, so this delta is rebuilt from the merged spec after the gate (tasks group 1).

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `packages/contracts` | Each service's allowed fault modes become shared constants, and a `SimulatedServiceModeSwitch` port with its injection token is added. `packages/base` cannot import `apps/api`, so the record service reaches the in-memory holder through this port. |
| `packages/base` | New `simulated-service-modes/` module: the record entity, the service that records a change and then applies it, the start-up reconciliation, and the DTOs. A new migration creates the append-only `simulated_service_mode_changes` table with INSERT-only grants for `whitebank_app`; a second ties each entry's administrator to its tenant (D11). |
| `apps/api` | `SimulatedServiceFaults` implements the port and exposes each service's start-up mode, and `simulated-service-faults.ts` re-exports the constants. A new admin controller serves the three routes. The module is wired in `app.module.ts`. E2E tests are added. |
| `apps/admin` | A simulated-services section on the console page, Server Actions to change a mode, and `lib/api-client.ts` gets PUT support and three calls. |
| `packages/ui` | Probably nothing new: `StatusPill`, `SimulatedBadge`, `ConfirmDialog`, `Select`, `Alert`, `Card` and `HistoryTimeline` exist. |
| `packages/core` | API types for the responses in `src/api/`. |
| `packages/base/src/consoles` (gated) | After the 4b merge only: remove the AIM-9 entry from the admin "Not built yet" list in `console-home.service.ts` and update its spec (G-41). |
| Docs | README demo path and the fault-mode section, `docs/simulated-core.md`, ADR-006, the AIM-9 BACKLOG.md entry (product-analyst), and the AI evidence log. |

**Not touched:** `packages/base/src/booking` (4b), the console-home endpoints and everything in console-home except the gated entry above, the backoffice app, the decisioning code, and the adapters' fault behaviour.

**Architecture (docs/architecture/):**
- **Implements:**
  - §2, the admin container: "simulated fault switches".
  - §4, the fault switch per service.
  - §8c and §8d, the core-timeout and bureau-outage flows, now triggered at runtime.
  - §9, the "Fault switches: admin console, tenant administrator only" control.
  - the known limit "fault state is in memory, so one API instance" (§9, §11), which this change keeps.
- **Delivery view:** the row "Admin fault switch, booking exception view, failure demo (AIM-9)". The booking exception view moved to 4b. AIM-9 delivers the switch and the demo.
- **Gaps:**
  - Closes A-30 (start-up only) as the runtime control.
  - Touches G-27 (audit beyond case history): mode changes are now recorded, but sign-ins and reads are still not, so G-27 stays open.
  - The demo follows G-30: the outage-referred case can only be declined, and the docs say so.
  - G-11's retry actor is as ADR-003 decides (loan operations), and the demo uses it.
  - G-41 (built features listed as "Not built yet"): the AIM-9 entry is removed in a gated task. The backoffice entries stay with 4b or a fix item.
- **Departure:** none.

**API:** three new routes, all under `/api/v1/admin/`. No existing route changes.

**Database:** one new table in the lending schema, using migration timestamp `1796515200000`, after 4b's last (`1796428800000-ScopeBookingRequestKeysByTenant`), and a second migration, `1796601600000`, that adds `UNIQUE (id, tenant_id)` on `staff_users` and a composite foreign key from each entry's administrator and tenant (D11). 4b is already on this branch (task 1.1), so `migrations/index.ts` gets two more lines, with no conflict.

**API additions (D10):** a `mode_change` throttler on the PUT route and a new problem code, `TOO_MANY_MODE_CHANGES` (429), in `packages/core/src/api/problem-codes.ts`.

**Dependencies:** none added.

**Overlap with other work in flight:**
- Lane A (4b) edits `migrations/index.ts`, console-home and the `role-access` requirement this change also modifies. AIM-9's console-home edit waits for the merge, so it cannot conflict.
- Lane A does not edit `simulated-service-faults.ts`, `app-config.ts`, `apps/admin` or `simulated-services`.

**Non-negotiables exercised:**
- Role rules are enforced in the API, and the UI only reflects them.
- Every change is recorded in an append-only table.
- Simulated services stay labelled.
- Errors say what happened and what to do.
- Tests cover success, invalid input and unauthorized calls.

**Out of scope:**
- Showing modes to staff in the backoffice: it would touch console-home, and the brief doesn't ask for it.
- Keeping a mode across restarts.
- Different modes per tenant: the simulators serve every tenant.
- Changing every service in one call.
- Latency or malformed-reply modes.
- A re-check for outage-referred cases (G-30, AIM-14).
