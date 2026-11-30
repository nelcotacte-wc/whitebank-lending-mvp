# Backlog
Keys are AIM-<n>. Status: backlog | in-progress | done | deferred (append "(blocked: <reason>)" when blocked). "deferred" means cut from this release by the product owner; each deferred item is listed as a deliberate deferral in the AIM-21 design notes.
Acceptance lives in each item's OpenSpec change as GIVEN/WHEN/THEN Scenarios, written when the item is proposed.

Sources: `docs/product/mvp-definition.md` (scope; "capability n" and "standard n" mean its §1 lists), `prd-analysis.md`, `prototype-analysis.md`, `brief.md`. PRD ids use the PRD's own `LND-` form. Users are seeded staff only; applicants are seeded synthetic data. Web only. The Must order splits the five slices in mvp-definition §8 into ten thinner items (see `decisions.md`, 2026-11-27), so the keys here replace the §8 keys.

**Slices** (one OpenSpec change and one PR each; commits keep one ticket key each, see `decisions.md`): AIM-1 · AIM-2 + AIM-3 · AIM-4 + AIM-5 + AIM-6 · AIM-7 + AIM-8 4a (simulated core and disbursement) · AIM-7 + AIM-8 4b (booking and disbursement on the lending side) · AIM-9 · AIM-10 (parts 1 and 2 merged) · AIM-25 · AIM-26 (`aim-26-strict-routing`) · AIM-27 (`aim-27-outage-recheck`) · AIM-28 + AIM-29 (UI and UX hardening, `aim-28-29-ui-ux-hardening`) · AIM-30 (simulation controls, `aim-30-simulation-controls`) · AIM-32 (redesign slice 1: the console shell and screens, `aim-32-console-shell-redesign`) · AIM-33 (redesign slice 2: the case page, `aim-33-case-page-redesign`) · AIM-34 (case list pagination, `aim-34-case-list-pagination`) · AIM-35 (users and credit policy, read-only in the admin console, `aim-35-admin-read-only-views`). Exception: AIM-32, AIM-33, AIM-34 and AIM-35 ship in one PR from `feat/AIM-32-console-shell-redesign`, titled `[AIM-32][AIM-33][AIM-34][AIM-35] Add the console shell, redesign every screen, paginate the case list and show admin settings read-only`, with one review round and one full e2e run after all code changes; each keeps its own OpenSpec change and its own commits (`decisions.md`, 2026-11-30). All four are built and archived on the branch and wait for that PR. Hard stop: merged with a green e2e run by Tue 1 Dec 08:00; if it slips, AIM-35 comes out first, then AIM-34, then AIM-33, leaving AIM-32 alone. Each item's "Change:" names its slice's change once proposed.

## Definition of done (every item)
An item is done only when all of these hold, on top of its own Scenarios:
- Every Scenario has tests in the same change: successful behavior, invalid input and unauthorized actions (standard 7). No test is skipped or weakened.
- Rules, permissions and limits are enforced in the API and database; users can view and act only on cases their role allows (capability 1, standard 1).
- Consequential actions ask for confirmation; approved, referred, declined and pending states read clearly; errors say what happened and what to do (standard 6).
- Screens work at phone and desktop width (deliverable 1: responsive).
- Every state change appends a case history entry; money follows ADR-001 (capability 5, standards 2 and 4).
- Simulated services sit behind their own port with an outage or timeout trigger, and their results are labelled as simulated (standards 8 and 9).
- Assumptions, limitations and incomplete parts are written down in the change and carried to the design notes (standard 8).
- /spec-review and /code-review are clean (security-reviewer too for roles, money or records), the item's entry in `docs/ai-evidence/log.md` is written, and the human has done the ownership check before committing.

## Setup

## AIM-0 Repository setup
- Status: done
- Priority: Must
- Story: As the product engineer, I want the repository set up as the Workflow Port Kit describes, so that every later item follows one spec-driven, reviewed workflow on the reference stack.
- Proves: reference stack and workflow (pnpm workspaces, Turborepo, OpenSpec with the /opsx commands, AGENTS.md, review skills, proposal-verifier, ADRs, PR template); project agents and code standards; product analyses and this backlog; AI evidence log started.
- PRD: none
- Change: none (tooling and docs, no behavior change)

## Must

