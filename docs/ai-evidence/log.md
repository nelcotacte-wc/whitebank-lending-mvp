# AI-assisted development log

Raw material for deliverable 3 (AIM-22): one workflow diagram and up to 500 words, or an equivalent structured log, covering the task and context given, one meaningful AI output reviewed, how it was verified, a correction or rejection, AI assistance vs my own decisions, tools used, and the limits of this evidence. One entry per item, written as the item closes; Claude drafts the facts, I edit and write the ownership check.

## Tools
- Claude Code (desktop app), Claude models only: Opus for planning, review and product analysis; Sonnet for implementation agents; Haiku for search, docs and design review.
- Project agents in `.claude/agents/` and skills in `.claude/skills/`; OpenSpec for specs. No other AI tool is used.

## Entries

### AIM-0 Repository setup — 2026-11-27
- **Asked Claude to**: analyse the challenge materials (Workflow Port Kit, PRD, Program Mechanics, prototype), then set up the repository step by step as the Port Kit instructs, port my existing agents on top, tailor a code-standards skill, and seed the backlog.
- **Context given**: the five material links; my existing workflow in `aim-ready-base` (agents, rules, plan, product analyses); my global rules (I commit, never push to main, ask before dependencies).
- **Claude produced**: the pnpm/Turborepo foundation, OpenSpec setup, AGENTS.md, CLAUDE.md, openspec/config.yaml, the spec-review and code-review skills, the proposal-verifier agent, ADR-001 (and an ADR-002 later removed), the PR template, eleven adapted project agents, the code-standards skill, docs/product/mvp-definition.md, and (through the product-analyst agent) BACKLOG.md with assumptions A-15…A-20.
- **How it was verified**: `pnpm install --frozen-lockfile` and `turbo build` run clean; `openspec list` and `validate --all` run; OpenSpec 1.15.0 and 2.2.0 init output compared in scratch folders against what the kit describes; every material read in full (scripts, images and tabs checked for hidden text); the prototype explored in a local copy, all roles and actions; ported agents searched for stale references; the product-analyst's changes diffed to confirm it touched only its three files; the backlog checked line by line against the mechanics.
- **Corrected or rejected**:
  - `pnpm add typescript` installed TypeScript 7; the kit's stack says 5, so it was pinned to 5.9.3.
  - OpenSpec 2.2.0 (latest) did not produce the kit's `/opsx:*` commands; moved to 1.15.0, the release line that does (decisions.md).
  - Claude first recorded the OpenSpec choice as an ADR and claimed an exact pin, but `package.json` holds a `^` range (the lockfile holds the exact version). I asked whether a tool version belongs in an ADR; it doesn't, so the ADR was removed, its rules moved to AGENTS.md and the reasoning to decisions.md, without naming versions.
  - The kit's order (`pnpm add -Dw` before `pnpm-workspace.yaml`) fails on pnpm 9; reordered. `npx` was blocked by my guard hook; `pnpm exec` used instead.
  - I rejected one combined command and asked for smaller steps in the right folder.
  - The original code-standards reference (67 KB, many stacks) contradicted ADR-001 on money and suggested ten unapproved dependencies; cut to 13 KB for this stack. I then asked for version numbers to be removed from it and from the agents.
  - Claude's first backlog review checked capabilities only and missed the four deliverables and several engineering standards; my question caught it, and AIM-21…24 plus a definition of done were added.
