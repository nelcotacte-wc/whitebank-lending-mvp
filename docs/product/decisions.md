# Decisions

One entry per product or technical decision. Newest first. Binding technical decisions with numbered rules are ADRs in `docs/adr/`.

The five entries from "Deploy to dev by pushing a version tag" downwards were made before the challenge materials were released; their detail notes (`engineering-setup.md`) stayed in the planning folder and are not in this repository. They stand unless the dev environment's deploy method or the mechanics say otherwise. The deploy and CI entries are superseded below; the Claude PR review and test-result snapshot entries are not set up.

## 2026-11-29 AIM-27 re-check: no case history entry, and a re-check that finds a decline stays decline-only
- Options considered: for the history, write a case history entry for each re-check, as a literal reading of AGENTS.md's "every state change appends history", or write none and let the re-check's decision record carry who, role, when, service and outcome. For the outcome, let an approver approve or counter-offer after a re-check that declined, or keep the case decline-only as S3-1 already does for an unchecked outage referral.
- Chosen because: the history question takes the G-34 reading the product owner accepted on 2026-11-28. A re-check moves no status, and its record already carries who, role, when, service and outcome. The outcome question keeps the case decline-only: a re-check that declines has found a sanctions match, an existing default or a decline-band score, so an approval would contradict the decision just recorded. (A re-check that finds the identity not verified refers, and S3-1 already keeps that case from approval.) Product owner decisions, 2026-11-29 (Q1 and Q2 of AIM-27).
- What changes:
  - A re-check appends a decision record of kind re-check, with the requester, role, time, service and outcome. The case history is not written to.
  - S3-1 is tightened for re-check records only: when the current decision is a re-check that declined, the case cannot be recommended for approval or a counter-offer, and a decline is still accepted. A knockout also leaves no grade, so the earlier checks would refuse most of these already; the rule makes the refusal explicit and gives it its own wording.
  - S3-1 now reads the case's current decision, the newest decision record, instead of the automated one. A re-check reuses the product, rule set, scorecard and engine versions of the record it re-checks, so a later scorecard change does not alter its result.
  - Change folder: `openspec/changes/aim-27-outage-recheck/` (design D5, D6 and D8; `specs/decision-recheck/spec.md`).
- Trade-off accepted:
  - A reader of the case history will not see a re-check. The decision records on the case page are where it shows. The security-reviewer confirmed the G-34 reading for re-checks on 2026-11-29, once the database checked the requester's real role, active status and tenant.
  - An approver cannot approve a case on a re-check that declined, even with other evidence to hand. A sanctions match or an unverified identity stays decline-only.

## 2026-11-29 Self-hosted prototype fonts (AIM-28)
- Options considered: the system font stack only; load the prototype's fonts from a font service at runtime; self-host the open-licensed font files in the repository.
- Chosen because: the prototype's type (a display face for titles, a body face, a monospaced face for references and timestamps) is part of how its design system reads. All three families are under the SIL Open Font License 1.1, which allows bundling and redistribution. Self-hosting means nothing is fetched from a font service at build or run time. Product owner decision, 2026-11-29 ("Yes, approve download"), for exactly these six files from `google/fonts` (`ofl/`), unmodified:
  - `bricolagegrotesque/BricolageGrotesque[opsz,wdth,wght].ttf` (about 408 KB) and `bricolagegrotesque/OFL.txt`;
  - `manrope/Manrope[wght].ttf` (about 165 KB) and `manrope/OFL.txt`;
  - `jetbrainsmono/JetBrainsMono[wght].ttf` (about 187 KB) and `jetbrainsmono/OFL.txt`.
- How:
  - The files are stored in `packages/ui/src/fonts/<family>/`, with each licence beside its font. No woff2 conversion and no subsetting.
  - The source commit and each file's sha256 are recorded in `packages/ui/src/fonts/README.md`.
  - Each console loads them with `next/font/local`, and each stack keeps a system fallback.
- Limits:
  - Any other download (italics, static weights, tools) needs a new approval.
  - Adding `next` as a dependency of `packages/ui` needs one too.
- Trade-off accepted: about 760 KB of font files in the repository, and in each console's build, in exchange for no runtime dependency on a font service.

