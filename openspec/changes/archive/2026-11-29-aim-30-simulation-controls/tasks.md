# Tasks: AIM-30 Make the simulation controls removable

**Before any code:** task 1.1 (proposal-verifier APPROVE) and task 1.2 (ADR-006 amendment accepted) come first.

**Agents follow AGENTS.md "Where to edit":**
- backend-dev: `apps/api`.
- frontend-dev: `apps/admin`.
- qa-tester: tests from the Scenarios.
- documenter: README and `docs/simulated-core.md`.
- The main session edits ADRs and `.env.example`.

**Commands in this worktree:**
- Run `pnpm install --frozen-lockfile` and `pnpm turbo run build` first.
- Then `pnpm turbo run typecheck lint`.
- The base and API suites run one after the other, never at the same time: `TEST_DB_NAME=whitebank_test_base_aim30 pnpm --filter @whitebank-lending-mvp/base test` and `TEST_DB_NAME=whitebank_test_aim30 pnpm --filter @whitebank-lending-mvp/api test`.
- Then the rest: `pnpm turbo run test --filter='!@whitebank-lending-mvp/base' --filter='!@whitebank-lending-mvp/api'`.
- Postgres is the main checkout's on `localhost:5433`. Do not start Docker without asking the human.

**Never** stage, commit or push, add a dependency, or delete or weaken a test.

**Commits:** the human commits, one per layer, each with `[AIM-30]`.

## 1. Approval and baseline [main session, human]

- [x] 1.1 [proposal-verifier] Check this change against AGENTS.md, docs/adr/ (ADR-006) and openspec/specs/. Verify: APPROVE.
- [x] 1.2 [main session, human] Add an ADR-006 amendment (design D6) and have the product owner accept it. Verify: the amendment is dated and accepted.
- [x] 1.3 [main session] Install, build and run every suite once on unchanged main. Verify: all pass; record the counts.

## 2. API: the setting and the conditional controller [backend-dev]

- [x] 2.1 `apps/api/src/config/app-config.ts`: read `SIM_CONTROLS_ENABLED` per design D1 into `AppConfig.simulationControls.enabled`, with the two start-up refusals naming the variable and not printing the value. Unit specs cover the scenarios "Unset outside production", "Unset in production", "Turned on in production", "Turned off outside production" and "Unknown value". Verify: config specs pass.
- [x] 2.2 `apps/api/src/app.module.ts`: list `SimulatedServiceModesController` only when enabled (design D2). Verify: with the setting off, the route audit reports no problem and the API boots.
- [x] 2.3 `.env.example` and `compose.yaml` (passes the variable to the api service) [main session]: add `SIM_CONTROLS_ENABLED=` with a comment (blank means on outside production and off in production; `true` is refused in production). Verify: the README and the config agree.

## 3. Admin console: one folder and the "off" note [frontend-dev]

- [x] 3.1 Move the simulation files into `apps/admin/app/(console)/_simulation/` (design D4), including a new `_simulation/actions.ts` for `setSimulatedServiceModeAction` and an `index.ts`. Update imports only. Verify: admin build, test, typecheck and lint pass with the same test count; `git diff -M` shows renames.
- [x] 3.2 Section: when the list endpoint answers 404 `NOT_FOUND`, render the `role="status"` note "Simulation controls are off in this environment." Make no changes call, and render no cards, no top warning and no change list (design D3). Verify: a test for "Controls off, the admin console says so".

## 4. Tests from the Scenarios [qa-tester]

- [x] 4.1 API e2e with a test app booted with `SIM_CONTROLS_ENABLED=false`: "Controls off, endpoints not served", "Controls off, staff get the same answer" and "Controls off, the services still run with their start-up modes" (with `SIM_CREDIT_BUREAU_MODE=outage`).
- [x] 4.2 "Controls on, nothing changes": confirm the existing AIM-9 e2e suite covers it under the default; add one explicit assertion if not.
- [x] 4.3 Confirm 2.1's unit specs cover each config Scenario by name, and 3.2's test covers the admin Scenario.
- [x] 4.4 Run every suite. Verify: all pass, and counts are at least the 1.3 baseline.

## 5. Docs [documenter]

- [x] 5.1 `docs/simulated-core.md`: "Removing the simulation controls" (design D5), with every path grep-checked. README: the setting and the "off" note. Verify: every named path exists.

## 6. Review and close [main session, agents, human]

- [x] 6.1 `/spec-review`. Verify: clean.
- [x] 6.2 Code review in fresh context: the reviewer, plus the security-reviewer (config and roles) and the design-reviewer (the admin note). Verify: each is clean.
- [ ] 6.3 [human] Manual: the stack with `SIM_CONTROLS_ENABLED=false` shows the note and 404s; unset shows the controls. Ask before starting Docker.
- [x] 6.4 [main session] Write the AI evidence log entry.
- [x] 6.5 [main session] `/opsx:archive`, then the solutions-architect updates `docs/architecture/` (§9 fault switch, delivery view).
- [ ] 6.6 [human] Commit per layer and open the PR `[AIM-30] Make the simulation controls removable`.