- **What I decided myself**: follow the kit literally (`corepack … --activate`, all four apps); keep OpenSpec 1.15.0; commit format `feat(scope): [AIM-n] …` and PR title `[AIM-n] …`; kit as the base with my agents on top; delete the duplicate root CODE_STANDARDS.md; add AIM-0 for the setup; commit the setup straight on `main` with no setup branch; approve the backlog and its Must order; accept ADR-001 (money); no tool versions in ADRs or standards; private repo `whitebank-lending-mvp`; run everything locally with Docker Compose since no dev environment is provided; `main` as the only long-lived branch with one short-lived branch per item; keep the GitHub ruleset even though the free plan doesn't enforce it.
- **Ownership check (me)**: *What it does:* every item now goes through one loop — explore, propose a spec with GIVEN/WHEN/THEN scenarios, a read-only proposal-verifier checks it against AGENTS.md and the ADRs, then apply, spec review, manual test, code review by a separate agent, archive and a PR that I merge. The rules every change must keep (backend enforcement, maker-checker, exact money, idempotency, simulated services) are written once in AGENTS.md and ADR-001, so agents and reviewers check against the same list, and each agent has one job so no single pass both writes and approves code. *Why this way:* the mechanics make the participant guide's workflow optional but the reference stack required, so I followed the Port Kit as written and added my agents on top instead of replacing it; I stayed on the OpenSpec line that generates the kit's /opsx commands; I committed the setup on main once and use a branch per item from now on; and because no dev environment is provided, everything will run locally with one Docker Compose command.

### AIM-1 Walking skeleton — 2026-11-27 (draft by Claude; checks 8.2 reset and 8.4 still open)
- **Asked Claude to**: propose AIM-1 with OpenSpec (scaffold four apps and four packages, one-command Docker Compose run, full synthetic seed, JWT sign-in with `@nestjs/jwt` and `bcryptjs`, server-side roles, RFC 9457 errors), decide where the token lives, how roles map to routes and how the seed stays repeatable, run the proposal-verifier, and build only after my approval.
- **Context given**: AGENTS.md, BACKLOG.md (AIM-1 and the definition of done), mvp-definition §3 and §5, ADR-001, the assumptions log, the code standards; mid-item, my updated AGENTS.md routing each task group to its agent and scenario tests to a fresh-context qa-tester.
- **Claude produced**: change `openspec/changes/aim-1-walking-skeleton` (proposal, five capability specs, design D1–D12, 49 tasks); the eight workspaces; the first migration, entities and repeatable seed; the API (config checks, problem details, sign-in with throttle, authentication and access guards, route audit, health, docs); the staff and admin consoles and shared UI; Dockerfiles, `compose.yaml`, `scripts/smoke-local.sh` and the README; ADR-002; product-doc and backlog updates. Groups 1–4 were written in the main session; from group 5 the backend-dev, frontend-dev and implementer agents built each group and qa-tester agents wrote the scenario tests from the specs only.
- **How it was verified**:
  - Clean-clone run (8.1): tracked files copied to an empty folder with no `.env`, `docker compose up --build` under its own project name; all services healthy, `prepare-database` "Applied 1 migration(s)", smoke script 17/17 PASS.
  - Restart (8.2): `down` then `up`; smoke passed, `staff_users` = 6, seed left rows unchanged. Failure (8.2): seed step forced into production mode refused with "Seeding is disabled in production.", exit 1; api, backoffice and admin stayed "Created" and port 3000 did not answer.
  - Root tasks (8.3): `pnpm build` 8/8, `pnpm lint` 12/12 with zero warnings, `pnpm test` 12/12. After the review fixes: 1107 tests (core 71, base 141, api 464, ui 75, backoffice 175, admin 175, web 6). `pnpm dev` served all four apps.
  - /spec-review: every scenario traced to a test or a recorded scripted check; `openspec validate --strict` passes. It found two behaviours the specs didn't describe, both now specified and tested (below).
  - Proposal-verifier: APPROVE on the change (11 non-blocking findings, all applied); REJECT then APPROVE on ADR-002.
  - Still open: the reset check (`docker compose down -v`, blocked by my guard hook for me to run) and the manual browser check at 360 px and 1280 px (8.4).
