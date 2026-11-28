# Decisions

One entry per product or technical decision. Newest first. Binding technical decisions with numbered rules are ADRs in `docs/adr/`.

The five entries from "Deploy to dev by pushing a version tag" downwards were made before the challenge materials were released; their detail notes (`engineering-setup.md`) stayed in the planning folder and are not in this repository. They stand unless the dev environment's deploy method or the mechanics say otherwise. The deploy and CI entries are superseded below; the Claude PR review and test-result snapshot entries are not set up.

## 2026-11-28 F1 and F2 through offer acceptance stay in AIM-10 part 2
- Options considered: add the browser F1 and F2 journeys through OFFER_ACCEPTED to part 1 now; keep them in part 2, with booking, disbursement and failure-and-retry, once slice 4b is on main.
- Chosen because: slice 3 merged (PR #7), so these journeys became possible, and the architect's gaps G-28 and G-29 place them in AIM-10. Part 1 is reviewed and clean, and part 2 can run each journey end to end through booking. Product owner decision: part 1 stays as reviewed.
- Trade-off accepted: no browser proof of F1 and F2 past the automated decision until part 2.

## 2026-11-28 Split AIM-10 into part 1 (harness, journeys to the decision) and part 2 (F2, booking, failure)
- Options considered: wait until slices 3 and 4b are on main and deliver AIM-10 as one change and one PR; split it into part 1 now and part 2 later, each with its own change and PR.
- Chosen because: slices 3 (AIM-4/5/6) and 4b (AIM-7/8 lending side) are in progress on other branches, and main already supports sign-in, capture, the automated decision and role refusals. Building the harness and those journeys now proves them in a real browser and takes the harness off the critical path. Product owner decision.
- Parts: part 1 (`aim-10-browser-harness`) is the harness, the sign-in journeys, capture, the three automated outcomes, the decision record and replay check, unauthorized actions, duplicate submits, and phone-width fit. Part 2 (a later change, once slices 3 and 4b are on main) is F1 through offer acceptance, F2 (recommend, approve, offer acceptance), booking, disbursement and failure-and-retry. This replaces the AIM-10 slice in "Group backlog items into slices"; the other slices stand.
- Trade-off accepted: two PRs for one slice, a deviation from the one-change-per-slice rule for this slice only; the video's F2 and failure journeys have no browser proof until part 2 merges.

## 2026-11-28 Browser journeys use @playwright/test with Chromium only
- Options considered: no browser tests, relying on jsdom; `@playwright/test` with Chromium only; `@playwright/test` with Chromium, Firefox and WebKit.
- Chosen because: AIM-10 needs repeatable browser journeys at desktop and phone width, and the jsdom tests leave the real 360 px check to a browser. One browser keeps the install and the run short. The product owner approved `@playwright/test` as a dev dependency of `apps/e2e`, installed with pnpm, and the Chromium download, on 2026-11-28. Any other browser or package needs the product owner's approval first. This settles the open point on Playwright in AIM-10.
- Trade-off accepted: no proof in Firefox or Safari; the Chromium download adds to the setup on a clean machine.

## 2026-11-28 Split the AIM-7 + AIM-8 slice into 4a (simulated core) and 4b (lending side)
- Options considered: keep AIM-7 + AIM-8 as one OpenSpec change and one PR after slice 3; split it into slice 4a and slice 4b, each with its own change and PR.
- Chosen because: the simulated core has no dependency on applications. Exact money, the schedule reconciliation and idempotency with a timeout after the core commits are the riskiest parts of booking, and building them now takes them off the critical path while slice 2 is in review. Product owner decision.
- Slices: 4a (`aim-7-8-simulated-core-and-disbursement`, built on slice 2 and merged after it) is the simulated core banking and disbursement services: the ADR-001 schedule calculation inside the simulated core, CoreBankingPort and DisbursementPort, the `core_sim` schema with its idempotency-key ledger, and fault switches set from config. 4b (after slice 3) is the lending side: booking with maker-checker, application status transitions, case history, net or gross disbursement (A-2), who triggers disbursement (A-18), the endpoints and the screens. This replaces the AIM-7 + AIM-8 slice in "Group backlog items into slices"; the other slices stand.
- Trade-off accepted: two PRs for one slice; 4a's PR follows slice 2's; a deviation from the one-change-per-slice rule for this slice only.

## 2026-11-28 A framework-free decimal helper in core/api for comparison and display only (ADR-001 R2 scope)
- Options considered: import decimal.js into `packages/core/src/api` so the consoles can use `money.ts`; keep the consoles' own parsing; one framework-free helper in `core/api` built on bigint, used only to compare amounts and round them for display.
- Chosen because: `core/api` is the framework-free subpath the consoles import, and it must not pull in decimal.js or Nest. Comparing two decimal strings and rounding a value half-up to the centavo for display are exact in bigint, with no floating point. Every money calculation that produces a stored or decided value (derived ratios, recommended amounts, the schedule later) stays in `packages/core/src/money/money.ts` on decimal.js, as ADR-001 R2 says.
- Trade-off accepted: two helpers instead of one, split by purpose (comparison and display in `core/api/format.ts`, arithmetic in `core/money`). Each says which it is in its header, and tests pin both to the same outputs.

## 2026-11-28 A simulated-service outage refers the case now; the console control waits for AIM-9
- Options considered: decline on any outage; refuse the submit with a retry message; refer the case with a "service unavailable" reason; an admin-console fault control in this slice.
- Chosen because: an unavailable service must never approve or invent a score, and a referral lets an approver decide. Fault modes are set from config at API start-up, which keeps the trigger repeatable in tests and in the demo. The admin-console control and the core timeout stay in AIM-9. Product owner decision.
- Trade-off accepted: fault modes are held in memory and reset on restart, and changing one needs a restart of the API.

## 2026-11-28 Capture, submit and decide is one action; drafts wait for AIM-16
- Options considered: separate capture, submit and decide steps with a draft state; one action with an idempotency key.
- Chosen because: one action with an `Idempotency-Key` gives one case per key and keeps the states to prove small in a three-day build. A retry returns the same case. Saving and resuming drafts is AIM-16. Product owner decision.
- Trade-off accepted: a loan officer cannot save an incomplete application until AIM-16 lands, so partial input is lost if the tab closes.

## 2026-11-28 Officer enters verified monthly income; no OCR in this slice
- Options considered: OCR on an uploaded payslip; a second person verifies the income; the loan officer enters the figure from the payslip they checked.
- Chosen because: OCR is out of scope (F4), and manual entry is what the prototype's OCR fallback already does. Obligations come from the simulated bureau, not from the applicant, so the only figure the officer types is income. Product owner decision.
- Trade-off accepted: a typo in the entered income is not caught by a second check. Document upload with OCR is the follow-up if the bank needs it.

## 2026-11-28 Group backlog items into slices: one OpenSpec change and one PR per slice
- Options considered: one OpenSpec change and PR per ticket; one per slice of related tickets.
- Chosen because: the mechanics make the participant guide's step-by-step workflow a recommendation, not a requirement, and the per-ticket loop (propose, verify, apply, review, archive, PR) costs time in a three-day build. Reviews, tests, the AI log entry and the ownership check stay per slice, and every commit keeps its own ticket key. Product owner decision.
- Slices: AIM-1 | AIM-2 + AIM-3 | AIM-4 + AIM-5 + AIM-6 | AIM-7 + AIM-8 | AIM-9 | AIM-10.
- Trade-off accepted: bigger PRs and bigger ownership checks per slice.

## 2026-11-28 CI with GitHub Actions on PRs and merges to main (supersedes "CI on GitHub-hosted runners, tiered")
- Options considered: no CI, relying on local runs; the tiered fast/integration/e2e plan from before the materials; one verify job plus a secrets job.
- Chosen because: the Port Kit's reference stack names GitHub Actions with "CI runs only the jobs a diff touches", and a check on every PR shows the tests are repeatable. One `verify` job runs lint, typecheck, test and build (changed packages on PRs, everything on merges) against a Postgres service container; a `secrets` job runs gitleaks. Settings come from `.env.example`, so no repository secrets are needed.
- Trade-off accepted: the free plan doesn't enforce rulesets, so a red check warns but doesn't block a merge. CI caught one problem the local run missed in AIM-1: an API e2e hook timeout from bcrypt seeding on slower runners.

## 2026-11-27 Staff sign-in: API-issued JWT in an httpOnly console cookie (ADR-002)
- Options considered: an opaque session stored by the API; a JWT the browser holds and sends itself; a JWT the console's server keeps in an httpOnly cookie and forwards as a bearer header; Auth.js in the Next.js apps.
- Chosen because: the product owner picked `@nestjs/jwt` and `bcryptjs` without passport. Keeping the token on the console's server means page scripts can never read it, and the API needs no CORS or CSRF handling. Re-reading the user on each request means role changes and deactivation apply at once, without refresh tokens.
- Trade-off accepted: a token can't be revoked before it expires (at most 60 minutes); sign-in is throttled per email, so a known email can be locked out for 60 seconds; the throttle is in memory, so one API instance only. Rules in `docs/adr/002-staff-sign-in-and-sessions.md`.

## 2026-11-27 Run locally with Docker Compose; no dev environment (supersedes "deploy to dev by version tag")
- Options considered: wait for a dev environment; host the app somewhere ourselves; run the whole stack locally with Docker Compose.
- Chosen because: the instructor confirmed no dev environment is provided; hosting it ourselves would add an external service the materials don't ask for; one Docker Compose command from a clean clone keeps the reference stack and is repeatable for anyone (A-21).
- Trade-off accepted: judges need Docker to run it, and "working deployment in the dev environment" becomes "working local run", explained in the README and the design notes.

## 2026-11-27 main is the only long-lived branch; one short-lived branch per item
- Options considered: develop/staging branches; commit every item on main; main plus a short-lived branch per item merged by PR.
- Chosen because: there is no environment to deploy a develop or staging branch to, and the kit's loop needs a branch per item (`git diff main...HEAD` for /code-review, the PR template, a human merge). AIM-0 was the one item committed on main.
- Trade-off accepted: one branch and PR per item.

## 2026-11-27 GitHub ruleset on main kept, though not enforced
- Options considered: upgrade to a paid plan; make the repository public; keep the ruleset unenforced; delete it.
- Chosen because: the materials require no GitHub settings, a paid plan scores nothing, and a public repository would expose the work before the deadline. GitHub does not enforce rulesets on a private repository of a free personal account, so the ruleset documents intent only.
- Trade-off accepted: nothing on GitHub blocks a force push or a direct push to main; the agents' guard hooks and the PR-per-item habit are the real controls.

## 2026-11-27 Setup committed directly on main, no setup branch
- Options considered: a `chore/AIM-0-repo-setup` branch with an init PR; commits straight on `main`.
- Chosen because: the repository was empty and the setup is tooling and docs only, with no behavior to review against a spec. Product owner decision.
- Trade-off accepted: no PR review record for AIM-0; the AI evidence log entry and the human ownership check stand in for it. Feature items still go through the kit's PR flow.

## 2026-11-27 OpenSpec stays on the release line that generates the kit's /opsx commands
- Options considered: the latest OpenSpec major, which generates skills in `.agents/skills/` and no `/opsx:*` commands; the earlier major line, which generates `openspec/` plus `.claude/commands/opsx/` exactly as the Port Kit describes.
- Chosen because: the kit names no version but describes the `/opsx:*` layout, and the generated skills call the `openspec` CLI installed on the machine, which is on the same line. The version range is in `package.json` and the exact version in `pnpm-lock.yaml`; the working rules (run through `pnpm exec`, flat specs) are in AGENTS.md.
- Trade-off accepted: newer OpenSpec features are not used. Moving to the newer major is a separate decision: it changes the commands and needs the machine's CLI upgraded at the same time.

## 2026-11-27 Ten thin Must items instead of the five delivery slices (approved by the product owner)
- Options considered: keep the five slices in mvp-definition §8 as AIM-1…AIM-5; split them into ten items, each one OpenSpec change and one PR.
- Chosen because: each item is small enough to propose, test and review in one pass and still runs end to end; offer acceptance and e-signature had no slice of its own; disbursement is split from booking so the open net-or-gross question (A-2) doesn't hold up booking.
- Trade-off accepted: more changes and PRs to manage, and the keys in BACKLOG.md replace the AIM-1…AIM-5 keys in mvp-definition §8 (§8 AIM-2 becomes AIM-2–3, AIM-3 becomes AIM-4–5, AIM-4 becomes AIM-6–8, AIM-5 becomes AIM-9–10).

## 2026-11-27 Disclosure statement stays Should (approved by the product owner)
- Options considered: Must, as part of offer acceptance; Should, after the Must list.
- Chosen because: mvp-definition lists it as Should and the mechanics don't require it; acceptance and booking work without it.
- Trade-off accepted: the PRD's built-in compliance principle and the pre-booking checklist (CMP-002, BKG-001) are only partly shown until AIM-11 lands. It is the first Should.

## 2026-11-27 Deploy to dev by pushing a version tag; no production branch (superseded: no dev environment is provided, see "Run locally with Docker Compose")
- Options considered: feature → main → `prd` branch; feature → main with auto-deploy on merge; feature → main → tag deploys.
- Chosen because: the challenge only has a dev environment; tags make each deploy deliberate, map releases to slices, give a one-step rollback and mark the submitted version.
- Trade-off accepted: one extra step per deploy. If the participant guide prescribes another deploy method, it wins. Details: `docs/delivery/engineering-setup.md` §6.

## 2026-11-27 CI on GitHub-hosted runners, tiered to stay within 2,000 minutes (superseded: see "CI with GitHub Actions on PRs and merges to main")
- Options considered: my Mac as a self-hosted runner; GitHub-hosted runners.
- Chosen because: clean, isolated, always-on runs prove repeatable tests; expected usage is about 490 of 2,000 minutes with timeouts, cancel-on-new-push and tiered jobs.
- Trade-off accepted: minute budget to watch. Self-hosted only if the dev environment can't be reached from GitHub. Details: `docs/delivery/engineering-setup.md` §3, §5.

## 2026-11-27 Claude reviews PRs as an advisory reviewer
- Options considered: no automated review; Claude review as a required gate; Claude review as advice.
- Chosen because: it adds automation and AI evidence while CI tests stay the gate and I make the call on every comment (human accountability).
- Trade-off accepted: Claude usage per review, limited by triggering only on open/ready/`@claude`. Details: `docs/delivery/engineering-setup.md` §4.

## 2026-11-27 Test results: CI artifacts while building, a committed snapshot at freeze
- Options considered: commit every report; CI artifacts only; artifacts plus a snapshot.
- Chosen because: artifacts expire and need repo access, while the snapshot with a traceability table ties acceptance criteria to tests for the judges.
- Trade-off accepted: one manual snapshot step at freeze. Details: `docs/delivery/engineering-setup.md` §2.

## 2026-11-27 BACKLOG.md instead of Jira and AIO Tests
- Options considered: Jira + AIO Tests (likely free at one user); BACKLOG.md in the repo.
- Chosen because: no extra links for the judges to access, no overhead in a weekend, and no risk from their built-in AI features (Claude is the only permitted AI tool).
- Trade-off accepted: no board UI. Can revisit if time allows. Details: `docs/delivery/engineering-setup.md` §1.

<!-- ## YYYY-MM-DD <decision>
- Options considered: ...
- Chosen because: ...
- Trade-off accepted: ... -->
