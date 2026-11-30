# PRD traceability

Every requirement ID in the WhiteBank Lending PRD (Draft v0.1, 139 IDs), mapped to the design and then to delivery. The PRD is confidential, so each topic is a short paraphrase; the ID is the reference.

Columns:
- **Coverage** (design scope for this release): **MVP** the design covers it within the mechanics' scope; **Partial** some of it, the rest deferred; **Deferred** not in this release, with the reason.
- **Design element**: the architecture section (§n) that answers it; the [README](README.md) maps each section to its file.
- **Delivery or reason**: the AIM item and its state, or why it is deferred. States: Built (`main`, at 2f07ce2, including slice 4a, slice 3 and AIM-25); Built (main, PR #15) for AIM-9, merged at 97107a3; Built (main, PR #16) for AIM-30; Built (main, PR #17) for AIM-28 and AIM-29, whose archive followed in PR #18 (§13, G-47 closed); Built (main, PR #23) for AIM-27, merged at b35cc7e; Built (branch, awaiting the PR) for AIM-32 to AIM-35, archived on `feat/AIM-32-console-shell-redesign` and not yet merged (§13); Planned. These states reflect `main` at be83236 (updated 2026-11-29), plus that branch (2026-11-30). Slice 4b has since merged (PR #12), but its rows still read Planned until they are reviewed (G-42). "No item" means the design covers it but no ticket does yet (a gap in §14).

Deferral reasons:
- *Mechanics scope*: one personal loan from application to booking, staff only, web only; no borrower-facing app, rest of the platform, production ML model, production infrastructure, real providers, real money or regulatory reports.
- *Won't*: BACKLOG.md "Won't (this release)", which applies the mechanics' scope.
- *Phase 2*: the PRD's own phase 2.

## Summary

| Module | IDs | MVP | Partial | Deferred |
|---|---|---|---|---|
| Product configurator (PC) | 9 | 1 | 3 | 5 |
| Application intake (INT) | 9 | 3 | 2 | 4 |
| Workflow and case management (WF) | 12 | 2 | 8 | 2 |
| Documents and e-signature (DOC) | 7 | 0 | 3 | 4 |
| Collateral (COL) | 6 | 0 | 0 | 6 |
| Booking and disbursement (BKG) | 6 | 2 | 3 | 1 |
| Borrower self-service (SS) | 8 | 0 | 2 | 6 |
| Collections (CLX) | 8 | 0 | 0 | 8 |
| Reporting (RPT) | 7 | 0 | 1 | 6 |
| Notifications (NTF) | 3 | 0 | 0 | 3 |
| Platform (PLT) | 6 | 0 | 3 | 3 |
| Rules engine (DEC) | 9 | 1 | 4 | 4 |
| AI scoring (AIS) | 12 | 2 | 3 | 7 |
| Integration hub (IH) | 9 | 1 | 5 | 3 |
| Non-functional (NFR) | 16 | 2 | 8 | 6 |
| Compliance (CMP) | 12 | 1 | 4 | 7 |
| **Total** | **139** | **15** | **49** | **75** |

The PRD skips LND-INT-008 and LND-INT-009; the 139 count does not include them.

## 6.1 Product configurator (PC)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-PC-001 | Products reference a core product plus origination settings | Partial | §1 P1, §5 configuration versions | Product v1 seeded: AIM-1, Built. No core product reference (G-26); editors Won't. |
| LND-PC-002 | Amount, tenor, pricing grid, fees | Partial | §1 P1, §5 | Limits, grade rates, 2% fee seeded: AIM-1, Built. No segment, channel or promo pricing. |
| LND-PC-003 | Configurable form fields | Deferred | — | Won't: configuration editors (mechanics scope). |
| LND-PC-004 | Document checklists per product | Deferred | — | No documents in scope (mechanics scope). |
| LND-PC-005 | Versioned config with publish workflow and maker-checker | Partial | §1 P1, §9 immutable versions | Immutable versions: AIM-1 Built, scorecard AIM-3 Built (main). The versions in force shown read only to the tenant administrator: AIM-35, Built (branch, awaiting the PR). Publish workflow Won't (F8). |
| LND-PC-006 | In-flight applications keep their version | MVP | §5 pinned versions | AIM-2, Built (main). |
| LND-PC-007 | Export and import config | Deferred | — | One local environment; seed data only. |
| LND-PC-008 | Eligibility pre-check API | Deferred | — | Mechanics scope: no borrower or marketing channel. |
| LND-PC-009 | Secured-loan settings | Deferred | — | Personal loan only; collateral Won't. |

## 6.2 Application intake (INT)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-INT-001 | Embeddable journey for the bank's apps | Deferred | §2b | Mechanics scope: no borrower-facing app. `apps/web` placeholder Built (AIM-1). |
| LND-INT-002 | Pre-fill from core and KYC | Partial | §5 Party | Seeded applicant chosen by the officer: AIM-2, Built (main). No core customer read. |
| LND-INT-003 | Save and resume | Deferred | §6 (one-request submit) | Not required by the mechanics; drafts AIM-16 (Should), Planned. |
| LND-INT-004 | Calculator and offer from core calculation | Partial | §4 core quote, §8 | Core quote: AIM-7, Built (main). Offer prepared from the quote and stored as returned: AIM-6, Built (main) (G-1 closed, ADR-004). Borrower calculator Deferred (no borrower channel). |
| LND-INT-005 | Staff-assisted intake | MVP | §6 capture, §8a | AIM-2, Built (main). |
| LND-INT-006 | Consent capture with version, time, channel | MVP | §5 ConsentRecord, §6 | AIM-2, Built (main). |
| LND-INT-007 | Duplicate detection | MVP | §6 guard, §9 | AIM-2, Built (main). |
| LND-INT-010 | Email and file intake with OCR | Deferred | — | Won't: F4 (mechanics scope). |
| LND-INT-011 | Lead capture, pre-approved offers | Deferred | — | Mechanics scope: no borrower or marketing channel. |

## 6.3 Workflow and case management (WF)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-WF-001 | Configurable workflow stages | Partial | §6 status machine | One fixed machine: AIM-2, Built (main). Per-product configuration Deferred. |
| LND-WF-002 | Queues and assignment | Partial | §9 case visibility | Case list by role and status: AIM-2, Built (main); 20 a page with a cursor, booking exceptions too: AIM-34, Built (branch, awaiting the PR). Queues AIM-17 (Should), Planned. |
| LND-WF-003 | SLA timers and escalation | Partial | — | SLA chips AIM-17 (Should), Planned. Escalation and calendars Won't. |
| LND-WF-004 | Approval matrix with delegated authority | Partial | §6 approve guard | Amount being approved and grade, authority applied stored: AIM-5, Built (main); authority rows AIM-1, Built. Product and exception dimensions Deferred. |
| LND-WF-005 | Maker-checker on approval, override, booking, disbursement | MVP | §6, §9 | Override and approval, recommender ≠ approver in the service and the database: AIM-4/AIM-5, Built (main); booking and payout under one check AIM-7/AIM-8 (slice 4b), Planned (G-5). |
| LND-WF-006 | Unified case view | Partial | §7 case view, §9 | Case page: AIM-2/AIM-3, Built (main); review, approver and offer panels AIM-4 to AIM-6, Built (main). The outcome with its reasons, labelled as the automated decision; the decision a person made in the header; failing rules first with all shown, the schedule in a scroll region: AIM-29, Built (main, PR #17). Four tabs (Overview, Decision, Decision record, History), each at its own address, the progress row and the Next step panel per role: AIM-33, Built (branch, awaiting the PR). The page reflects the API and decides nothing (one card's wording, G-60). No documents, relationship data or notes. |
| LND-WF-007 | Information requests to the borrower | Partial | §6 INFO_REQUESTED (Deferred) | AIM-14 (Should), Planned; status missing from delivery (G-22). |
| LND-WF-008 | Credit memo | Deferred | — | Not needed for the mechanics' review. |
| LND-WF-009 | Counter-offer accepted or rejected | Partial | §6, §8b | Counter-offer AIM-4 and its acceptance AIM-6, Built (main). Rejection Deferred (no borrower channel). |
| LND-WF-010 | Credit committee | Deferred | — | Won't: unreachable for this product (A-16). |
| LND-WF-011 | Full history with before and after values | MVP | §5 CaseEvent, §6 | AIM-2, Built (main). |
| LND-WF-012 | Withdrawal, expiry, cancellation | Partial | §6 WITHDRAWN (Deferred) | Withdraw AIM-15 (Should), Planned; status missing (G-22). Expiry Won't. |

## 6.4 Documents and e-signature (DOC)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-DOC-001 | Upload with validation and scanning | Partial | §6 INFO_REQUESTED (Deferred) | Simulated statement upload AIM-14 (Should), Planned. No scanning or storage. |
| LND-DOC-002 | OCR with mismatch flags | Deferred | §7 income mismatch trigger | Won't: F4. Officer enters verified income (A-24). |
| LND-DOC-003 | Document checklist per case | Deferred | — | No documents in scope. |
| LND-DOC-004 | Template documents | Deferred | §6 disclosure (Deferred) | No document generation; disclosure screen AIM-11 (Should). |
| LND-DOC-005 | E-signature with certificate | Partial | §4 ESignaturePort, §6 | Simulated signature through `ESignaturePort`: AIM-6, Built (main). No certificate. |
| LND-DOC-006 | Versioned document store | Deferred | — | No documents in scope. |
| LND-DOC-007 | Bank statement analysis | Partial | §6 INFO_REQUESTED (Deferred) | AIM-14 (Should), Planned, simulated. |

## 6.5 Collateral (COL)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-COL-001 | Collateral register | Deferred | — | Won't: unsecured personal loan only (mechanics scope). |
| LND-COL-002 | Appraisals | Deferred | — | As above. |
| LND-COL-003 | Loan-to-value checks | Deferred | — | As above. |
| LND-COL-004 | Liens and insurance | Deferred | — | As above. |
| LND-COL-005 | Re-appraisal and release | Deferred | — | As above. |
| LND-COL-006 | Deposit holds in core | Deferred | — | As above. |

## 6.6 Booking and disbursement (BKG)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-BKG-001 | Pre-booking checklist | Partial | §6 booking guards | Approved, accepted and signed records: AIM-5/AIM-6, Built (main); the checklist at booking: slice 4b, Planned. Disclosure (G-2) and re-screen (G-3) Deferred. |
| LND-BKG-002 | Core account created, reference kept | MVP | §4, §5, §8 | Core side AIM-7, Built (main); lending side slice 4b, Planned. |
| LND-BKG-003 | Disbursement, incl. third party and split | Partial | §4 DisbursementPort, §6 | One payout per account: AIM-8, Built (main) and slice 4b, Planned. Destination missing (G-24); split Deferred. |
| LND-BKG-004 | Idempotent booking | MVP | §6, §8c, §9 | Core key ledger AIM-7/AIM-8, Built (main); maker key slice 4b, Planned. |
| LND-BKG-005 | Failure handling and exception queue | Partial | §6 BOOKING_FAILED, §8c | BOOKING_FAILED with a cause, the exceptions list and the same-key retry: slice 4b (ADR-003 R4), merged, not yet reviewed (G-42). Runtime trigger and failure demo through the admin switch: AIM-9, Built (main, PR #15). No reconciliation report. |
| LND-BKG-006 | Staged disbursement | Deferred | — | Phase 2. |

## 6.7 Borrower self-service (SS)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-SS-001 | Borrower status tracker | Deferred | — | Mechanics scope: no borrower-facing app. |
| LND-SS-002 | Offer review with disclosure | Partial | §6 offer acceptance | Staff record acceptance after a confirmation showing the offer figures: AIM-6, Built (main) (A-15). Disclosure AIM-11 (Should). |
| LND-SS-003 | Loan view read from core | Partial | §4 find account, §5 | Staff view through the core port: port AIM-7, Built (main); screen slice 4b, Planned. No borrower dashboard. |
| LND-SS-004 | Repayment and auto-debit | Deferred | — | Mechanics scope: ends at booking. |
| LND-SS-005 | Statements and certificates | Deferred | — | As above. |
| LND-SS-006 | Payoff quotes | Deferred | — | As above. |
| LND-SS-007 | Restructuring requests | Deferred | — | As above; collections Won't. |
| LND-SS-008 | Top-up offers | Deferred | — | Mechanics scope: no borrower channel. |

## 6.8 Collections and recovery (CLX)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-CLX-001 | Delinquency feed | Deferred | — | Won't: after booking (mechanics scope). |
| LND-CLX-002 | Collection strategies | Deferred | — | As above. |
| LND-CLX-003 | Reminders | Deferred | — | As above. |
| LND-CLX-004 | Collector queues | Deferred | — | As above. |
| LND-CLX-005 | Restructuring and settlement | Deferred | — | As above. |
| LND-CLX-006 | Collection agencies | Deferred | — | Phase 2. |
| LND-CLX-007 | Contact rules | Deferred | — | As above. |
| LND-CLX-008 | Write-off and recovery | Deferred | — | As above. |

## 6.9 Analytics and reporting (RPT)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-RPT-001 | Origination funnel | Deferred | — | Won't: reports. |
| LND-RPT-002 | Turnaround and SLA | Deferred | — | Won't: reports. |
| LND-RPT-003 | Decision mix | Partial | §7 decision records | AIM-20 (Could), Planned. |
| LND-RPT-004 | Portfolio quality | Deferred | — | Mechanics scope: no servicing. |
| LND-RPT-005 | Collections performance | Deferred | — | Collections Won't. |
| LND-RPT-006 | Scheduled exports | Deferred | — | Won't: reports. |
| LND-RPT-007 | Regulatory extracts | Deferred | — | Mechanics scope: no regulatory reports. |

## 6.10 Notifications (NTF)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-NTF-001 | Borrower notifications | Deferred | — | Won't; no borrower channel. |
| LND-NTF-002 | Staff notifications | Deferred | — | Won't. |
| LND-NTF-003 | Delivery log | Deferred | — | Won't. |

## 6.11 Platform and administration (PLT)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-PLT-001 | Reuse backoffice identity, SSO, MFA | Partial | §2 (MVP-only identity), §9 | Seeded staff sign-in: AIM-1, Built (ADR-002). SSO and MFA Won't. |
| LND-PLT-002 | Multi-tenant isolation | Deferred | §5 tenant id | Phase 2. |
| LND-PLT-003 | Branding and localisation | Partial | §3, §11 (NFR-014) | One bank, PHP and en-PH. Within that locale: one money format (₱12,000.00) and one date format (day first, times in Manila) on every console page, and one set of design tokens for both consoles: AIM-28/AIM-29, Built (main, PR #17). Per-bank branding, other languages and other currencies Deferred. |
| LND-PLT-004 | Immutable, searchable audit log | Partial | §5 CaseEvent, §9 | Case history AIM-2, Built (main). Simulated service mode changes recorded append-only, including start-up resets: AIM-9, Built (main, PR #15; ADR-006 R3, R4). Audit view AIM-12 (Should); sign-ins, reads and other actions not audited (G-27). |
| LND-PLT-005 | Holiday calendars | Deferred | — | Won't. |
| LND-PLT-006 | Feature flags | Deferred | §9 | One fixed module set. The one exception: the simulator controls are switched on or off by a start-up setting, `SIM_CONTROLS_ENABLED`, and are off in production, AIM-30, Built (main, PR #16; ADR-006 AIM-30 amendment). No general feature flags. |

## 7.2 Rules engine (DEC)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-DEC-001 | No-code rules editor | Deferred | — | Won't: F8 (mechanics scope). |
| LND-DEC-002 | Rule types | Partial | §7 | Knockouts, triggers, derived DTI and income variance: rule set AIM-1 Built, engine AIM-3 Built (main). No warnings or pricing adjustments. |
| LND-DEC-003 | Versioned rule sets, publish, effective dates | Partial | §1 P1, §7 | Immutable versions: AIM-1, AIM-3. No publish workflow or dates. |
| LND-DEC-004 | Test harness | Deferred | §7 replay | Won't: F8. Replay re-runs one stored decision (AIM-3). |
| LND-DEC-005 | Bands and auto-approval limit | MVP | §7 | AIM-3, Built (main). |
| LND-DEC-006 | Referral triggers | Partial | §7 | Seven triggers: AIM-3, Built (main). No policy-exception, related-party or confidence trigger. |
| LND-DEC-007 | Decline reason codes for borrowers | Partial | §7 reason codes | Staff wording: AIM-3, Built (main). Borrower wording Deferred (no borrower channel). |
| LND-DEC-008 | External decision engine | Deferred | — | One built-in engine is enough for the mechanics. |
| LND-DEC-009 | Champion/challenger | Deferred | — | Phase 2. |

## 7.3 AI credit scoring (AIS)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-AIS-001 | Score, grade, PD, terms, reasons in 2 s | Partial | §7, §11 | AIM-3, Built (main). No PD; not timed. |
| LND-AIS-002 | Bureau, application and core features | Partial | §7 | Bureau and application only: AIM-3. No core behavioural data. |
| LND-AIS-003 | Explainable reasons | Partial | §7 | Score breakdown and staff reasons: AIM-3. No borrower mapping. |
| LND-AIS-004 | Cold-start scorecard | MVP | §7 | AIM-3, Built (main) (A-25). |
| LND-AIS-005 | Tenant-trained models | Deferred | — | Mechanics scope: no production ML model. |
| LND-AIS-006 | Pooled models | Deferred | — | Phase 2. |
| LND-AIS-007 | Shadow mode | Deferred | — | Won't (mechanics scope). |
| LND-AIS-008 | Model registry | Deferred | §5 versions | Won't; the scorecard is a versioned row, not a registry. |
| LND-AIS-009 | Model monitoring | Deferred | — | Won't. |
| LND-AIS-010 | Fairness testing | Deferred | — | Won't. |
| LND-AIS-011 | Override capture with reason | MVP | §6 recommend guard | Reason code and note on an override: AIM-4, Built (main) (A-17). |
| LND-AIS-012 | Prohibited features | Deferred | — | Mechanics scope: no production model. |

## 9.1 Integration hub (IH)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-IH-001 | Standard contract per category | MVP | §4, §12 | Bureau, KYC/AML AIM-3 and core, disbursement AIM-7/AIM-8, Built (main); e-signature AIM-6, Built (main). |
| LND-IH-002 | Per-tenant providers, vaulted credentials | Deferred | §12 | Mechanics scope: no real providers. |
| LND-IH-003 | Timeouts, retries, breakers, fallback | Partial | §8c, §8d, §12 | Deadline and referral AIM-3; core key ledger for a safe retry AIM-7, Built (main); offer quote and e-signature retried by the officer, AIM-6, Built (main); booking retry with the same key slice 4b, merged, not yet reviewed (G-42); outages and timeouts triggered at runtime AIM-9, Built (main, PR #15); a loan officer re-checks the service that was unavailable once it is back, AIM-27, Built (main, PR #23). No automatic retry with backoff, no circuit breaker (ADR-006). |
| LND-IH-004 | Raw call log | Partial | §7 decision record, §12 | Results in the record: AIM-3. No raw log. |
| LND-IH-005 | Result caching | Deferred | §12 | Deterministic simulations. |
| LND-IH-006 | Cost tracking | Deferred | §12 | No paid provider. |
| LND-IH-007 | Simulated provider per adapter | Partial | §4, §12 | AIM-3, AIM-7/AIM-8 Built (main); e-signature AIM-6, Built (main). Outage and timeout switchable at runtime for all five services from the admin console: AIM-9, Built (main, PR #15; ADR-006). The controls can be switched off by configuration and cannot run in production, AIM-30, Built (main, PR #16). No malformed replies or delays. |
| LND-IH-008 | Provider mode and labels | Partial | §4, §12 | Labels: AIM-3, AIM-7/AIM-8, AIM-6; the admin page labels each service Simulated and its mode changes are recorded, AIM-9, Built (main, PR #15). Simulator controls switched by configuration and off in production (`SIM_CONTROLS_ENABLED`), AIM-30, Built (main, PR #16; ADR-006 AIM-30 amendment). Simulated is the only provider mode; no sandbox or live, and no provider-mode setting (ADR-006 R1, G-45). |
| LND-IH-009 | Conformance suite | Partial | §12 | Port and adapter tests in AIM-3, AIM-6, AIM-7/AIM-8; not reusable. |

## 11. Non-functional requirements (NFR)

Detail in [§11](08-deployment-and-nfr.md#11-non-functional-targets).

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-NFR-001 | Availability | Deferred | §10 | Mechanics scope: no production infrastructure. |
| LND-NFR-002 | API latency | Deferred | §11 | Not measured. |
| LND-NFR-003 | Decision time | Partial | §7, §8d, §11 | Deadlines: AIM-3, Built (main). Not load-tested (G-10). |
| LND-NFR-004 | Volume and concurrency | Deferred | §10 | One instance. The case list read a page at a time: AIM-34, Built (branch, awaiting the PR); covering index deferred (G-57). |
| LND-NFR-005 | No lost applications; outage → referral | Partial | §6, §8c, §8d | AIM-3; AIM-7 core side, Built (main); offer and acceptance store nothing while a service is down, AIM-6, Built (main); outage and timeout triggered at runtime for the failure demo, AIM-9, Built (main, PR #15); an outage referral can be re-checked and then reviewed on evidence, not only declined, AIM-27, Built (main, PR #23; closes G-30). No HA. |
| LND-NFR-006 | RPO and RTO | Deferred | §10 | No backups. |
| LND-NFR-007 | Tenant id on every record | MVP | §5 | AIM-1, Built, and every later table. |
| LND-NFR-008 | Encryption and vault | Deferred | §10 | Loopback only; synthetic data. |
| LND-NFR-009 | RBAC, ABAC, MFA | Partial | §9 | RBAC AIM-1 Built; case views AIM-2; authority AIM-5, Built (main). No MFA. |
| LND-NFR-010 | Pen test, ASVS | Partial | §9, §11 | Security review per sensitive change; secrets scan in CI (AIM-1). |
| LND-NFR-011 | Reproducible decisions | MVP | §5, §7 | AIM-3, Built (main). A re-check record keeps the stored inputs and versions of the record it re-checks, and replay runs on the current decision, a re-check included, AIM-27, Built (main, PR #23). |
| LND-NFR-012 | Observability | Partial | §11 | Request ids: AIM-1, Built. No metrics or tracing. |
| LND-NFR-013 | Accessibility, 10-minute application | Partial | §11 | Responsive staff screens (every UI item). AA contrast on every token pair, checked by a test; announced form errors; visible focus; 44 px tap targets at 360 px: AIM-28/AIM-29, Built (main, PR #17). Not a formal audit; no borrower journey; the 10-minute application not measured. |
| LND-NFR-014 | Localisation | Deferred | — | PHP and en-PH only. |
| LND-NFR-015 | Containerised deployment | Partial | §3, §10 | Compose: AIM-1, Built. No cloud. |
| LND-NFR-016 | API-first, modular | Partial | §3, §4 | AIM-1, Built; versioned REST contract under `/api/v1` (ADR-005): AIM-25, Built (main). One deployable API. |

## 12. Compliance, security and governance (CMP)

| ID | Topic | Coverage | Design element | Delivery or reason |
|---|---|---|---|---|
| LND-CMP-001 | Granular, revocable consents | Partial | §5 ConsentRecord | Three consents: AIM-2, Built (main). No revocation. |
| LND-CMP-002 | Disclosure before signing | Deferred | §6 offer acceptance (Deferred) | Mechanics don't require it; AIM-11 (Should), produced from the stored offer (ADR-004 R6, G-2). |
| LND-CMP-003 | Bureau data submission | Deferred | — | Mechanics scope: no regulatory reports. |
| LND-CMP-004 | Data privacy controls | Deferred | — | Synthetic data only; masked ID AIM-13 (Should). |
| LND-CMP-005 | AML at onboarding and before disbursement | Partial | §6, §7, §9 | Onboarding: AIM-3, Built (main). Re-screen AIM-18 (Could), Planned (G-3). |
| LND-CMP-006 | Related-party controls | Deferred | — | No insider data; not needed for the slice. |
| LND-CMP-007 | Fair lending | Partial | §7 reason codes | Reason codes: AIM-3. Prohibited features and fairness Deferred. |
| LND-CMP-008 | Model risk governance | Deferred | — | Mechanics scope: no production model. |
| LND-CMP-009 | Fair collection | Deferred | — | Collections Won't. |
| LND-CMP-010 | Tamper-evident audit trail | Partial | §5, §9 | Append-only records: AIM-2/AIM-3, Built (main); recommendations, approver decisions, offers and acceptances AIM-4 to AIM-6, Built (main). Hash chain AIM-19 (Could); data access not logged (G-27). |
| LND-CMP-011 | Segregation of duties | MVP | §6, §9 | Roles AIM-1 Built; recommender ≠ approver AIM-5, Built (main); booking maker ≠ checker slice 4b, Planned. |
| LND-CMP-012 | Data residency | Deferred | §10 | Local run only. |
