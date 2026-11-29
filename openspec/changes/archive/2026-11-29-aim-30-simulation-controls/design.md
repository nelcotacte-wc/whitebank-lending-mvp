# Design: AIM-30 Make the simulation controls removable

## Context

See proposal.md, "Why". Current state on main (97107a3, AIM-9 merged as PR #15):

- **`AppModule.forRoot(config)`** builds the controller list at start-up. `SimulatedServiceModesController` is always in it, with `ModeChangeThrottlerGuard` on its PUT. `SimulatedServiceModesModule.register({ switchModule })` provides the record service and the start-up reset.
- **`loadAppConfig`** (`apps/api/src/config/app-config.ts`) already:
  - reads `NODE_ENV` into `Environment` (`development`, `test`, `production`);
  - refuses to start on bad values, naming the variable without printing its value (`EnvReader.problem`);
  - knows production for the JWT secret rule.
- **Unknown routes** answer 404 `NOT_FOUND` as a problem detail (api-errors, ADR-005 R5). The route audit runs over registered controllers only.
- **The admin console's simulation files** sit loose in `apps/admin/app/(console)/`: `simulated-services-section.tsx`, `simulated-service-card.tsx`, `mode-pill.tsx`, `non-normal-warning.tsx`, `simulated-service-text.ts`, and `simulated-services.scenarios.test.tsx`. `actions.ts` holds both `signOutAction` and `setSimulatedServiceModeAction`, and `page.tsx` loads the modes and the changes.
- **The admin api-client** maps any non-2xx problem to `ApiProblem` with its `status` and `code`.
- **Overlap:** the AIM-28/29 worktree is reworking `apps/admin` and `packages/ui`.

## Goals / Non-Goals

**Goals:**
- One start-up setting that removes the control surface (routes and UI), and that production cannot turn on.
- Simulation files grouped so that removal is a short, documented list.
- No behaviour change while the controls are on.

**Non-Goals:**
- Removing the controls.
- A provider-mode setting (LND-IH-008).
- A general feature-flag system (LND-PLT-006).
- Hiding the fault modes themselves (`SIM_*_MODE`) or the adapters.
- Any change to `packages/base`, `packages/core`, `packages/ui` or migrations.

## Decisions

### D1: `SIM_CONTROLS_ENABLED`, defaulting from the environment
- **Values:** `true` or `false` (trimmed; case-sensitive like the other settings). Blank or unset means:
  - `true` unless `NODE_ENV=production`;
  - `false` in production.
- **Refusals at start-up:**
  - `true` in production stops the API ("SIM_CONTROLS_ENABLED cannot be true in production").
  - Any other value stops it ("SIM_CONTROLS_ENABLED must be true or false").

  Neither message prints the value.
- **Config shape:** `AppConfig.simulationControls: { enabled: boolean }`.
- **Alternatives:**
  - A plain boolean defaulting to `true` everywhere: production would get the switch unless someone remembers to turn it off.
  - Deriving it from `NODE_ENV` with no setting: a demo environment run as production could never get it, and tests couldn't turn it off.

  The chosen rule enforces ADR-006 R1 and still lets any non-production environment opt out.

### D2: The API drops the controller, not just the guard
- **Choice:** `AppModule.forRoot` lists `SimulatedServiceModesController` only when `config.simulationControls.enabled`. The routes then don't exist, so they get the standard 404 `NOT_FOUND` with no special code path.
- **What stays registered:**
  - The record module stays, so its start-up reset keeps the record true if modes changed before the setting was turned off.
  - The `mode_change` throttler stays configured; it is unused while the routes are absent.
- **Alternative:** a guard answering 403 or 404 while off. That keeps a code path that answers for a feature that isn't there, and the route audit would still list it.
- **Role-access table:** the three rows describe the routes while they are served. The route audit and the access e2e run in `test`, where the default is on.

### D3: The admin console reads "off" from the API
- **Choice:**
  - `page.tsx` keeps loading the list first. If it answers 404 `NOT_FOUND`, the section renders one `role="status"` note: "Simulation controls are off in this environment." followed by "Each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here."
  - It then makes no changes call, shows no cards and no top warning.
  - Any other problem keeps the existing handling.
- **Alternative:** the admin server reads its own env var. That gives two settings that can disagree. The API stays the one source, as with roles.
- **Wording:** the note is new. It changes no existing label or role that tests assert. It also says each simulated service still runs in the mode it was started with, so a fault set by `SIM_*_MODE` is labelled rather than hidden (AGENTS.md: limitations are labelled, never hidden).

### D4: One private folder for the admin simulation files
- **Folder:** `apps/admin/app/(console)/_simulation/`. A leading underscore is the Next.js App Router's private-folder convention, so the folder never becomes a route.
- **Contents:** the section, card, mode pill, warning, text module and scenario tests, plus a new `actions.ts` holding `setSimulatedServiceModeAction`, moved out of the console's `actions.ts`. An `index.ts` exports what `page.tsx` needs.
- **Not moved:** `page.tsx` keeps the loader and the 401 handling. `signOutAction` stays in the console's `actions.ts`.
- **Rule:** imports update; no other code changes, and tests move with their files. One exception, found while running the moved tests: two AIM-9 tests asserted the empty status line straight after a refusal appeared, and failed about one run in six, because the refusal can render a moment before the transition ends. Both now wait for the settled status line, with the assertion unchanged: "keeps the status line empty and moves focus to the card heading, as for any other refusal" and "says the problem sentence in the card alert after a refusal, with no \"is now\" line, and focus on the heading".

### D5: The removal guide
`docs/simulated-core.md` gains "Removing the simulation controls". It lists:
1. setting `SIM_CONTROLS_ENABLED=false` (no code change);
2. to remove the code:
   - delete `apps/api/src/simulated-services/`, `packages/base/src/simulated-service-modes/` and `apps/admin/app/(console)/_simulation/`;
   - remove their wiring lines in `app.module.ts`, `packages/base/src/index.ts`, `database-config.ts`, `test-database.ts`, the core view types and problem code, the contracts switch port and token (`SimulatedServiceModeSwitch`, `SIMULATED_SERVICE_MODE_SWITCH`; `FaultMode` and `SIMULATED_SERVICE_FAULT_MODES` stay, because the adapters use them), the switch provider in `simulated-services.module.ts`, `MODE_CHANGE_THROTTLE` and the guard, the admin api-client calls, and `page.tsx`;
   - add a migration that drops `simulated_service_mode_changes` and the `staff_users_id_tenant_key` constraint. An applied migration is never edited.

The adapters, `SIM_*_MODE` and `SimulatedServiceFaults` stay, because lending still needs simulated providers. The guide is checked by grep for every path it names.

### D6: ADR-006 amendment
A dated amendment: R1's "a switch that exists only outside production" is now enforced by `SIM_CONTROLS_ENABLED` (D1). It also cites LND-IH-007, IH-008 and PLT-006.

## Risks / Trade-offs

- [Merge conflict with AIM-28/29 on the moved admin files] → the move is a pure rename plus imports. Whichever lands second replays its edits onto the new paths, and the proposal names this.
- [A 404 from a misrouted request is read as "off"] → only the list endpoint's `NOT_FOUND` is read that way. A wrong base path would also break the landing call, which already shows the error view.
- [A production-like demo needs the switch] → set `NODE_ENV=development`. Production refusing it is the point.
- [Tests boot the API under `test`] → the default is on, so AIM-9's suites run unchanged. New tests boot with `SIM_CONTROLS_ENABLED=false`, and a unit test covers production.

## Migration Plan

No database change. Deploying is setting the variable or leaving it unset. Rollback is the previous build.
