# Proposal: AIM-30 Make the simulation controls removable

## Why

The simulated services are development, demo and test infrastructure (PRD LND-IH-007), and AIM-9's runtime fault switch exists so a demo can show a failure. ADR-006 R1 justified having no maker-checker on that switch because it "exists only outside production", but nothing enforces that. The switch is also spread across five layers, and the admin files sit loose among the console's own pages. AIM-30 (BACKLOG.md, Should) puts the whole simulation control surface behind one setting that production cannot turn on, groups the admin files into one folder, and documents exactly how to remove the controls when real providers arrive.

## What Changes

- **One setting, `SIM_CONTROLS_ENABLED`** (`true` or `false`), read when the API starts:
  - unset means on outside production and off in production;
  - `true` with `NODE_ENV=production` stops the API from starting, naming the variable and not printing its value;
  - any other value also stops the API from starting.
- **When the controls are off:**
  - the three admin endpoints (`GET /api/v1/admin/simulated-services`, `PUT …/:service/mode`, `GET …/mode-changes`) are not served, and answer 404 `NOT_FOUND` like any unknown path, for every role;
  - the admin console shows "Simulation controls are off in this environment." in place of the cards, with no warning and no change list;
  - the simulated services themselves still run, labelled as before, with the modes set by `SIM_*_MODE` at start-up. The record and its start-up reset are unchanged.
- **When the controls are on**, everything behaves as AIM-9 shipped it.
- **One admin folder:** the simulation files in `apps/admin/app/(console)/` move into a private folder, `_simulation/`, including the mode-change Server Action and the scenario tests. `page.tsx` keeps a single import from that folder. There is no behaviour change from the move.
- **Removal guide** in `docs/simulated-core.md`: the folders to delete in each layer, the wiring lines to remove, and the new migration that would drop the record table. The runtime fault modes and adapters stay, since the lending flow still needs simulated providers.
- **ADR-006 amendment:** R1's "only outside production" becomes an enforced rule.
- **Docs:** README (the setting, and what the admin page shows when it is off), `.env.example` (the variable, commented with its default).

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `simulated-service-modes`: adds requirements for switching the simulation controls off with one setting, and for checking that setting when the API starts. The existing requirements apply while the controls are on.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `apps/api/src/config/app-config.ts` | Reads and checks `SIM_CONTROLS_ENABLED` against `NODE_ENV`. |
| `apps/api/src/app.module.ts` | Registers `SimulatedServiceModesController` only when the controls are on. |
| `apps/api/test/support/test-app.ts`, `apps/api/test/route-access.e2e-spec.ts` | Pin the setting blank, so a shell-exported value can't turn the controls off under the existing suites. |
| `compose.yaml` | Passes `SIM_CONTROLS_ENABLED` to the api service. |
| `apps/admin/app/(console)/` | Moves the simulation files into `_simulation/`. The section shows the "off" note when the list endpoint answers 404 `NOT_FOUND`. |
| `docs/simulated-core.md`, README, `.env.example`, ADR-006 | The removal guide, the setting, and the amendment. |

**Not touched:**
- `packages/base` (the record and its start-up reset stay as they are);
- `packages/contracts`, `packages/core` and `packages/ui`;
- the adapters and the lending flow;
- `apps/backoffice`;
- every migration.

**API:** no new route. When the setting is off, the three existing admin routes aren't served.

**Database:** no change.

**Dependencies:** none added.

**Architecture (docs/architecture/):**
- Implements §9 "Fault switches" with an enforced environment rule, and §4 (simulators behind ports, now with removable controls).
- It narrows the trade-off in ADR-006 R1.
- Gaps: closes none, and opens none.

**Overlap with other work in flight:**
- The AIM-28/29 worktree (`feat/AIM-28-29-ui-ux-hardening`) is changing `apps/admin` and `packages/ui`.
- Moving the admin files will conflict if AIM-28/29 edits the same files. Whichever lands second takes main and replays its admin edits onto the moved paths.
- AIM-30 doesn't touch `packages/ui`.

**Non-negotiables exercised:**
- Rules are enforced in the API: the routes are absent, not just hidden in the UI.
- Simulated services stay labelled.
- Incomplete or switched-off functionality is labelled.
- Configuration is checked at start-up, without printing values.

**Out of scope:**
- Removing the controls themselves.
- A provider mode setting (simulated, sandbox or live; LND-IH-008).
- Feature flags in general (LND-PLT-006).
- Per-tenant control settings.
