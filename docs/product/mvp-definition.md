# MVP definition: WhiteBank Lending

Sources: the Program Mechanics (scope, engineering standards, deliverables, scoring; it wins on scope), the PRD (`prd-analysis.md`), the reference prototype (`prototype-analysis.md`) and the Workflow Port Kit (stack and workflow). Where the materials are silent, the call is an assumption (A-n) to carry into the design notes. Drafted 2026-11-27; the product owner approves scope.

## 1. What the mechanics requires (paraphrased)
**Capabilities**
1. Roles and segregation of duties: test sign-in for at least three seeded roles (loan officer, approver, loan operations); permissions enforced on the backend; the user who prepares an override or a booking cannot approve it.
2. Application and persistence: a loan officer creates an application for a seeded applicant against a seeded personal loan product with amount and tenor limits (or an equivalent API submission); out-of-limit and incomplete applications are rejected; data survives refresh.
3. Automated decision: knockout rules before any score; a simple scorecard on simulated bureau data mapping to auto-approve, refer or auto-decline; readable reason codes on every decline and referral; a reproducible decision record (inputs, rule or scorecard version, outcome).
4. Referral review: the case shows applicant data, rule results, score, reasons and the referral trigger; the officer recommends approve, decline or counter-offer; the approver acts within a configured authority limit, and cases above it are blocked or escalated; a recommendation that differs from the automated outcome needs a recorded reason.
5. Booking integrity: loan operations books an approved loan into a simulated core, creating a loan account and repayment schedule; money exact, schedule reconciles to principal plus interest, rounding documented; repeated booking or disbursement cannot duplicate; status, decision record, loan account, schedule and disbursement record agree; every state change is in the case history.
6. Failure and tests: at least one demonstrable failure or safe retry; repeatable automated tests for decision rules, authority limits, role boundaries and duplicate booking protection.

**Engineering standards:** backend enforcement · exact money with documented rounding · reproducible decisions · consistent records · safe duplicate handling with concurrency limits documented · clear outcomes, confirmations and errors · tests for success, invalid input and unauthorized actions · transparency about simulations, assumptions and gaps · each simulated service behind its own interface with an outage or timeout trigger.

**Out of scope:** real providers (no APIs, free trials or sandboxes), real money or personal data, the whole platform, a borrower-facing app, a production ML model, production infrastructure, mobile.

**Deliverables (minimums):** MVP on the provided dev environment with the reference stack (none is provided, so it runs locally with Docker Compose: A-21 in `brief.md`), at least one auto-decided and one referred case, tests, seeded users and applicants, and a clear simulation boundary · design notes, 4–6 pages: problem and scope with success criteria, one referred journey with acceptance criteria, system diagram, lifecycle diagram, security boundaries, three technical decisions, limitations · AI evidence: one workflow diagram and up to 500 words (or a structured log) · video ≤ 10 minutes: F1 auto-approved, F2 referred, one failure or retry, then the decision record, loan account and case history.

**Scoring:** submitted work 50 (app and UX 15, correctness and tests 15, design 7, product 5, AI controls 5, consistency 3) and defense 50; each criterion rated 0–4. Polish and tool choice have no independent score.

## 2. Scope
| Must | Should | Won't (this release) |
|---|---|---|
| Test sign-in for seeded staff; roles enforced on the backend | Read-only compliance user with an audit log view | Borrower app (mechanics) |
| Loan officer creates an application: validation, 3 consents, duplicate check | Request information, then simulated statement upload | Salary and home loans, collateral, committee (F5) |
| Decision engine: knockouts → scorecard → bands and triggers, reason codes | Withdraw; save and resume drafts | Collections and restructuring (F7) |
| Immutable decision record and a replay check | Masked government ID with a logged reveal | Rule and product editor, harness, kill switch (F8) |
| Officer recommends approve, decline or counter-offer; override reason | Work-queue tabs and SLA chips | OCR and email intake (F4), branch officer |
| Approver approves, declines or returns within authority | Disclosure statement before acceptance | Reports, model registry, notifications |
| Simulated offer acceptance and e-signature, labelled | | SSO, MFA, multi-tenancy (tenant id still stored) |
| Booking maker plus supervisor checker; simulated core creates account, schedule and disbursement | | |
| Bureau outage → referral; core timeout → exception and idempotent retry | | |
| Append-only case history on every transition | | |
| Unit, integration and e2e tests for the mechanics' list | | |