- **Corrected or rejected**:
  - The proposal-verifier's findings changed the plan before any code: Swagger made an explicit public exception, a separate message for ended (not expired) sessions, a sign-out test, a 72-byte password cap, `NODE_ENV` pinned in Compose, rule set v1 kept immutable.
  - ADR-002's first draft was rejected: it relied on SameSite=Lax, which gives no CSRF protection between two consoles on one host, and missed `SESSION_INVALID` cases; rewritten around the Server Action Origin check. The start-up route audit it cited existed in code but not in design D3, so D3 was corrected after approval.
  - The API qa-tester found two defects that the author's own tests had missed: a body over 100 kB returned 500 instead of 422, and a `__proto__` key was silently accepted. Both fixed; its tests stayed unchanged.
  - From its observations I chose JSON-only request bodies and a scenario for unusable `Authorization` headers; specs, design and tests were updated first.
  - /spec-review found sign-in responses publishing the limit through the throttler's default `X-RateLimit-*` headers, and the console's behaviour when the API is unreachable described by no scenario. The obvious fix for the headers (`setHeaders: false`) would also have dropped the required `Retry-After`, so the guard now passes only `Retry-After`. Both became scenarios with tests.
  - Code review: three fresh-context reviewers found four blocking problems.
    - The security-reviewer forged a working session with the placeholder JWT secret published in `.env.example`, because Compose runs in development mode.
    - All ports were published on every network interface, including Postgres with known credentials.
    - A successful sign-in flashed an error, because Next resolves a redirecting Server Action to `undefined`.
    - Internal dependencies used `workspace:^` instead of `workspace:*`.
  - The security review also showed the API connecting as the database superuser and owner.
  - What I decided for those, and what was done:
    - a random signing key per process;
    - a limited `whitebank_app` database login, granted in a new migration;
    - loopback-only ports;
    - a per-address sign-in ceiling and a token-lifetime check;
    - hardening headers;
    - accessibility fixes.
  - I cut further hardening for time; the deferred items are listed in design D13. The re-review (no test re-run) found no blocking problem in the code; one README sentence was corrected.
  - Smaller fixes: base and API tests shared one test database and could race (separate databases now); the throttler needed a clock-driven store to test the 60-second window; the Dockerfiles installed turbo with npm (now `pnpm dlx`); an ESLint path setting only worked from the repo root.
  - Next.js 16 differs from the design in small ways (the `proxy.ts` name, async `cookies()`, `retry` in `error.tsx`, streamed redirects); recorded in design D11.
  - CI caught what the local run missed: on the PR, the API e2e `beforeAll` hooks timed out at Jest's 5 s default, because re-seeding staff hashes six passwords at bcrypt cost 12 (about 1.3 s on my Mac, several seconds on a GitHub runner). `packages/base` already had a 30 s test timeout for the same reason; the API suite got the same, with no assertion or bcrypt cost changed. Confirmed locally (sign-in suite 105/105, full API suite 464/464 in 107 s) and the PR's checks then passed. CI also showed `--affected` falling back to "everything changed" because the checkout has no local `main` branch.
- **What I decided myself**: <!-- for me to confirm --> JWT with `@nestjs/jwt` + `bcryptjs`, no passport; the full §3 seed in AIM-1; approval of dependency groups A and B; Swagger as a public exception outside production; applying the verifier's fixes; a qa-tester pass on the seed data written before the agent routing existed; JSON-only bodies and the unusable-header scenario; fixing both /spec-review gaps before code review.
- **Ownership check (me)**: <!-- to be written by me -->.
### AIM-21 Solution architecture, first part — 2026-11-28 (draft by Claude; the design notes come later from the frozen code)
- **Asked Claude to**: write the solution architecture like a solutions architect would, from the PRD and the challenge requirements, before slice 2 merges, and add an agent that keeps it current.
- **Context given**: the PRD and mechanics re-read in full (kept outside the repo because the PRD is confidential), AGENTS.md, the ADRs, the AIM-1 specs, docs/product/, and the open slice 2 and slice 4a changes read from their branches.
- **Claude produced**: the solutions-architect agent (`.claude/agents/solutions-architect.md`, writes only in `docs/architecture/`); `docs/architecture/` where each section opens with the PRD requirements and principles it answers, then the design, then how the mechanics' scope narrows it: principles and scope, system context, containers, components and ports, data ownership with the PRD's entities, the lifecycle, the decision pipeline, sequence flows for F1, F2, a core timeout with retry and a bureau outage, security boundaries, deployment, non-functional targets, the integration hub view, a delivery view of what is built, 27 gaps and open decisions (G-1 to G-27) and recommended ADRs; a traceability table of all 139 PRD requirement IDs naming the design section that answers each.
- **How it was verified**: no run of ten words or more matches the PRD or mechanics text; no ticket, branch or build-state label inside any diagram; status names checked against slice 2's lifecycle spec (the two extra ones, WITHDRAWN and INFO_REQUESTED, are marked deferred); the traceability IDs checked against the PRD's ID set (139 of 139); the PRD's text checked for the two design changes it introduced (the supervisor checks both booking and disbursement; offers use the core calculation); the 15 Mermaid diagrams parsed by the agent.
- **Corrected or rejected**:
  - The first draft took specs, open changes and tickets as sources ranked above the PRD, so every diagram was labelled by slice and the PRD was only a comparison view. I pointed out that the architecture should come from the requirements, not the tickets; the agent's source order was changed (mechanics for scope, PRD for requirements, then ADRs; specs and tickets are delivery) and the documents were restructured.
  - The PRD-first pass put requirements no ticket covered back into the design: a core quote so the offer matches what is booked, one supervisor check covering booking and disbursement, a defined meaning for a failed booking, and the authority applied stored with each approval. Each is listed as a gap for me to decide.
  - <!-- for me: anything I changed after reading it -->
