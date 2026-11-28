# Backlog
Keys are AIM-<n>. Status: backlog | in-progress | done (append "(blocked: <reason>)" when blocked).
Acceptance lives in each item's OpenSpec change as GIVEN/WHEN/THEN Scenarios, written when the item is proposed.

Sources: `docs/product/mvp-definition.md` (scope; "capability n" and "standard n" mean its §1 lists), `prd-analysis.md`, `prototype-analysis.md`, `brief.md`. PRD ids use the PRD's own `LND-` form. Users are seeded staff only; applicants are seeded synthetic data. Web only. The Must order splits the five slices in mvp-definition §8 into ten thinner items (see `decisions.md`, 2026-11-27), so the keys here replace the §8 keys.

**Slices** (one OpenSpec change and one PR each; commits keep one ticket key each, see `decisions.md`): AIM-1 · AIM-2 + AIM-3 · AIM-4 + AIM-5 + AIM-6 · AIM-7 + AIM-8 4a (simulated core and disbursement) · AIM-7 + AIM-8 4b (booking and disbursement on the lending side) · AIM-9 · AIM-10 · AIM-25. Each item's "Change:" names its slice's change once proposed.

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
- Status: in-progress
- Priority: Must
- Story: As a loan officer, I want to capture an application for a seeded applicant against the personal loan product, with the three consents, and submit it, so that the case exists, survives refresh and starts its history.
- Proves: capability 2 (amount and tenor limits, incomplete input rejected, persistence); no duplicate open application; idempotent submit; case list and case page showing only the cases each role may see (A-20); append-only case history from the first transition; video "case history".
- PRD: LND-INT-005, LND-INT-006, LND-INT-007, LND-CMP-001, LND-PC-006, LND-WF-001, LND-WF-011
- Change: openspec/changes/aim-2-3-capture-and-decide (in progress)

## AIM-3 Automated decision with an immutable decision record
- Status: in-progress
- Priority: Must
- Story: As a loan officer, I want a submitted application decided automatically (knockouts, then scorecard, then bands and referral triggers) with readable reason codes, so that clean cases are approved, bad ones declined and the rest referred, and every outcome can be reproduced.
- Proves: capability 3 (knockouts before score, scorecard on simulated bureau data, approve/refer/decline, reason codes on every decline and referral, decision record with inputs and versions, replay check); simulated KYC/AML and bureau behind their own ports, labelled; video "decision record"; F1 up to auto-approval.
- PRD: LND-DEC-006, LND-AIS-001, LND-AIS-004, LND-IH-007, LND-IH-009, LND-NFR-011, LND-CMP-005
- Change: openspec/changes/aim-2-3-capture-and-decide (in progress)

## AIM-4 Loan officer recommends on a referred case
- Status: in-progress
- Priority: Must
- Story: As a loan officer, I want to review a referred case (applicant data, rule results, score, reasons, trigger, recommended terms) and recommend approve, decline or a counter-offer, so that the approver gets a reasoned recommendation.
- Proves: capability 4 (case view, recommendation, recorded reason when it differs from the automated outcome, A-17); F2 Joel Reyes counter-offer ₱120,000 / 36 months.
- PRD: LND-AIS-011, LND-WF-005
- Change: openspec/changes/aim-4-5-6-recommend-approve-accept (in progress)

## AIM-5 Approver decides within authority
- Status: in-progress
- Priority: Must
- Story: As an approver, I want to approve, decline or return a recommended case within my amount and grade authority, so that credit decisions stay within delegated limits and no one approves their own recommendation.
- Proves: capability 4 (configured authority limit; above it blocked with AUTHORITY_EXCEEDED, A-16); capability 1 (the user who prepared an override cannot approve it, compared by user id on the server); concurrent decisions: one wins, the other gets a conflict; idempotent approve.
- PRD: LND-WF-004, LND-WF-005, LND-CMP-011, LND-PLT-001
- Change: openspec/changes/aim-4-5-6-recommend-approve-accept (in progress)

## AIM-6 Record simulated offer acceptance and e-signature
- Status: in-progress
- Priority: Must
- Story: As a loan officer, I want to record the borrower's acceptance and simulated e-signature of the approved offer, so that auto-approved and approved cases can move to booking with a labelled, traceable acceptance.
- Proves: closes F1 and F2 before booking; simulated e-signature behind its own port with an outage trigger, labelled in the UI and history; confirmation before recording (A-15).
- PRD: LND-INT-005, LND-BKG-001
- Change: openspec/changes/aim-4-5-6-recommend-approve-accept (in progress)

## AIM-7 Book an accepted loan into the simulated core with maker-checker
- Status: in-progress
- Priority: Must
- Story: As loan operations, I want to submit a booking that a loan operations supervisor approves, so that the simulated core creates exactly one loan account and repayment schedule per application.
- Proves: capability 5 (booking maker-checker by user id, loan account and schedule, exact money and rounding per ADR-001, schedule reconciles, repeated booking cannot duplicate); simulated core banking behind its own port with an outage/timeout trigger, labelled; concurrency on the checker step and its limits written down (standard 5); video "loan account". Needs ADR-001 accepted.
- PRD: LND-BKG-001, LND-BKG-002, LND-BKG-004, LND-WF-005, LND-CMP-011
- Change: aim-7-8-simulated-core-and-disbursement (4a); aim-7-8-booking-and-disbursement (4b)