## 2026-11-29 UI and UX hardening is the next goal, following the prototype's design system (supersedes the 2026-11-28 build-if-time order for AIM-28)
- Options considered: keep the 2026-11-28 order (AIM-27, AIM-11, AIM-26, then AIM-28 as colours only, last); fix only the UX findings and leave the look as it is; harden the UX first and apply the reference prototype's design tokens and design system in the same slice.
- Chosen because: two audits showed the working application and UX criterion (15 points) is where the built product loses the most:
  - the design-reviewer's code audit of main at 2794c2d (findings 1 to 13);
  - the web-e2e walkthrough of main at 360 px and 1280 px (the W items: reasons far below the outcome, no final decision shown on a finished F2 case, a case page up to 12,000 px tall, dead-end error pages).

  The same walkthrough found no overflow at 360 px and confirmed every server-side refusal works, so the gaps are presentation, not rules. The prototype is the project team's picture of the intended screens, so its tokens and components give the clearest, most consistent reading in the demo. Product owner decision. The plan is `docs/product/ui-ux-hardening-plan.md`.
- What changes:
  - AIM-28 widens from colour tokens to the prototype's design system: tokens, primitives, components, and the 248 px sidebar shell. The shell is gated on AIM-10 part 2 merging and is dropped if that gate isn't met by about Sun 20:00.
  - New AIM-29 hardens the console UX. Its minimum is plan items 1 to 4, W2 and W3, then W4.
  - The two are one slice: change `aim-28-29-ui-ux-hardening`, branch `feat/AIM-28-29-ui-ux-hardening`, one PR.
  - Order after the Musts: AIM-29 with AIM-28, then AIM-27, AIM-11 (slim), AIM-26. The UI/UX lane starts now, and "start nothing new after about Sun 16:00" still holds for everything else.
  - Fonts are self-hosted only if the product owner approves the download; otherwise system fonts. No font service is called.
  - This supersedes the 2026-11-28 ordering that put AIM-28 last and limited it to colours.
- Trade-off accepted:
  - Less time for AIM-27 and AIM-11, which may now become deferrals.
  - Visual polish has no independent score, so only the UX items count directly. The look is justified by clarity and consistency, not by a score.
  - The wording, headings and roles the e2e journeys assert are frozen during the lane; any wording change goes through the spec first.

## 2026-11-29 No dev-environment deployment; the local Compose run stands (A-21)
- Options considered: host the app ourselves to stand in for the dev environment the mechanics expect; keep the local Docker Compose run.
- Chosen because: no dev environment was provided (A-21, and "Run locally with Docker Compose", 2026-11-27). Hosting it ourselves would add an external service the materials don't ask for. Product owner decision, 2026-11-29: A-21 stands.
- Covered by: the AIM-24 clean-clone run (`docker compose down -v`, then up, walking F1 and F2), and a stated limitation in the README and the AIM-21 design notes.
- Trade-off accepted: the deployment part of the submission-quality criterion rests on a local run that judges must start with Docker.

## 2026-11-29 Not losing captured work is read as server persistence (assumption for the design notes)
- Options considered: build save-and-resume drafts (AIM-16, deferred); read the mechanics' aim that loan officers don't lose captured work (capability 2) as server persistence after refresh or re-entry.
- Chosen because: the measurable part of capability 2 is that application data and status stay consistent after refresh or re-entry. That is delivered and tested by the `loan-applications` scenario "Case survives a reload" (`openspec/specs/loan-applications/spec.md`). Capture, submit and decide stay one idempotent action ("Capture, submit and decide is one action", 2026-11-28).
- Trade-off accepted: input typed before submit is lost if the tab closes. Recorded as an assumption in the AIM-21 design notes, with AIM-16 as the follow-up.