- **What I decided myself**: write the architecture before slice 2 merges; add a solutions-architect agent; keep the work under AIM-21. <!-- for me to confirm -->
- **Ownership check (me)**: <!-- to be written by me -->.

### AIM-2 + AIM-3 Capture an application and decide it automatically — 2026-11-28 (draft by Claude; ownership check still open)
- **Asked Claude to**: propose AIM-2 and AIM-3 as one OpenSpec change (slice 2: capture and submit an application, then decide it automatically with an immutable decision record and a replay check), then build it group by group.
- **Context given**: BACKLOG.md (AIM-2, AIM-3 and the definition of done), mvp-definition §3 and §4, ADR-001, AGENTS.md, the AIM-1 stack and seed, and the three product-owner calls of 2026-11-28 in `docs/product/decisions.md`.
- **Claude produced**:
  - The change `openspec/changes/aim-2-3-capture-and-decide`: proposal, design (D1–D10), six spec deltas (application-lifecycle, loan-applications, automated-decision, simulated-services, seed-data, role-access) and tasks.
  - The code, by layer: core types, errors and decorators; contract ports for the credit bureau and KYC/AML; base migration, entities, lifecycle, decision engine, service caller, submit and read services; a second migration with write guards; API adapters, config and controllers; UI components and the application form; backoffice pages for the new application, the case list and the case page.
  - Tests for each group, plus the README, the product docs and the BACKLOG change lines.
  - Agent routing: backend-dev, frontend-dev and implementer built their groups, documenter wrote the docs, and qa-tester wrote tests from the spec scenarios only after each group. Several groups ran in parallel on disjoint files, each with its own test database.