## AIM-8 Disburse a booked loan
- Status: in-progress
- Priority: Must
- Story: As a loan operations supervisor, I want my one booking check to book the loan and, in the same request, pay out the net proceeds (principal minus the processing fee) through the simulated disbursement service, so that the case ends with a disbursement record that agrees with the loan account.
- Proves: capability 5 (repeated disbursement cannot duplicate; records agree (G-21): status, decision record, offer, loan account, schedule and disbursement record agree, compared on money figures; every change in case history); simulated disbursement behind its own port with an outage/timeout trigger, labelled. Net amount (mvp-definition A-2) and the trigger (A-18) are set by ADR-003 R1 and R2.
- PRD: LND-BKG-003, LND-BKG-004
- Change: aim-7-8-simulated-core-and-disbursement (4a); aim-7-8-booking-and-disbursement (4b)

## AIM-9 Bureau outage and core timeout are handled safely
- Status: backlog
- Priority: Must
- Story: As loan operations, I want a failed booking to land in BOOKING_FAILED with a stored cause that I can retry with the same key when the core was unavailable (outage or timeout), a failed payout to leave the case BOOKED for me to retry with the same key, and a bureau outage to refer the case rather than decline it, so that failures never create duplicates or invented scores.
- Proves: capability 6 (demonstrable failure and safe retry, including a timeout after the core committed); only the "unavailable" cause is retryable, while "rejected" and "mismatch" are shown for escalation with no action in this release (ADR-003 R4, R8); outage/timeout trigger for every simulated service, set in the admin console (A-19); video "failure or retry". Slice 4b (aim-7-8-booking-and-disbursement) delivers the booking failure and retry and the payout retry; this item adds the admin-console fault control and the demo.
- PRD: LND-NFR-005, LND-IH-003, LND-IH-008, LND-BKG-005
- Change:

## AIM-10 End-to-end journeys in the browser
- Status: in-progress
- Priority: Must
- Story: As a loan officer, approver or loan operations user, I want the F1, F2 and failure-and-retry journeys proven by repeatable browser tests, so that I can trust the system with real lending decisions.
- Proves: capability 6 and deliverable 1's test list end to end (rule outcomes approve/refer/decline, out-of-limit amount, unauthorized action, authority breach, duplicate booking or safe retry); the video order F1, F2, failure or retry, then decision record, loan account and case history. Unit and integration tests ship with each item (definition of done); this item adds the browser journeys only. Playwright (new dependency) approved by the product owner on 2026-11-28.
- PRD: none beyond the items it exercises
- Change: aim-10-browser-harness (part 1; part 2, with F1 and F2 through offer acceptance, booking, disbursement and failure-and-retry, to follow once slice 4b is on main)

## AIM-25 Version the staff API under /api/v1
- Status: in-progress
- Priority: Must
- Story: As the product engineer, I want the staff API under /api/v1, so that a later breaking change can ship as v2 without breaking the consoles.
- Proves: a versioned API contract (a technical story, not one of the mvp-definition standards); business endpoints served under `/api/v1` by Nest URI versioning with default version 1; health and API docs stay unversioned (`/api/health`, `/api/docs`) so the Compose healthchecks don't move; an unversioned or unknown-version business path returns 404 as a problem detail; the route-access audit still covers every versioned route; one shared base-path constant used by both console API clients and the API e2e helpers; no behavior change beyond paths. Binding rule: ADR-005 (`docs/adr/005-api-versioning.md`, Accepted). Sequenced after slice 3 (AIM-4 + AIM-5 + AIM-6) reaches main, because slice 3 edits the console API clients and API e2e tests.
- PRD: none (engineering standard)
- Change: aim-25-api-versioning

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
- Proves: README (what it is, prerequisites including Docker, how to run with one Docker Compose command and how to test from a clean clone, seeded demo users and applicants, simulated services and how to trigger their failures, known limitations including the absence of a hosted environment); GitHub repo, design notes, AI evidence and video each opened with the judges' access; submission through the form only; submitted commit tagged; no changes after the deadline.
- PRD: none
- Change: none (release)

## Should

## AIM-11 Disclosure statement before acceptance
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want the disclosure statement (total cost of credit, effective rate, schedule summary from the core) shown and acknowledged before recording acceptance, so that the borrower sees the true cost first.
- Proves: product understanding (compliance built in); exact money on a second screen.
- PRD: LND-CMP-002, LND-BKG-001
- Change:

## AIM-12 Read-only compliance user with an audit log view
- Status: backlog
- Priority: Should
- Story: As a compliance officer, I want to open every case and a searchable audit log without being able to change anything, so that I can trace who did what.
- Proves: role boundaries (every mutation by compliance is refused); traceable records.
- PRD: LND-CMP-010, LND-PLT-004
- Change:

## AIM-13 Masked government ID with a logged reveal
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want the applicant's government ID masked unless I confirm a reveal that is logged, so that personal data is shown only when needed.
- Proves: data protection; audit of sensitive access.
- PRD: none cited in the analysis (prototype behavior)
- Change:

## AIM-14 Request information and a simulated statement upload
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want to request more information on a referred case and receive a simulated bank statement analysis, so that thin-file cases can be reviewed on evidence.
- Proves: richer F2 review; upload validation errors; simulation labelled.
- PRD: LND-WF-007, LND-DOC-007
- Change:

## AIM-15 Withdraw an application before booking
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want to withdraw an application before booking with a reason, so that abandoned cases close cleanly and free the duplicate check.
- Proves: illegal transitions rejected after booking; history entry with reason.
- PRD: LND-WF-001, LND-WF-012
- Change:

## AIM-16 Save and resume a draft application
- Status: backlog
- Priority: Should
- Story: As a loan officer, I want to save an incomplete application as a draft and resume it later, so that I don't lose captured data.
- Proves: persistence; validation only on submit.
- PRD: LND-INT-003, LND-WF-001
- Change:

## AIM-17 Work-queue tabs and SLA chips
- Status: backlog
- Priority: Should
- Story: As a loan officer or approver, I want my queue split into mine, team and unassigned with SLA chips, so that I work the most urgent cases first.
- Proves: usable role flows.
- PRD: LND-WF-002, LND-WF-003
- Change:

## AIM-26 Route the API case-sensitively and strictly
- Status: backlog
- Priority: Should
- Story: As the product engineer, I want the API to answer only its exact lower-case paths, so that a later edge, proxy or log rule that matches paths can't be bypassed by changing the letter case.
- Proves: a hardened routing contract (a technical story, not one of the mvp-definition standards); case-sensitive (and, if chosen, strict) routing set on the Express instance before Nest creates its router, through a pre-configured Express adapter passed to `NestFactory.create` in `main.ts` and in the e2e test app; a mixed-case business path such as `/api/V1/backoffice/home` answers 404 as a problem detail; regression tests: mixed-case docs paths are 404 in production, a mixed-case sign-in answers 404 and never reaches the password check or the throttle, and a mixed-case admin home with a backoffice token cannot reach admin data. Binding note: ADR-005 amendment 2026-11-28 (`docs/adr/005-api-versioning.md`, "Amendments"), from the AIM-25 security review; Express's case-insensitive default predates AIM-25 and bypasses nothing in the app today, but fixing it is a behaviour change, so it was kept out of AIM-25.
- PRD: none (engineering standard)
- Change:

## Could

## AIM-18 AML re-screen before disbursement
- Status: backlog
- Priority: Could
- Story: As loan operations, I want the applicant re-screened against the simulated AML list before disbursement, so that a new sanctions hit stops the money.
- Proves: compliance detail; another failure path.
- PRD: LND-CMP-005, LND-BKG-001
- Change:

## AIM-19 Tamper-evident case history (hash chain)
- Status: backlog
- Priority: Could
- Story: As a compliance officer, I want each history entry chained to the previous one by hash, so that any edit outside the app is detectable.
- Proves: traceable records beyond append-only.
- PRD: LND-CMP-010
- Change:

## AIM-20 Decision-mix view
- Status: backlog
- Priority: Could
- Story: As an approver, I want a simple count of auto-approved, referred and declined cases, so that I can see how the rules are behaving.
- Proves: product understanding; small reporting slice.
- PRD: LND-RPT-003
- Change:

## Won't (this release)
- Borrower-facing app or customer site (apps/web): out of scope in the mechanics; acceptance is recorded by staff (A-15).
- Branch officer role and branch intake: the mechanics name the loan officer as the one who creates applications.
- Salary and home loans, collateral, credit committee (F5, LND-COL-*, LND-WF-010): one personal loan only; committee is unreachable for this product.
- Collections and restructuring (F7, LND-CLX-*): after booking, outside application-to-booking.
- Rule, product and model editors, test harness, kill switch, maker-checker on config (F8, LND-DEC-001, LND-DEC-004, LND-PC-005): rules and product stay versioned seed data.
- Email/file intake and OCR (F4, LND-INT-010, LND-DOC-002): not needed for the staff-entered journey.
- Model registry, shadow mode, drift and fairness monitoring (LND-AIS-007…010): the scorecard is a cold-start stand-in, not a production model.
- Notifications and reports beyond AIM-20 (LND-NTF-*, LND-RPT-*): no demo or scoring value this weekend.
- Straight-through booking without a checker: booking is always maker-checked (prd-analysis A-2).
- Offer expiry, SLA escalation timers and business-hours calendars: need a clock and calendar for no demo value.
- SSO, MFA and multi-tenancy (tenant id is still stored, LND-NFR-007): test sign-in is what the mechanics ask for.
- Real providers, free trials or vendor sandboxes; real money or personal data; production infrastructure; mobile: excluded by the mechanics.
