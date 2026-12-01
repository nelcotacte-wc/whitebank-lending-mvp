# WhiteBank Lending MVP - Agent Guide

## Source of truth
Specs in openspec/specs/** win over code. Read the relevant spec before
changing behavior. Non-trivial changes need openspec/changes/<id>/
(proposal, tasks, spec deltas) before any code is written.
Work items live in BACKLOG.md with keys AIM-<n>. Binding decisions are in docs/adr/.

The original challenge materials (PRD, mechanics, kit, reference prototype) are local-only, read-only copies in docs/challenge-materials/. They are not in git, and a worktree under .claude/worktrees/<name>/ reaches them at ../../../docs/challenge-materials/. Check the summaries in docs/product/ first. Open a raw file only for a detail the summaries lack, and search prototype.html; never read it whole. Never edit, commit or quote them: paraphrase and cite the ID.

## Where to edit
| Change | Location |
|---|---|
| API bootstrap, env, module wiring | apps/api/src/ |
| Adapter for a simulated external service (bureau, KYC/AML, core banking, e-signature, disbursement) | apps/api/src/adapters/<service>/ |
| Feature module: domain logic, entities, services | packages/base/src/<feature>/ |
| Database migration | packages/base/src/migrations/ |
| Shared decorators, DTOs, guards, utils | packages/core/src/ |
| Port interface for an external system | packages/contracts/src/ |
| Staff console page: queues, cases, approvals, booking | apps/backoffice/app/ |
| Admin console page: settings, users, roles, simulated services | apps/admin/app/ |
| Customer-facing page | apps/web/app/ |
| Shared React component | packages/ui/src/ |
| A new API version or base path (consoles and API tests build paths from `API_V1_BASE_PATH`, never a hard-coded version; ADR-005) | packages/core/src/api/api-paths.ts |
| Browser journey (Playwright) | apps/e2e/ |

Packages are named @whitebank-lending-mvp/<name> and depend on each other with "workspace:*".
Run one app with `pnpm --filter @whitebank-lending-mvp/<app> dev`.
Run the OpenSpec CLI with `pnpm exec openspec …`, never npx. Keep specs flat: one folder per capability at openspec/specs/<capability>/spec.md.

## Working process
1. Read the spec and the module's code; the explorer agent finds what a change would touch.
2. Propose (/opsx:propose) against the design in docs/architecture/ (its README says what to read). Verify with the proposal-verifier agent; no code before APPROVE.
3. Implement strictly per tasks.md. No drive-by refactors. Delegate each task group to the agent in its tag: backend-dev (apps/api, packages/base, core, contracts), frontend-dev (apps/backoffice, admin, web, packages/ui), implementer (workspace, Docker, scripts). One group at a time; the main session coordinates.
4. Every Scenario gets a test: the qa-tester agent writes tests from the spec Scenarios only, after each group. Docs change in the same PR (documenter agent).
5. /spec-review, manual test, then code review in fresh context: the reviewer agent runs /code-review; add the security-reviewer agent when the change touches sign-in, roles, money, records, config or dependencies, and the design-reviewer agent when it changes UI. The web-e2e agent covers the browser journeys after UI slices. Repeat until each is clean.
6. Report the item to the human in the session: task and context, what Claude produced, how it was verified, what was corrected. Do not keep a running log file. The human does the ownership check and commits. BACKLOG.md "Definition of done" applies to every item.
7. Archive on the branch (/opsx:archive, then check what it changed in openspec/specs/), and have the solutions-architect agent update the delivery view and gaps in docs/architecture/, so the PR carries the updated specs and design status. Then the human opens the PR from the template and merges it.
The product-analyst agent updates BACKLOG.md when scope changes. The solutions-architect agent owns docs/architecture/.

## Non-negotiables
- Business rules, role permissions, maker-checker and authority limits are enforced in the API and the database. The UI only reflects them. Users can view and act only on cases their role allows.
- The user who prepares an override or a booking can never approve it. Compare user ids on the server, in the same transaction.
- Money is exact: integer centavos or a decimal type, never floating point. JSON carries amounts as strings or integer centavos. The interest and rounding rule is written in an ADR and tested.
- Every automated decision stores its inputs, rule set or scorecard version and outcome, so it can be reproduced. Decision records are never updated.
- Every state change appends a case history entry (who, role, when, from, to, reason) in the same transaction. History is never updated or deleted.
- Submit, approve, book and disburse are idempotent: an idempotency key plus database uniqueness. Concurrent actions on one case use a row lock or version column; the loser gets a clear conflict error.
- Every external service is a simulation behind its own interface in packages/contracts, with a way to trigger an outage or timeout. Never call a real provider, free trial or vendor sandbox. Label simulated results in the UI and the decision record.
- Consequential actions (approve, decline, book, disburse) ask for confirmation first. Approved, referred, declined and pending states read clearly, and errors say what happened and what to do. Screens work at phone and desktop width.
- Simulated services, assumptions, limitations and incomplete functionality are labelled, never hidden.
- Synthetic data only. No real names, IDs, account numbers or bank records.
- Never log secrets, tokens or personal data.
- Web app only. Claude is the only AI tool used on this project.
- Tests cover successful behavior, invalid input and unauthorized actions. Never skip, delete or weaken a test to go green.

## Commits and PRs
- Commits: Conventional Commits with a scope and the ticket key, e.g. `feat(booking): [AIM-4] block a second booking for the same application`
- PR title: `[AIM-n] <what the slice delivers, sentence case>`, e.g. `[AIM-4] Book an approved loan into core`. A slice with several tickets lists each key: `[AIM-2][AIM-3] Capture an application and decide it automatically`. One OpenSpec change and one PR per slice; the slices are listed in BACKLOG.md.
- One logical change per commit, one commit per layer.
- Branches: `main` is the only long-lived branch. Each item gets a short-lived `<type>/AIM-<n>-<slug>` branch (e.g. `feat/AIM-1-walking-skeleton`) merged into main by PR.
- Agents never stage, commit, push, approve or merge. A human does.

## Output requirements
State the specs relied on, the change folder, the tasks done,
and any spec gaps found.