## 3. Users and seed data (synthetic)
- Staff: Paolo Tan (loan officer); Rina Aquino (approver, ₱1,000,000, grades A–C); Ben Castro (approver, ₱250,000; A-1, so an authority breach can be demonstrated); Marco Bautista (loan operations, booking maker); Ella Reyes (loan operations supervisor, booking checker); optional Diane Yu (compliance, read-only).
- Applicants: Maria Santos (F1, score 742 A, auto-approve) · Joel Reyes (F2, thin file, 612 C, refer, counter-offer ₱120,000 / 36 months) · Ramon Cruz (sanctions knockout) · Liza Navarro (income mismatch) · Nico Villareal (DTI 43%) · Rafael Gomez (₱500,000, above Ben's authority).
- Product: personal loan ₱20,000–₱500,000, 6–36 months, auto-approval limit ₱300,000; add-on rate per month by grade A 1.2%, B 1.4%, C 1.6%, D 1.8%, E 2.0%; processing fee 2% (prototype values).
- Decision engine (prototype values): knockouts age 21–65, sanctions, existing default; triggers DTI > 40%, declared vs verified income > 15%, thin file, amount above the auto limit, score 600–699; bands approve ≥ 700, refer 600–699, decline < 600; grades A ≥ 740, B ≥ 700, C ≥ 600, D ≥ 560.

## 4. Lifecycle
```
DRAFT → SUBMITTED → AUTO_APPROVED ─────────────┐
                  → AUTO_DECLINED (end)         │
                  → REFERRED → RECOMMENDED → APPROVED ─┤
                       ↑          │       → DECLINED (end)
                       └─ return ─┘                    │
                                   OFFER_ACCEPTED (simulated e-sign) ←┘
   → BOOKING_PENDING_CHECK (maker) → BOOKED → DISBURSED
                       ↘ BOOKING_FAILED → retry with the same key
```
One transition function checks status, role, user id, authority and version; illegal moves return 409; each transition appends a case event in the same transaction.

## 5. Architecture (kit layout)
- apps/api: NestJS bootstrap, controllers, and the simulated adapters (credit bureau, KYC/AML, core banking, e-signature, disbursement), each with an outage/timeout switch and labelled results.
- packages/contracts: the port interfaces. packages/base: feature modules and migrations. packages/core: shared DTOs, guards, utils and framework-free API types. packages/ui: shared components.
- apps/backoffice: staff console (queues, case, approvals, booking, loan account). apps/admin: admin console (users, simulated-service controls). apps/web: customer site, out of MVP scope.
- Everything runs locally with one Docker Compose command: PostgreSQL, the API, the web apps and the seed (no dev environment is provided, A-21). Simulated core keeps its records apart from lending's (separate schema), so the simulation boundary and the core's ownership of the loan account are visible.

## 6. Money
Per ADR-001 (proposed): `numeric` + decimal.js, add-on interest, instalments rounded half-up with the remainder on the last, schedule reconciled at creation. Example ₱120,000 / 36 / C: interest ₱69,120.00, instalments ₱5,253.33 × 35 + ₱5,253.45, fee ₱2,400.00. Open: disburse net proceeds (₱117,600) or gross (A-2).

## 7. Trust controls and where they are enforced
| Control | Enforced in | Proven by |
|---|---|---|
| Role and record checks on every endpoint, including case reads | guard + service policy | integration test per role per endpoint |
| Maker-checker (override, booking) | service, user ids, same transaction | self-check and wrong-role tests |
| Authority (amount and grade) | approval service | Ben approving Rafael → `AUTHORITY_EXCEEDED` |
| No duplicate application | service + partial unique index | 409 test |
| Idempotent submit, approve, book, disburse | idempotency keys + unique constraints + the core simulator's key ledger | double submit; timeout-after-commit retry returns the same account |
| Concurrency | row lock or version column | parallel approve/check: one wins, one 409 |
| Reproducible decisions | stored inputs + versions; replay | replay equals stored outcome |
| Bureau outage → referral, no invented score | decision service | test and demo |

## 8. Delivery slices
Superseded by `BACKLOG.md`, which splits these five slices into AIM-1…AIM-10 and adds AIM-0 (setup) and AIM-21…AIM-24 (the four deliverables). Kept for the reasoning:

| Slice | Proves | Now |
|---|---|---|
| Walking skeleton: workspace apps, Postgres, sign-in for seeded staff, roles, seed data, deploy | it runs where the judges look; role boundaries | AIM-1 |
| Application capture and automated decision with decision record (F1 to offer) | validation, duplicates, knockouts, scorecard, reason codes, reproducibility | AIM-2, AIM-3 |
| Referral review and approval within authority (F2 to approval) | override reason, authority limits, maker-checker | AIM-4, AIM-5 |
| Booking, simulated core, schedule and disbursement | exact money, idempotent booking, maker-checker, records agree | AIM-6, AIM-7, AIM-8 |
| Failure handling and end-to-end tests (outage, timeout retry, F1, F2) | safe failure, repeatable tests, video script | AIM-9, AIM-10 |

## 9. Assumptions and open decisions
Later assumptions (A-15 onwards) are in the assumptions log in `brief.md`.
- A-1 Second approver with a ₱250,000 limit so "blocked above authority" can be shown (the prototype's single ₱1M limit can't be exceeded by a personal loan).
- A-2 Disbursement amount: net proceeds (recommended) or gross. Product owner to decide.
- A-3 Prototype values (pricing, bands, limits) are used where the PRD gives none; the PRD says it was updated to match the prototype.
- A-4 The Port Kit is the participant guide; OpenSpec stays on the release line that generates its /opsx commands (decisions.md).
- Settled: no dev environment is provided, so the app runs with Docker Compose (A-21); sign-in is a JWT issued by the API and kept in an httpOnly console cookie (ADR-002); Playwright for e2e, approved by the product owner on 2026-11-28 as a dev dependency of `apps/e2e` installed with pnpm, Chromium only (decisions.md).