- **How it was verified**:
  - Root run (9.1) with the Compose Postgres running: `pnpm build` 8/8, `pnpm lint` 12/12, `pnpm typecheck` 12/12, `pnpm test` green. Counts at that point: core 277, contracts 14, base 577, api 802, plus every Vitest suite. After the review fixes: base 595, api 804, core 280, ui 239, backoffice 396.
  - Clean-copy Compose run (9.2). This was a working-tree copy, not a git clone, because the work is uncommitted. The copy had no `.env`, `node_modules` or build output; `docker compose up --build` from `.env.example` alone brought every service up healthy. Results:
    - Smoke script 21/21 PASS (API health, sign-in for all six seeded users, role-denied calls, console sign-in pages).
    - F1 Maria Santos: AUTO_APPROVED, score 742, grade A. Replay matches.
    - F2 Joel Reyes: REFERRED, score 612, grade C, with REF_THIN_FILE and REF_SCORE_BAND. Replay matches.
    - Repeating F1's submit with the same `Idempotency-Key` returned 200 with `Idempotent-Replayed: true` and the same case.
    - Restart with `SIM_CREDIT_BUREAU_MODE=outage` and a fresh case for Liza Navarro: REFERRED, no score, REF_BUREAU_UNAVAILABLE ("Credit bureau unavailable (simulated outage): routed to manual review."), labelled simulated. Replay matches.
    - Console case pages rendered with a valid session cookie. The console's sign-in form post was not driven, because it is a Server Action that needs a browser (AIM-10).
    - Clean-up removed the check project's containers and volume; the other local project kept running.
  - Fresh-context reviews: proposal-verifier APPROVE, with 10 non-blocking findings folded in before apply. The design-reviewer, security-reviewer and spec review findings are under Corrected below.
  - Code review, two passes by the reviewer agent (`/code-review`, including gitleaks). The first pass rejected the change for one blocking defect: the case page showed the engine-only rules by raw id and labelled the decline band a "Referral trigger". That was fixed, along with 12 of its 13 non-blocking findings; the generated constraint name is pinned by a test instead of editing an applied migration. The second pass approved, and its recommended fixes were made: labels for replay differences, the decimal-helper decision recorded in `docs/product/decisions.md`, and the design doc's rule kinds updated, plus shared patterns and header constants and some smaller tidy-ups.
  - Root run again after all review fixes: build, lint and typecheck green; tests core 323, contracts 17, base 598, api 812, plus every Vitest suite; `openspec validate --strict` valid; gitleaks finds nothing in source files (every hit is in `node_modules`, `.next` or `dist`).
- **Corrected or rejected**:
  - Design D1's conflict rule was wrong in the first draft: it checked the status first, so the concurrent loser got the wrong code. Corrected during apply; a version other than the expected one now gives CONCURRENT_UPDATE.
  - A parallel agent overwrote a barrel file; it was restored.
  - The QA tester found a fixture lookup that matched Object.prototype keys (such as "constructor"); fixed with own-key checks.
  - Design review: focus and alert on server-side field errors; next-step wording on errors and replay failures; the prototype label on the new pages; the case-list breakpoint at 768 px; full-row consent targets; an announced pending state; a screen-reader-friendly history arrow; a loading status in place of a heading. The loading-state change was outside the original tasks, made for accessibility after the design review.
  - Security review:
    - An unverified identity now refers the application (REF_IDENTITY_NOT_VERIFIED), a new spec requirement.
    - A failed service call is stored in the decision record, labelled simulated with its provider and time.
    - DB write guards on applications: insert only at DRAFT version 1, update only at version + 1.
    - Product amounts are typed as decimal strings or MoneyDecimal, never JS numbers.
    - gitleaks flagged three synthetic test values; they are allowed inline as false positives.
    - Case ids and `openApplicationId` are checked as UUIDs in the console.
  - Spec review: the outage label (same fix as the security item above), the breakpoint aligned across the artifacts, and short sample consent texts added (`CONSENT_TEXTS`, marked as sample wording, stored as version v1).
  - Code review: the blocking rule-label defect and the other findings listed above. Rejected: renaming the database constraint (first pass), because the migration had already run on local databases; a test pins the generated name instead.
  - Deferred follow-ups: composite tenant foreign keys; a shared link class; a Pill primitive; the text-xs nit; a further split of the decision function into smaller parts (code review, second pass); a confirm step on submit (AIM-4); a browser check at 360 px and the console sign-in form post (AIM-10). Known limitation: the KYC/AML result for an unknown applicant is an invented default that reads as "identity not verified".
- **What I decided myself**: <!-- for me to confirm --> the three product-owner calls of 2026-11-28 in `docs/product/decisions.md`: a simulated-service outage refers the case now, with the admin-console control left for AIM-9; capture, submit and decide is one action with an `Idempotency-Key`, with drafts left for AIM-16; the officer types the verified monthly income from the payslip, with no OCR. Also slice 2 as one change and one PR, per the slicing entry in the same file.
- **Ownership check (me)**: <!-- to be written by me -->.