## 2026-11-28 Scope cut before the code freeze: four Shoulds if time, the rest deferred (build order and AIM-28's scope superseded by "UI and UX hardening is the next goal", 2026-11-29; the deferrals stand)
- Options considered: build the Shoulds and Coulds in backlog order until the freeze; keep only the Must items; finish the Must items first, then build in order only what moves a scored criterion or a video step, and defer the rest.
- Chosen because: about 36 working hours remain before the freeze (Sun 29 Nov 23:59) for one developer coordinating parallel Claude lanes. The design notes, AI evidence and video carry 17 of the 50 submitted-work points, and the video decides pre-qualification, so they keep Monday and Tuesday morning. The mechanics give visual polish no score of its own. Every PRD ID involved is P1, so PRD priority doesn't rank them. Product owner decision, on the product analyst's ranking.
- Cut line: the Must items (AIM-9, AIM-10 part 2) reach main by Sun midday; the AIM-24 demo-readiness pass (G-28 clean-clone run, G-29 360 px and 1280 px checks) runs that afternoon; nothing new starts after about Sun 16:00. Build if time, in order:
  1. AIM-27, a re-check for cases referred after a provider outage (G-30). Without it, the mechanics' own failure example ends with a case that can only be declined.
  2. AIM-11, a slim disclosure: net proceeds, finance charge and a schedule summary from the stored offer (ADR-004 R6). The effective interest rate is labelled as deferred. Philippine rules expect a disclosure before the loan is finalised, including the effective rate for banks: [RA 3765 s.4](https://appointment.sec.gov.ph/wp-content/uploads/2019/11/1963Law_RA3765.pdf) and [BSP Circular 730, secondary copy](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/10/56725) (check the current text on bsp.gov.ph before relying on it). This replaces the order in "Disclosure statement stays Should" (2026-11-27): AIM-11 is now second, not first.
  3. AIM-26, case-sensitive and strict routing (G-39), finished by Sun 18:00 or left as a documented limitation.
  4. AIM-28, the prototype colour tokens: colours only in `packages/ui/src/styles.css`, gold for accents never for text, system fonts with no web-font download; before the screenshots and video.
- Deferred, each with its reason in BACKLOG.md: AIM-12, AIM-13, AIM-14 (its re-check part moved to AIM-27), AIM-15, AIM-16, AIM-17, AIM-18, AIM-19, AIM-20. BACKLOG.md's status legend gains "deferred" for them.
- Trade-off accepted: the deferred items become explicit deferrals in the AIM-21 design notes, not features. The disclosure, if built, lacks the effective rate, a known compliance gap stated on screen and in the notes. AIM-28 has no score and touches every screen, so it runs last.

## 2026-11-28 Recorded: settled calls the design notes need (G-9, G-10, G-16, G-25, G-30, G-34)
These were decided in earlier changes or documents but had no entry here (architecture gaps file, §15).
- **Two consoles, not one shell (G-9).** Options: configuration inside the staff shell (PRD 5.1); a separate admin app. Chosen: the separate admin app, because AGENTS.md "Where to edit" and the Port Kit layout put settings, users, roles and simulated services in `apps/admin`, and AGENTS.md is binding. AIM-9 puts the fault control there. Trade-off: departs from PRD 5.1's single shell.
- **The automated decision runs inside the submit request (G-10).** Options: orchestrated checks with progress, retries and breakers (PRD NFR-003, IH-003); a synchronous decision with deadlines. Chosen: synchronous, with the bureau and KYC/AML called in parallel under a deadline each (`docs/architecture/08-deployment-and-nfr.md`, NFR-003 row; delivered by `openspec/changes/archive/2026-11-28-aim-2-3-capture-and-decide`). Trade-off: no progress view or retries, and not load-tested; revisit with real providers.
- **The simulated core shares the database (G-16).** Chosen in slice 4a (assumption 4a-5, `openspec/changes/archive/2026-11-28-aim-7-8-simulated-core-and-disbursement/design.md`; the rule that lending reaches the core only through the ports in packages/contracts is enforced by a lint rule in `eslint.config.mjs`, added in slice 4b): the core's records live in a separate `core_sim` schema in the same database, with no foreign keys to lending tables. Trade-off: a real core is a separate system (PRD principle P2); this is a demo simplification. Still open: the lint or review rule that lending modules never import core entities.
- **Each role sees the stage it acts on (G-25).** Chosen as assumption A-28 (`docs/product/brief.md`; slice 2 design): the loan officer sees all cases, approvers see recommended and decided cases, loan operations and the supervisor see cases from offer acceptance on. Trade-off: stricter than PRD 4.2, which lets some roles view earlier stages.
- **Outage referrals are decline-only until a re-check exists (G-30).** Confirmed by the product owner on 2026-11-28 as assumption S3-1 (`openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept/design.md`): approve or counter-offer needs a grade, a verified identity and a completed sanctions screening, because there is no rate without a grade and approving unscreened breaks P3. This narrows A-26. AIM-27 is the way back.
- **Case history holds status moves (G-34).** The product owner accepted this reading on 2026-11-28 (slice 3 design, "Risks / Trade-offs"): an action that moves no status, such as preparing an offer, writes its own append-only record with who and when, and no history entry. Trade-off: AGENTS.md says every state change appends history; this reads "state change" as a status move.

## 2026-11-28 Open: calls still to make
- **Review reason codes fixed in code (G-37).** Built as assumption S3-7 in the slice 3 change, with the five codes shared by recommendations and approver declines. No product owner confirmation that this is MVP-only (PRD principle P1 deferred for them) was found. Confirm, or move the codes into a versioned configuration row.
- **G-34 follow-up.** Closed 2026-11-29: the security-reviewer confirmed the history reading (status moves only) for re-checks during AIM-27, once the database checked the requester's real role, active status and tenant. See the AIM-27 entry above and `docs/ai-evidence/log.md`.
- **AIM-11.** Is the borrower's acknowledgement of the disclosure stored, or only confirmed on screen?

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