## AIM-1 Walking skeleton: seeded staff sign in to a console that runs with one command
- Status: done
- Priority: Must
- Story: As a seeded staff user (loan officer, approver, loan operations, loan operations supervisor, tenant administrator), I want to sign in and land on a console that knows my role, so that every later feature starts from a running app with role checks on the server.
- Proves: capability 1 (test sign-in for at least the three required roles, backend-enforced roles, a user cannot open or call anything outside their role); the whole stack (database, API, web apps, seed) runs locally from a clean clone with one Docker Compose command on the reference stack, since no dev environment is provided (A-21); synthetic seed data (staff, applicants, product, rule set v1). Sign-in: ADR-002.
- PRD: LND-PLT-001, LND-NFR-007
- Change: openspec/changes/archive/2026-11-27-aim-1-walking-skeleton (merged in PR #1)

## AIM-2 Loan officer creates and submits an application
- Status: done
- Priority: Must
- Story: As a loan officer, I want to capture an application for a seeded applicant against the personal loan product, with the three consents, and submit it, so that the case exists, survives refresh and starts its history.
- Proves: capability 2 (amount and tenor limits, incomplete input rejected, persistence); no duplicate open application; idempotent submit; case list and case page showing only the cases each role may see (A-20); append-only case history from the first transition; video "case history".
- PRD: LND-INT-005, LND-INT-006, LND-INT-007, LND-CMP-001, LND-PC-006, LND-WF-001, LND-WF-011
- Change: openspec/changes/archive/2026-11-28-aim-2-3-capture-and-decide (merged in PR #3)

## AIM-3 Automated decision with an immutable decision record
- Status: done
- Priority: Must
- Story: As a loan officer, I want a submitted application decided automatically (knockouts, then scorecard, then bands and referral triggers) with readable reason codes, so that clean cases are approved, bad ones declined and the rest referred, and every outcome can be reproduced.
- Proves: capability 3 (knockouts before score, scorecard on simulated bureau data, approve/refer/decline, reason codes on every decline and referral, decision record with inputs and versions, replay check); simulated KYC/AML and bureau behind their own ports, labelled; video "decision record"; F1 up to auto-approval.
- PRD: LND-DEC-006, LND-AIS-001, LND-AIS-004, LND-IH-007, LND-IH-009, LND-NFR-011; LND-CMP-005 in part only: AML screening runs at onboarding, and the re-screen before disbursement (AIM-18) is deferred (G-3)
- Change: openspec/changes/archive/2026-11-28-aim-2-3-capture-and-decide (merged in PR #3)

## AIM-4 Loan officer recommends on a referred case
- Status: done
- Priority: Must
- Story: As a loan officer, I want to review a referred case (applicant data, rule results, score, reasons, trigger, recommended terms) and recommend approve, decline or a counter-offer, so that the approver gets a reasoned recommendation.
- Proves: capability 4 (case view, recommendation, recorded reason when it differs from the automated outcome, A-17); F2 Joel Reyes counter-offer ₱120,000 / 36 months.
- PRD: LND-AIS-011, LND-WF-005
- Change: openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept (merged in PR #7)

## AIM-5 Approver decides within authority
- Status: done
- Priority: Must
- Story: As an approver, I want to approve, decline or return a recommended case within my amount and grade authority, so that credit decisions stay within delegated limits and no one approves their own recommendation.
- Proves: capability 4 (configured authority limit; above it blocked with AUTHORITY_EXCEEDED, A-16); capability 1 (the user who prepared an override cannot approve it, compared by user id on the server); concurrent decisions: one wins, the other gets a conflict; idempotent approve.
- PRD: LND-WF-004, LND-WF-005, LND-CMP-011, LND-PLT-001
- Change: openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept (merged in PR #7)

## AIM-6 Record simulated offer acceptance and e-signature
- Status: done
- Priority: Must
- Story: As a loan officer, I want to record the borrower's acceptance and simulated e-signature of the approved offer, so that auto-approved and approved cases can move to booking with a labelled, traceable acceptance.
- Proves: closes F1 and F2 before booking; simulated e-signature behind its own port with an outage trigger, labelled in the UI and history; confirmation before recording (A-15).
- PRD: LND-INT-005, LND-BKG-001
- Change: openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept (merged in PR #7)

## AIM-7 Book an accepted loan into the simulated core with maker-checker
- Status: done
- Priority: Must
- Story: As loan operations, I want to submit a booking that a loan operations supervisor approves, so that the simulated core creates exactly one loan account and repayment schedule per application.
- Proves: capability 5 (booking maker-checker by user id, loan account and schedule, exact money and rounding per ADR-001, schedule reconciles, repeated booking cannot duplicate); simulated core banking behind its own port with an outage/timeout trigger, labelled; concurrency on the checker step and its limits written down (standard 5); video "loan account". Needs ADR-001 accepted.
- PRD: LND-BKG-001, LND-BKG-002, LND-BKG-004, LND-WF-005, LND-CMP-011
- Change: openspec/changes/archive/2026-11-28-aim-7-8-simulated-core-and-disbursement (4a, merged in PR #6); openspec/changes/archive/2026-11-28-aim-7-8-booking-and-disbursement (4b, merged in PR #12)

## AIM-8 Disburse a booked loan
- Status: done
- Priority: Must
- Story: As a loan operations supervisor, I want my one booking check to book the loan and, in the same request, pay out the net proceeds (principal minus the processing fee) through the simulated disbursement service, so that the case ends with a disbursement record that agrees with the loan account.
- Proves: capability 5 (repeated disbursement cannot duplicate; records agree (G-21): status, decision record, offer, loan account, schedule and disbursement record agree, compared on money figures; every change in case history); simulated disbursement behind its own port with an outage/timeout trigger, labelled. Net amount (mvp-definition A-2) and the trigger (A-18) are set by ADR-003 R1 and R2.
- PRD: LND-BKG-003, LND-BKG-004
- Change: openspec/changes/archive/2026-11-28-aim-7-8-simulated-core-and-disbursement (4a, merged in PR #6); openspec/changes/archive/2026-11-28-aim-7-8-booking-and-disbursement (4b, merged in PR #12)

## AIM-9 Bureau outage and core timeout are handled safely
- Status: done
- Priority: Must
- Story: As a tenant administrator, I want to switch each of the five simulated services (credit bureau, KYC/AML, core banking, disbursement, e-signature) to an outage or timeout while the API runs, see each service's current mode with a warning whenever one is not normal, and have every switch kept in an append-only record, so that a failure can be shown on demand, without a restart, and loan operations can then retry the failed booking with the same key (ADR-003 R4).
- Proves: capability 6 (demonstrable failure and safe retry) through a runtime outage/timeout trigger for every simulated service, set in the admin console by the tenant administrator only, with no second approver (A-19, ADR-006 R1); the env vars stay the start-up default and a restart resets each mode and is recorded (A-30, ADR-006 R2, R4); every mode change recorded append-only with tenant, who and role (ADR-006 R3, R5); the current mode labelled "Simulated" with a warning when any service is not normal; video "failure or retry" through the README demo path that uses the switch (bureau outage → Referred; core `timeout_after_commit` → booking exception → loan operations retries with the same key → booked once). The booking exception, its stored cause, the retry with the same key and the payout retry are delivered by AIM-7/AIM-8 (slice 4b, aim-7-8-booking-and-disbursement); bureau outage → referral by slice 2.
- PRD: LND-NFR-005, LND-IH-003, LND-IH-008, LND-BKG-005, LND-IH-007, LND-PLT-004
- Change: openspec/changes/archive/2026-11-29-aim-9-simulated-service-modes (merged in PR #15; its archived tasks 7.2 (story wording approval), 8.3 and 9.2 (manual run) are still unticked there; the browser journey for the switch is in AIM-10 part 2)

## AIM-10 End-to-end journeys in the browser
- Status: done
- Priority: Must
- Story: As a loan officer, approver or loan operations user, I want the F1, F2 and failure-and-retry journeys proven by repeatable browser tests, so that I can trust the system with real lending decisions.
- Proves: capability 6 and deliverable 1's test list end to end (rule outcomes approve/refer/decline, out-of-limit amount, unauthorized action, authority breach, duplicate booking or safe retry); the video order F1, F2, failure or retry, then decision record, loan account and case history; a browser pass of F1 and F2 through disbursement at 360 px and 1280 px (closes G-29, and G-28 in part: the clean-clone run of the default stack stays with AIM-24). The failure journeys and the above-authority and decline-recommendation refusals run at one width (design D1, accepted by the product owner on 2026-11-29). Unit and integration tests ship with each item (definition of done); this item adds the browser journeys only. Playwright (new dependency) approved by the product owner on 2026-11-28.
- PRD: none beyond the items it exercises
- Change: part 1 openspec/changes/archive/2026-11-28-aim-10-browser-harness (merged, PR #11); part 2 openspec/changes/archive/2026-11-29-aim-10-loan-journeys (merged, PR #20)

## AIM-25 Version the staff API under /api/v1
- Status: done
- Priority: Must
- Story: As the product engineer, I want the staff API under /api/v1, so that a later breaking change can ship as v2 without breaking the consoles.
- Proves: a versioned API contract (a technical story, not one of the mvp-definition standards); business endpoints served under `/api/v1` by Nest URI versioning with default version 1; health and API docs stay unversioned (`/api/health`, `/api/docs`) so the Compose healthchecks don't move; an unversioned or unknown-version business path returns 404 as a problem detail; the route-access audit still covers every versioned route; one shared base-path constant used by both console API clients and the API e2e helpers; no behavior change beyond paths. Binding rule: ADR-005 (`docs/adr/005-api-versioning.md`, Accepted). Sequenced after slice 3 (AIM-4 + AIM-5 + AIM-6) reaches main, because slice 3 edits the console API clients and API e2e tests.
- PRD: none (engineering standard)
- Change: openspec/changes/archive/2026-11-28-aim-25-api-versioning (merged in PR #8)

## Deliverables (Must)

## AIM-21 Product and technical design notes
- Status: in-progress
- Priority: Must
- Story: As the product engineer, I want the solution architecture written first in `docs/architecture/` and then 4–6 pages of design notes finalised from the frozen code, so that every slice builds against one agreed design and the panel understands the scope, design and trade-offs without a long report.
- Proves: deliverable 2's seven sections (problem and scope with success criteria, assumptions and deferrals; one referred journey across roles with testable acceptance criteria; system diagram with UI, backend, data store, decision logic and simulated bureau and core; lifecycle diagram; security boundaries and where each check is enforced; three technical decisions with alternatives, trade-offs, risks and what would change them; limitations and next steps); interest and rounding documented (standard 2); concurrency limitations documented (standard 5); code, tests and notes agree.
- PRD: none
- Change: none (document)

## AIM-22 AI-assisted development and verification evidence
- Status: in-progress
- Priority: Must
- Story: As the product engineer, I want a record of how I used Claude and how I verified its work, kept as I go, so that I can show responsible AI use and defend it.
- Proves: deliverable 3 (one workflow diagram and up to 500 words, or a structured log: the task and context given, one meaningful AI output reviewed, how it was verified, a correction or rejection, AI assistance vs my own decisions, tools used and limits of the evidence). The running log is `docs/ai-evidence/log.md`, one entry per item from AIM-0.
- PRD: none
- Change: none (document)

## AIM-23 Video walkthrough
- Status: backlog
- Priority: Must
- Story: As the product engineer, I want a walkthrough of at most 10 minutes recorded against the local Docker Compose run (A-21), so that the panel can review the working app before Demo Day.
- Proves: deliverable 4 (F1 auto-approved through booking; F2 referred through review, approval and booking; one failure or safe retry; the resulting decision record, loan account and case history).
- PRD: none
- Change: none (recording)

## AIM-24 Submission, access and freeze
- Status: backlog
- Priority: Must
- Story: As the product engineer, I want every output submitted through the form with the right access before Tue 1 Dec 12:00 noon, so that the WhiteBank and AI'm Ready teams can open everything and the work stays as submitted.
- Proves: README (what it is, prerequisites including Docker, how to run with one Docker Compose command and how to test from a clean clone, seeded demo users and applicants, simulated services and how to trigger their failures, known limitations including the absence of a hosted environment); GitHub repo, design notes, AI evidence and video each opened with the judges' access; submission through the form only; submitted commit tagged; no changes after the deadline. Demo-readiness pass, due Sun 29 Nov in the afternoon, before the code freeze: a clean-clone run with `docker compose down -v` then up, walking F1 and F2 in the console (G-28), and a browser check at 360 px and 1280 px of the screens from slices 2 to 4b (G-29), each noted in the evidence log. This pass stands in for the "working deployment in the dev environment" the mechanics expect, since none is provided (A-21).
- PRD: none
- Change: none (release)

## Should

**Cut line (product owner, 2026-11-28; reordered 2026-11-29; see `decisions.md`).** The Must items (AIM-9, AIM-10 part 2) reach main by Sun 29 Nov midday, then the AIM-24 demo-readiness pass that afternoon. After the Musts, in this order:
1. AIM-29, then AIM-28 (one slice, `aim-28-29-ui-ux-hardening`). The UI/UX lane starts now. Minimum: the AIM-28 tokens and primitives, plus AIM-29 items 1 to 4, W2 and W3. W4 comes next.
2. AIM-27.
3. AIM-11 (slim).
4. AIM-26, finished by Sun 18:00.

Start nothing new after about Sun 16:00. The UI/UX lane, already running, carries on, but its sidebar group (the AIM-28 shell) is dropped and listed as a deferral if the AIM-10 part 2 gate isn't met by about Sun 20:00. Code freezes Sun 29 Nov 23:59. Every other Should and Could is deferred and goes into the AIM-21 design notes as a deliberate deferral. Exception (recorded 2026-11-30): the console redesign (AIM-32, then AIM-33), case list pagination (AIM-34) and the read-only admin views (AIM-35) go ahead after the freeze as the top priority, in one PR. If time runs short, AIM-35 is cut first, then AIM-34, then AIM-33, leaving AIM-32 alone. Code freezes again Tue 1 Dec 08:00, and the video is recorded after that, on the frozen tag; see decisions.md 2026-11-30.

## AIM-29 Harden the console UX
- Status: done
- Priority: Should
- Story: As a loan officer, approver or loan operations user, I want each action to tell me what happened and what comes next, errors I can find and fix on the field, and a case page that puts the outcome, its reasons and the final decision where I look, so that I can work my cases without guessing.
- Proves:
  - What it scores:
    - the 15-point "working application and user experience" criterion: usable flows for each role, clear decision outcomes and reason codes, understandable errors;
    - the "make outcomes clear" engineering standard (standard 6): clear approved, referred, declined and pending states, confirmation before consequential actions, useful error messages.
  - Sources: the design-reviewer's code audit of main at 2794c2d (findings 1 to 13) and the web-e2e walkthrough at 360 px and 1280 px (the W items). Group 4 of `docs/product/ui-ux-hardening-plan.md`.
  - Items (each becomes a Scenario):
    1. a `role="status"` notice after every consequential action, saying what happened and what comes next;
    2. destructive styling for Decline, Return and any refusing confirmation, with Cancel first;
    3. form errors announced to assistive technology;
    4. visible focus on every link and control;
    5. one set of form primitives;
    6. one date format and one money format (W6);
    7. no internal ticket keys on screen ("Not in this release");
    8. reasons and the referral trigger beside the outcome (W2);
    9. the final decision on a finished case, with the original banner labelled as the automated decision (W3);
    10. a navigable case page: section links, failing rules first, a schedule preview (W4);
    11. no dead-end not-allowed or not-found pages (W5);
    12. per-field validation messages (W7);
    13. a link to the admin console in the wrong-console message (W8);
    14. the wait time on the sign-in limit, only if the API already returns it (W9);
    15. a next step for an over-authority approver (W10);
    16. case list fit at 1280 px (W11);
    17. landing copy (W12);
    18. tap targets at 360 px (W13);
    19. fieldsets that fill their card (W14).
  - Minimum (plan group 4a): items 1 to 4, W2 and W3. W4 next, because it decides how the video reads.
  - Limits: frontend only, with no change to business rules, API wording or error codes. Server rules stay where they are. The wording and roles the e2e journeys assert are frozen unless the spec changes first. W1 (the empty admin console) belongs to AIM-9.
- PRD: LND-WF-006 (the case view shows rule results, score and reasons and the history: W2, W3, W4); LND-PLT-003 in part (currency and date formats: W6)
- Change: openspec/changes/archive/2026-11-29-aim-28-29-ui-ux-hardening (branch `feat/AIM-28-29-ui-ux-hardening`, one PR with AIM-28: `[AIM-28][AIM-29] Harden the console UX and apply the prototype design system`)

## AIM-28 Apply the prototype design system
- Status: done (the sidebar shell is deferred, see below)
- Priority: Should
- Story: As a staff user, I want both consoles to follow the reference prototype's design system, so that states, main actions and money read the same way on every screen, and the product looks like the bank's intended screens.
- Proves:
  - Score: none of its own, since the mechanics give visual polish no independent score. Its value is clarity and consistency in the demo: a status pill no longer looks like the primary button (audit finding 3), there is one main action per screen, and money and references use tabular and mono type. The prototype is the project team's picture of the intended screens, and the MVP is still our own build.
  - Scope: groups 1, 2, 3 and 5 of `docs/product/ui-ux-hardening-plan.md`, using the design system in `prototype-analysis.md` §9.
    - Tokens in `packages/ui/src/styles.css`: colours, radius, shadow and focus ring.
    - Fonts: self-hosted open-licensed fonts, only if the product owner approves the download (each file named with its source and size). Otherwise system fonts. Nothing is fetched from a font service at build or run time.
    - Primitives, then components: status pills, outcome and rule rows, grade badge, money and IDs, tables, page titles.
    - The 248 px sidebar shell: deferred (product owner, 2026-11-29). AIM-10 part 2 had no branch, so its gate was not met. It moves to a follow-up change reconciled with AIM-10 part 2, with design D14 of `aim-28-29-ui-ux-hardening` as its brief. Follow-up: AIM-32 (added 2026-11-30), widened to the redesign.
  - Rules:
    - Gold is for accents, never for text or focus rings on white.
    - Every text pair passes WCAG AA.
    - Colour is never the only signal.
    - Nothing in the prototype without a feature behind it is mocked (search, notifications, KPI grid).
    - Frontend only, no new dependency without asking, and e2e wording frozen.
- PRD: none (LND-PLT-003 theming at most)
- Change: openspec/changes/archive/2026-11-29-aim-28-29-ui-ux-hardening (branch `feat/AIM-28-29-ui-ux-hardening`, one PR with AIM-29: `[AIM-28][AIM-29] Harden the console UX and apply the prototype design system`)

## AIM-32 Redesign the console shell and screens (slice 1 of 2)
- Status: in-progress (built, PR pending: the four-item PR, merged with a green e2e run by Tue 1 Dec 08:00; AIM-32 is the last item kept)
- Priority: Should
- Story: As a staff user or tenant administrator, I want one shared frame around every console page (navigation, who I am, Sign out, what is simulated), so that I can move between screens, recover from errors and see what is not built.
- Proves:
  - Score: none of its own, since the mechanics give visual polish no score. Its value is clarity and the demo: one place for identity and Sign out, a way back from every screen, and visible labels for what is simulated and what is not built.
  - Source: the Claude Design redesign (7 pages, about 90 artboards at 1280 px and 360 px), kept local-only in "WhiteBank redesign (offline)" and never committed or quoted, read against `docs/product/claude-design-brief.md`. It is the follow-up AIM-28 deferred (the 248 px sidebar shell, design D14 of `aim-28-29-ui-ux-hardening`), widened to the redesign. It also closes manual-test finding F-2: New application has no way back.
  - Scope, slice 1:
    - Shell: a 248 px sidebar, and below 768 px a top bar with a Menu button. It carries role-filtered navigation, identity, Sign out, the "Prototype: services are simulated" label and a group headed "Not in this release".
    - The staff landing page is removed (assumption (a), confirmed). Staff land on the case list; the admin lands on Simulated services.
    - A shared page header, the case list as a table and as cards, and New application with "Back to cases" and Cancel.
    - Redesigned sign-in and admin Simulated services page.
    - Deferred: the customer-site placeholder restyle (`apps/web`, task 4.3, unticked in the archived change). It needs Tailwind and the UI package wired into `apps/web`, a new dependency the product owner has not approved for this release, so the placeholder stays as on main and design D13 lists the difference (`decisions.md`, 2026-11-30).
    - The admin Simulated services page says plainly that its controls are for demos and testing only and are turned off in production (`SIM_CONTROLS_ENABLED`), so they don't read as an admin feature (product owner, 2026-11-30).
    - The admin shell's "Not in this release" group also lists two administrator jobs this release defers (product owner, 2026-11-30; part of assumption (b)). AIM-32 built them as "User management" and "Product, rule and scorecard settings"; AIM-35 renames them "Editing users" and "Editing credit policy" (its `console-shell` delta supersedes AIM-32's two admin scenarios). If AIM-35 is cut, AIM-32's names return.
    - A branded "Page not found" (new), redrawn error and not-allowed views, loading skeletons and a restyled confirm dialog.
  - Out of scope, slice 2 (AIM-33): the case page (four tabs: Overview, Decision, Decision record, History; the "Next step" panel per role; the progress row; per-action confirmation wording).
  - Not adopted from the design:
    - Tab counts on the case list, because they need an API change.
    - Any control with nothing behind it.
  - Rules:
    - Frontend only: packages/ui, apps/backoffice, apps/admin and apps/e2e (`apps/web` unchanged, see the deferral above).
    - No API, database or token change. One dependency, `@radix-ui/react-select` in `packages/ui` for the styled Applicant list, approved by the product owner 2026-11-30 (`decisions.md`).
    - Every string the specs and e2e journeys assert is kept, unless the change's delta says otherwise.
    - Gold is never used as text.
  - Spec impact: new `console-shell`; changed `role-access` (the landing page is replaced), `staff-sign-in`, `console-ux`, `loan-applications` and `browser-journeys`.
  - Open for the product owner (assumptions built into the change, to confirm; also in `decisions.md`, "Open: calls still to make"):
    - (a) the staff landing page is removed. Confirmed by the product owner 2026-11-30 and built: staff land on the case list, the admin on Simulated services.
    - (b) the "Not in this release" items are always shown: the three shared ones ("Customer site", "Real credit bureau and KYC/AML", "Real core banking and payouts") in both consoles, plus, in the admin console, "Editing users" and "Editing credit policy" (AIM-35's names; AIM-32 alone shows "User management" and "Product, rule and scorecard settings"). Parked 2026-11-30: built as written, cheap to revert.
    - (c) the long "services are simulated" sentence is replaced by the shell label. Parked 2026-11-30: built as written, cheap to revert.
  - Timing: proposed after the 2026-11-29 code freeze (`decisions.md`, 2026-11-30).
- PRD: none
- Change: openspec/changes/archive/2026-11-30-aim-32-console-shell-redesign (archived on branch `feat/AIM-32-console-shell-redesign`, PR not yet opened: one PR with AIM-33, AIM-34 and AIM-35, `[AIM-32][AIM-33][AIM-34][AIM-35] Add the console shell, redesign every screen, paginate the case list and show admin settings read-only`; its task 4.3, the customer-site restyle, is deferred and unticked there; `decisions.md`, 2026-11-30)

## AIM-33 Redesign the case page (slice 2 of 2)
- Status: in-progress (built, PR pending: the four-item PR, merged with a green e2e run by Tue 1 Dec 08:00; third in the cut order, after AIM-35 and AIM-34)
- Priority: Should
- Story: As a loan officer, approver or loan operations user, I want the case page split into clear tabs with my next step shown, so that I can see where a case stands and what I should do without scrolling through everything.
- Proves: slice 2 of the redesign: the case page with four tabs (Overview, Decision, Decision record, History), the "Next step" panel per role, the progress row and per-action confirmation wording. No score of its own, like AIM-32. Depends on AIM-32.
- PRD: none
- Change: openspec/changes/archive/2026-11-30-aim-33-case-page-redesign (built in full and archived on branch `feat/AIM-32-console-shell-redesign` in its own commits, in the four-item PR; if the PR is not merged with a green e2e run by Tue 1 Dec 08:00, it comes out after AIM-35 and AIM-34, and AIM-32 merges alone; `decisions.md`, 2026-11-30)

## AIM-34 Paginate the case list with a cursor
- Status: in-progress (built, PR pending: the four-item PR, merged with a green e2e run by Tue 1 Dec 08:00; second in the cut order, after AIM-35)
- Priority: Should
- Story: As a staff user, I want the case list and the booking exceptions list in pages, newest first, so that I can reach every case, not only the newest 200.
- Proves:
  - Why: `GET /api/v1/applications` returns at most 200 rows (`CASE_LIST_LIMIT` in `packages/base/src/applications/case-views.ts`) and says nothing when it cuts the list, so the 201st newest case and every older one can't be seen. Closes manual-test question Q-1 (pagination), decided by the product owner on 2026-11-30.
  - Score: none of its own. It removes a silent limit on which cases each role can reach.
  - Design: keyset (cursor) pagination on the existing order (created_at DESC, id DESC) and the existing index `applications_tenant_status_idx`.
    - The cursor is the last row's case id. The server reads that case's created_at and id within the caller's tenant, so there is no millisecond and microsecond timestamp drift, and a cursor can't reach another tenant.
    - An unknown or another tenant's id gets 422 VALIDATION_FAILED, the same answer either way.
    - Not offset or page numbers: the queue changes all the time and cases leave a role's view as they move, so offsets would skip or repeat rows. A work queue needs no jump to a page.
  - API, non-breaking under ADR-005 R3: two optional query inputs, `limit` (1 to 100) and `cursor`, and the next page in a `Link: <…>; rel="next"` header. A caller that sends neither keeps today's behaviour (up to 200).
  - Consoles: 20 cases per page with "Show older cases" and "Back to newest", in the table and the phone cards. The Booking exceptions tab works the same way.
  - Not in scope: a total count, pagination on the case page (AIM-33's tabs handle its length), and pagination of the admin console's mode-change log, which shows the newest 50 changes (`decisions.md`, 2026-11-30).
  - Layers: API and packages/base (backend-dev), the backoffice case list (frontend-dev), browser journeys (apps/e2e). The security-reviewer joins, because the cursor is user input.
  - Spec impact: `loan-applications` (case list), `loan-booking` (booking exceptions list) and `browser-journeys` (journeys count cases across pages).
  - Risks: the demo seed has only a few cases, so a test must create more than one page. Journeys that look for an older case in the list may need the next page.
- PRD: none (no PRD ID asks for paging)
- Change: openspec/changes/archive/2026-11-30-aim-34-case-list-pagination (built and archived on branch `feat/AIM-32-console-shell-redesign` in its own commits, in the four-item PR; its task 4.1, the README and architecture docs, is still unticked there; `decisions.md`, 2026-11-30)

## AIM-35 Show users and credit policy read-only in the admin console
- Status: in-progress (built, PR pending: the four-item PR, merged with a green e2e run by Tue 1 Dec 08:00; first in the cut order)
- Priority: Should
- Story: As the tenant administrator, I want to see the staff users and the credit policy in force, read-only, so that the configured authority limits and decision versions are visible in one place.
- Proves:
  - Score: none of its own. It shows two scored capabilities in one place for the demo: capability 3 (every decision records its versions and can be reproduced) and capability 4 (the configured authority limit).
  - Scope:
    - "Users and roles" page: each seeded user's name, email, role and active status, grouped under "Staff console" and "Admin console" headings with a count each (redesign set 2, artboard 7). For approvers, the authority limit and the grades they may approve. Never passwords, password hashes or sessions.
    - "Credit policy" page: the versions in force by name (product, rule set, scorecard). The product's amount and tenor limits, auto-approval limit, rates by grade and processing fee; the rule set's knockouts, referral triggers and decision bands; the scorecard's points and grade bands. A line says each decision records these versions and can be replayed.
    - Both pages are labelled "Read only". The admin sidebar becomes Simulated services, Users and roles, Credit policy. Money is shown as exact strings (ADR-001).
    - API: two admin-only read endpoints under `/api/v1/admin/`, with paths built from `API_V1_BASE_PATH` (ADR-005). Tenant-scoped, tenant administrator only (a staff user gets 403). They read existing tables, so there is no migration.
  - Not in scope: editing users or the credit policy. The F8 rule and product editor stays in Won't. The admin shell's "Not in this release" group now lists the shared three plus "Editing users" and "Editing credit policy", in place of AIM-32's "User management" and "Product, rule and scorecard settings".
  - Layers: API, packages/base and packages/core (backend-dev), the admin console (frontend-dev), tests from the Scenarios (qa-tester), browser journeys (web-e2e). The security-reviewer joins, because the endpoints expose the staff list and the credit policy.
  - Spec impact: new `admin-read-only-views`, plus `role-access` (the route matrix) and `console-shell` (admin navigation and its "Not in this release" items).
  - Risk and cut rule: time. If the PR is not merged with a green e2e run by Tue 1 Dec 08:00, AIM-35 comes out first (its own commits, with the shared-file hunks split) and is listed as a deferral in the AIM-21 design notes.
- PRD: LND-PLT-001 (roles; read-only part only), LND-WF-004 (approval authority; read-only part only), LND-PC-006 (the config versions in force; read-only part only)
- Change: openspec/changes/archive/2026-11-30-aim-35-admin-read-only-views (built after AIM-34 and archived on branch `feat/AIM-32-console-shell-redesign` in its own commits, in the four-item PR, review round and e2e run; its task 4.1, the security, delivery-view and README docs, is still unticked there; `decisions.md`, 2026-11-30)

## AIM-27 Re-check a case referred after a provider outage
- Status: done
- Priority: Should
- Story: As a loan officer, I want to re-run the simulated service that was unavailable when a case was referred, once it is back, so that a case referred only because the bureau or KYC/AML was down can be assessed and approved on evidence instead of only declined.
- Proves: capability 6 told end to end: an outage refers the case rather than declining it, and a person can carry it on when the service returns (closes G-30, where S3-1 made outage referrals decline-only and narrowed A-26). The re-check re-runs only the missing simulated service and appends a new decision record with its inputs, versions and outcome; the earlier record is never updated (standard 3). The case stays REFERRED and becomes approvable when the new record meets S3-1 (a grade, a verified identity, a completed sanctions screening). A re-check that finds a decline leaves the case decline-only (product owner, 2026-11-29, Q2). A re-check moves no status, so it appends no case history entry; its decision record carries who, role, when, the service and the outcome (product owner, 2026-11-29, Q1 option B, following the G-34 reading). Depends on AIM-9 (the runtime fault switch the demo uses). The case-page re-check action shipped in this change. Video: the failure step can show outage, referral, re-check, then review.
- PRD: LND-NFR-005, LND-IH-003, LND-NFR-011
- Change: openspec/changes/archive/2026-11-29-aim-27-outage-recheck (merged in PR #23, case-page UI included)

## AIM-11 Disclosure statement before acceptance (slim)
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want a disclosure statement (net proceeds, finance charge and a schedule summary) shown before I record the borrower's acceptance, so that the borrower sees the cost of the loan first.
- Proves: product understanding (compliance built in, PRD principle P3); exact money on a second screen. Slim version: the figures come from the stored offer (ADR-004 R2, R6), with no new quote; the effective interest rate is labelled as deferred, a stated limitation because Philippine disclosure rules expect it (RA 3765 s.4, BSP Circular 730; sources in `decisions.md`). Build if time, after the AIM-10 part 2 journeys are stable, because it touches the acceptance step they exercise. Open for the product owner: is the borrower's acknowledgement stored, or only confirmed on screen?
- PRD: LND-CMP-002 (in part), LND-BKG-001
- Change:

## AIM-26 Route the API case-sensitively and strictly
- Status: done
- Priority: Should
- Story: As the product engineer, I want the API to answer only its exact lower-case paths, so that a later edge, proxy or log rule that matches paths can't be bypassed by changing the letter case.
- Proves: a hardened routing contract (a technical story, not one of the mvp-definition standards); case-sensitive (and, if chosen, strict) routing set on the Express instance before Nest creates its router, through a pre-configured Express adapter passed to `NestFactory.create` in `main.ts` and in the e2e test app; a mixed-case business path such as `/api/V1/backoffice/home` answers 404 as a problem detail; regression tests: mixed-case docs paths are 404 in production, a mixed-case sign-in answers 404 and never reaches the password check or the throttle, and a mixed-case admin home with a backoffice token cannot reach admin data. Binding note: ADR-005 amendment 2026-11-28 (`docs/adr/005-api-versioning.md`, "Amendments"), from the AIM-25 security review; Express's case-insensitive default predates AIM-25 and bypasses nothing in the app today, but fixing it is a behaviour change, so it was kept out of AIM-25. Build if time, finished by Sun 18:00; otherwise G-39 stays a documented limitation.
- PRD: none (engineering standard)
- Change: openspec/changes/archive/2026-11-29-aim-26-strict-routing (merged in PR #19)

## AIM-30 Make the simulation controls removable
- Status: done
- Priority: Should
- Story: As the team taking WhiteBank Lending towards real providers, I want every simulation control (the admin console's runtime fault switch from AIM-9, its endpoints and its record) to sit behind one setting and in clearly separate folders, so that it can be switched off in an environment that must not have it, or removed cleanly, without touching lending workflow or decision code.
- Proves: PRD LND-IH-007 (simulators are for development, demos, tests and training), LND-IH-008 (provider mode set in configuration; simulated results labelled) and LND-PLT-006 (feature flags); the mechanics standard "isolate simulated services" (each simulated service behind its own interface, with a way to trigger failures). It narrows ADR-006 R1's trade-off ("a switch that exists only outside production") into an enforced rule. One setting turns the switch off: its admin endpoints are not served and the admin page says the controls are off; the admin files live in one folder; the docs list exactly what to delete to remove the simulation controls.
- PRD: LND-IH-007, LND-IH-008, LND-PLT-006
- Change: openspec/changes/archive/2026-11-29-aim-30-simulation-controls (merged in PR #16; its archived task 6.3, the manual run with the setting off and on, is still unticked there)

## AIM-12 Read-only compliance user with an audit log view
- Status: deferred
- Priority: Should
- Story: As a compliance officer, I want to open every case and a searchable audit log without being able to change anything, so that I can trace who did what.
- Proves: role boundaries (every mutation by compliance is refused); traceable records. Deferred (2026-11-28): role boundaries are already proven across the five seeded roles, and an audit log beyond case history would touch every route (G-27 stays a stated limitation).
- PRD: LND-CMP-010, LND-PLT-004
- Change:

## AIM-13 Masked government ID with a logged reveal
- Status: deferred
- Priority: Should
- Story: As a loan officer, I want the applicant's government ID masked unless I confirm a reveal that is logged, so that personal data is shown only when needed.
- Proves: data protection; audit of sensitive access. Deferred (2026-11-28): no PRD requirement or mechanics capability asks for it, and the seeded data is synthetic.
- PRD: none cited in the analysis (prototype behavior)
- Change:

## AIM-14 Request information and a simulated statement upload
- Status: deferred
- Priority: Should
- Story: As a loan officer, I want to request more information on a referred case and receive a simulated bank statement analysis, so that thin-file cases can be reviewed on evidence.
- Proves: richer F2 review; upload validation errors; simulation labelled. Deferred (2026-11-28): large (a new status by migration, G-22, an upload and a new simulation) for a step the video doesn't need; its re-check part moved to AIM-27.
- PRD: LND-WF-007, LND-DOC-007
- Change:

## AIM-15 Withdraw an application before booking
- Status: deferred
- Priority: Should
- Story: As a loan officer, I want to withdraw an application before booking with a reason, so that abandoned cases close cleanly and free the duplicate check.
- Proves: illegal transitions rejected after booking; history entry with reason. Deferred (2026-11-28): needs a new status by migration (G-22) for no scored step or video moment; illegal moves are already refused.
- PRD: LND-WF-001, LND-WF-012
- Change:

## AIM-16 Save and resume a draft application
- Status: deferred
- Priority: Should
- Story: As a loan officer, I want to save an incomplete application as a draft and resume it later, so that I don't lose captured data.
- Proves: persistence; validation only on submit. Deferred (2026-11-28): capture, submit and decide stay one idempotent action (decisions.md, 2026-11-28), and data already survives refresh after submit. The mechanics' aim that loan officers don't lose captured work (capability 2) is read as server persistence after refresh or re-entry, proven by the `loan-applications` scenario "Case survives a reload" (assumption for the design notes, decisions.md 2026-11-29).
- PRD: LND-INT-003, LND-WF-001
- Change:

## AIM-17 Work-queue tabs and SLA chips
- Status: deferred
- Priority: Should
- Story: As a loan officer or approver, I want my queue split into mine, team and unassigned with SLA chips, so that I work the most urgent cases first.
- Proves: usable role flows. Deferred (2026-11-28): SLA chips need the clock and calendar already listed as Won't, and the role-filtered case lists (A-28) already give each role its work.
- PRD: LND-WF-002, LND-WF-003
- Change:

## Could

## AIM-18 AML re-screen before disbursement
- Status: deferred
- Priority: Could
- Story: As loan operations, I want the applicant re-screened against the simulated AML list before disbursement, so that a new sanctions hit stops the money.
- Proves: compliance detail; another failure path. Deferred (2026-11-28): it would reopen the booking check merged in PR #12 while the browser journeys are being written over it; screening at onboarding stays (G-3).
- PRD: LND-CMP-005, LND-BKG-001
- Change:

## AIM-19 Tamper-evident case history (hash chain)
- Status: deferred
- Priority: Could
- Story: As a compliance officer, I want each history entry chained to the previous one by hash, so that any edit outside the app is detectable.
- Proves: traceable records beyond append-only. Deferred (2026-11-28): history is already append-only with no update or delete path, and a hash chain shows nothing in the video.
- PRD: LND-CMP-010
- Change:

## AIM-20 Decision-mix view
- Status: deferred
- Priority: Could
- Story: As an approver, I want a simple count of auto-approved, referred and declined cases, so that I can see how the rules are behaving.
- Proves: product understanding; small reporting slice. Deferred (2026-11-28): little scoring value against the build-if-time items, and it adds a route and role-access rows near the freeze.
- PRD: LND-RPT-003
- Change:

## AIM-31 Give the e2e stack its own host ports
- Status: backlog
- Priority: Could (post-freeze)
- Story: As the product engineer, I want the browser suite's Compose project to use host ports of its own and a name per worktree, so that it can never run against the demo's default stack or share a project and volume with another worktree's run.
- Proves: closes G-49, a low finding of the AIM-10 part 2 security review, recorded as a limitation by the product owner on 2026-11-29. Today `apps/e2e/compose.e2e.yaml` keeps `compose.yaml`'s host ports (API 3000, consoles 3001 and 3002, database 5433) and the preflight defaults point at them, so a freshly reset default stack passes the fresh-stack check and the suite switches its fault modes and writes into its append-only tables; every worktree's e2e project also has the same name. Fix: own e2e host ports with `ports: !override` in the override, preflight defaults pointing at them, a harness check that they never equal `compose.yaml`'s, and possibly a project name per worktree. Until then: one stack at a time, and never run the browser suite while the demo's default stack is up (AIM-24); the AIM-21 design notes list the overlap as a limitation. Delivery tooling only, no behaviour change.
- PRD: none (engineering standard)
- Change:

## Won't (this release)
- Borrower-facing app or customer site (apps/web): out of scope in the mechanics; acceptance is recorded by staff (A-15).
- Branch officer role and branch intake: the mechanics name the loan officer as the one who creates applications.
- Salary and home loans, collateral, credit committee (F5, LND-COL-*, LND-WF-010): one personal loan only; committee is unreachable for this product.
- Collections and restructuring (F7, LND-CLX-*): after booking, outside application-to-booking.
- Rule, product and model editors, test harness, kill switch, maker-checker on config (F8, LND-DEC-001, LND-DEC-004, LND-PC-005): rules and product stay versioned seed data. Viewing them read-only is AIM-35.
- Email/file intake and OCR (F4, LND-INT-010, LND-DOC-002): not needed for the staff-entered journey.
- Model registry, shadow mode, drift and fairness monitoring (LND-AIS-007…010): the scorecard is a cold-start stand-in, not a production model.
- Notifications and reports (LND-NTF-*, LND-RPT-*; the decision-mix view AIM-20 is deferred): no demo or scoring value this weekend.
- Straight-through booking without a checker: booking is always maker-checked (prd-analysis A-2).
- Offer expiry, SLA escalation timers and business-hours calendars: need a clock and calendar for no demo value.
- SSO, MFA and multi-tenancy (tenant id is still stored, LND-NFR-007): test sign-in is what the mechanics ask for.
- Real providers, free trials or vendor sandboxes; real money or personal data; production infrastructure; mobile: excluded by the mechanics.
