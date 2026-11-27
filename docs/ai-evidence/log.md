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