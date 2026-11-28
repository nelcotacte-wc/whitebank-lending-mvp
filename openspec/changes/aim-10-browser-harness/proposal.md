# Proposal: AIM-10 (part 1) Browser test harness and the journeys main supports

## Why

AIM-10 (BACKLOG.md, Must) asks for repeatable browser tests of the loan journeys. Today every screen is tested only in jsdom. Several of those tests say the real 360 px check belongs in a browser, and nothing yet proves sign-in, capture, the automated decision and role refusals work together in a real browser against the running stack.

When this change was proposed, slices 3 (AIM-4/5/6) and 4b (AIM-7/8) were being built on other branches. This change does the part `main` supported then: the harness, plus the journeys up to the automated decision. Slice 3 has since merged (`098e444`), and so has AIM-25 (`2e82a62`, the staff API under `/api/v1`). This branch sits on that `main`. The product owner kept F1 and F2 through offer acceptance in part 2, together with booking, disbursement and failure-and-retry, which wait for slice 4b.

## What Changes

- **New workspace package `apps/e2e`** (`@whitebank-lending-mvp/e2e`). It holds a Playwright config, fixtures, sign-in helpers and the journeys. The only new dependency is `@playwright/test` (dev only, installed with pnpm, approved by the product owner on 2026-11-28). Only Chromium is used.
- **Runs against the Docker Compose stack.** The suite points at the staff console (:3001) and the admin console (:3002) on the loopback address and refuses any other host. It never starts or stops Docker itself. A Compose override file, used only by the e2e stack, gives it its own project name, volume and API image tag, so it never touches another lane's stack or data. Only one stack runs at a time on the development machine.
- **Two projects:** desktop (1280 × 800) and phone (360 × 800), both in Chromium.
- **Root tasks cover the new package** (`local-stack`, modified). `pnpm build`, `lint` and `test` now cover nine workspaces. `pnpm test` runs only the harness's own checks for `apps/e2e`, which need no stack and no browser.
- **Fresh-stack check:** before any journey runs, the suite checks that the stack is freshly seeded (the case list is empty). Otherwise it stops and names the reset command. This is needed because an open application blocks a second one for the same applicant (loan-applications).
- **Sign-in helpers per seeded role.** Each role signs in once and its session is reused, so the suite stays under the sign-in limit of 5 attempts per email per minute (staff-sign-in). The demo password is read from `SEED_DEMO_PASSWORD` and never printed.
- **Journeys** (one test per Scenario in the new spec):
  - Each seeded role signs in and lands on its console. Signing in to the wrong console is refused.
  - A loan officer captures and submits an application. An amount outside the product limits is refused at the field and the entered values are kept.
  - The automated decision for each outcome (auto-approved, referred, auto-declined), using seeded applicants whose fixtures produce it.
  - The decision record view, with every service result labelled "Simulated", and the replay check.
  - An unauthorized action is refused, both from the UI (no link or button for it) and by direct navigation (the "not allowed" view, with none of the data).
  - Submitting twice does not create a second application. This covers a double click on "Submit application" and a second application for an applicant who already has an open one.
  - The landing page, the form and the case page fit at phone width with no horizontal scrolling.
- **Evidence:** a trace and a screenshot are kept only for a failing test, in the git-ignored `test-results/` and `playwright-report/` folders. Sign-in steps are never traced, so the typed password never reaches a kept trace.
- **No app code changes are expected.** The explorer found no `data-testid` in the repo, and every journey can use accessible roles and labels. If a journey turns out to need a test id in a file this lane may not touch, it is listed for later and not added (see Impact).
- **Part 2, a later change:** F1 through offer acceptance and F2 (recommend, approve, offer acceptance), which slice 3 now allows, plus booking, disbursement and failure-and-retry, once slice 4b is on `main`. They are listed in tasks.md's follow-up but not done in this change. The product owner decided on 2026-11-28 to keep F1 and F2 in part 2.
- **Pipeline (handed to the human):** the CI job to add is described in design.md. This change doesn't edit `.github/`.

## Architecture

**Implements** (docs/architecture/):

| Section | What this change builds |
|---|---|
| §8 Sequence flows | The browser half of F1 up to the automated decision (auto-approved), and the referred and auto-declined outcomes. F2 past REFERRED and the outage flow come later. |
| §9 Security | Browser proof that role checks hold in the consoles: the wrong console, a page another role can't open, and a case outside the role's view. |
| §10 Deployment | Uses the one-command Compose stack unchanged, with an override for a separate e2e project. |
| §13 Delivery view | Row "Browser journeys F1, F2, failure (§8)": AIM-10 becomes In progress (part 1). This change doesn't edit the file; the architect refreshes it. |

**Gaps:** none closed, none opened. G-28 and G-29 in `10-gaps-and-decisions.md` place the browser F1 and F2 journeys through OFFER_ACCEPTED in AIM-10. They move to part 2 by the product owner's decision of 2026-11-28, and the architect updates their wording.

The open point in `docs/product/mvp-definition.md` that names Playwright as a new dependency is settled by the product owner's approval. The product-analyst records it (task 10.4).

**Departure from the design:** none. The design names no browser test location, and `apps/e2e` follows the `apps/*` workspace layout.

**Departure from the backlog:** BACKLOG.md lists AIM-10 as one slice. The product owner split it: this is part 1, and part 2 (F1 and F2 through acceptance, booking, disbursement, failure-and-retry) is a later change once slice 4b is on `main`. The product-analyst records the split in this change. In BACKLOG.md that's AIM-10's block: the Status, Proves and Change lines. It also adds an entry in `docs/product/decisions.md`.

## Capabilities

### New Capabilities
- `browser-journeys`: the staff journeys proven in a real browser against the local stack, at desktop and phone width. It covers how the suite runs (target, projects, fresh-stack check, evidence), and grows as later slices add F2, booking and failure journeys.

### Modified Capabilities
- `local-stack`: the requirement "The workspace builds, tests and lints from the root" now covers nine workspaces, not eight, and says that `pnpm test` needs neither the Compose stack nor a browser. The browser journeys run separately.

The journeys exercise requirements that already exist in `staff-sign-in`, `role-access`, `loan-applications` and `automated-decision` without changing them. `role-access` is also being modified by slice 3, so leaving it alone avoids an archive conflict.

## Impact

| Module | Change and why |
|---|---|
| `apps/e2e` (new) | Contents:<br>• `package.json`. `build` is a typecheck, as in `packages/ui`. `test` runs only the harness checks that need no stack and no browser, so `pnpm test` still needs only the database. Also `e2e` (the journeys), `selfcheck`, `lint` and `typecheck`.<br>• `playwright.config.ts`, `tsconfig.json`, `compose.e2e.yaml` (the override)<br>• the preflight and fresh-stack checks, fixtures and helpers<br>• the journey specs, the self-checks, `README.md` |
| Root `eslint.config.mjs` | Add `apps/e2e/**/*.ts` and `apps/e2e/**/*.mjs` to the Node workspaces block, so `pnpm lint` covers the new package. Ignore `**/playwright-report/**` and `**/test-results/**`, because a report from a failing run bundles its own JavaScript, which lint would otherwise parse. |
| Root `.dockerignore` | Exclude `apps/e2e/.auth/`, `**/test-results` and `**/playwright-report`, so saved sessions and reports never reach the Docker build context (security review) |
| `docs/product/mvp-definition.md` and `docs/ai-evidence/log.md` | The Playwright open point is settled. The AIM-10 entry in the AI evidence log is written, and the product owner does the ownership check (task 10.4) |
| `BACKLOG.md` (AIM-10 block only) and `docs/product/decisions.md` | The two-part split, as the product owner asked, and the Playwright approval settled in AIM-10's "Proves:" line |
| Root `.gitignore` | Add `apps/e2e/.auth/` (saved sessions). `test-results/`, `playwright-report/` and `blob-report/` are already ignored |
| `pnpm-lock.yaml` | Changed only by `pnpm add -D @playwright/test --filter @whitebank-lending-mvp/e2e` |
| `AGENTS.md` | One row in "Where to edit": browser journeys go in `apps/e2e/` |
| App code | None expected. A missing test id goes on the "missing test ids" list (tasks.md), never into the files below |

**Files this lane does not edit:** other lanes are changing these.
- `apps/backoffice/app/(console)/cases/[id]/**` and `apps/backoffice/app/(console)/cases/case-list-view.tsx` (slices 3 and 4b)
- `packages/ui/**` (slice 3)
- `apps/api/src/adapters/**` and `apps/api/src/config/**` (slice 3)
- `compose.yaml` and `README.md` (slice 3 edited them; the e2e stack uses the override instead). Of BACKLOG.md, only AIM-10's block changes: Status, Proves and Change.
- `docs/architecture/**` (the solutions-architect's)
- CI files, hooks and `.claude/settings*`

The AIM-10 entry in `docs/ai-evidence/log.md` is written in task 10.4, now that slice 3 has merged. The product owner does the ownership check.

**Dependencies:** `@playwright/test` (dev) plus the Chromium download from `pnpm exec playwright install chromium`. Nothing else. Any other browser or package needs the product owner's approval first.
