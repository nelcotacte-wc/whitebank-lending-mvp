# Architecture: Delivery view

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 13. Delivery view

The only place in this file that names tickets and branches. "Main" is `main` at 2f07ce2: slice 2 (AIM-2, AIM-3) merged by PR #3, this architecture by PR #5, slice 4a (AIM-7, AIM-8, core side) by PR #6, slice 3 (AIM-4, AIM-5, AIM-6, `openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept`) by PR #7, and AIM-25 (`openspec/changes/archive/2026-11-28-aim-25-api-versioning`) by PR #8. Since then `main` moved to 413a858: AIM-10 part 1 by PR #11 and slice 4b (AIM-7, AIM-8, lending side, `openspec/changes/archive/2026-11-28-aim-7-8-booking-and-disbursement`) by PR #12. Their rows are not yet reviewed against this design (G-42). `main` is now at 97107a3: AIM-9 (`openspec/changes/archive/2026-11-29-aim-9-simulated-service-modes`) merged by PR #15. "Branch AIM-30" is `feat/AIM-30-simulation-controls`: based on main at 97107a3, its change archived on the branch (2026-11-29, `openspec/changes/archive/2026-11-29-aim-30-simulation-controls`), not yet committed or merged.

States: **Built (main)** is merged. **Built (branch AIM-30, not merged)** is done, tested and archived on the branch, waiting for its PR. **Merged (main, PR #n); not yet reviewed** is on `main` but not yet checked against this design (G-42). **Planned** has an item but nothing merged yet.

Main specs on `main`: slice 2 added `application-lifecycle`, `loan-applications`, `automated-decision` and `simulated-services`. Slice 4a added `repayment-schedule`, `simulated-core-banking` and `simulated-disbursement`, and scoped the three fault modes in `simulated-services` to the bureau and KYC/AML, with core banking's fourth mode in a requirement of its own. Slice 3 added `referral-recommendation`, `credit-approval`, `loan-offer` and `simulated-e-signature`, and updated `application-lifecycle` (six new moves) and `role-access` (four new endpoints). AIM-25 added `api-versioning` and restated `role-access`, `api-errors` and `local-stack` at `/api/v1` paths. ADR-004 (offer figures come from the core) landed with slice 3, ADR-005 (API versioning, with its 2026-11-28 amendment) with AIM-25; both Accepted. AIM-9 (PR #15) added `simulated-service-modes`, and updated `simulated-services` (the start-up mode is now a default that the admin switch can change) and `role-access` (three admin endpoints, tenant administrator only). ADR-006 (simulated service modes at runtime, Accepted, amended 2026-11-29) landed with it. Branch AIM-30 adds two requirements to `simulated-service-modes` ("One setting switches the simulation controls off" and "The simulation controls setting is checked when the API starts") and a second 2026-11-29 amendment to ADR-006 (R1 enforced).

| Component or capability (section) | Item | State |
|---|---|---|
| Compose stack, `prepare-database`, loopback ports, limited DB login (§3, §10) | AIM-1 | Built (main) |
| Staff sign-in, sessions, roles per endpoint, route audit, console landing pages (§9) | AIM-1 | Built (main) |
| Seed: tenant, six staff, authorities, applicants, product v1, rule set v1; immutable versions (§5) | AIM-1 | Built (main) |
| Money helper, problem details, request ids (§5, §9) | AIM-1 | Built (main) |
| CI: lint, typecheck, test, build, secrets scan (§10) | AIM-1 | Built (main) |
| Capture, consents, idempotent submit, duplicate rule, case list and page, case views (§6, §9) | AIM-2 | Built (main) |
| Status set, transition table, version check, append-only history (§6) | AIM-2 | Built (main) |
| Decision engine, scorecard v1, decision record, replay (§7) | AIM-3 | Built (main) |
| `CreditBureauPort`, `KycAmlPort`, simulated adapters, fault switch from config (§4, §12) | AIM-3 | Built (main) |
| Recommendation on a referred case: approve, counter-offer within the product and the request, or decline; reason code and note on an override; approve or counter-offer only on a graded, verified and screened case; idempotent (§6) | AIM-4 | Built (main). The approvability guard is a departure (G-30) |
| Approver's approve, decline and return; authority checked on the amount being approved and the grade, authority applied stored; recommender ≠ approver in the service and a database trigger; idempotent, version-checked (§6, §9) | AIM-5 | Built (main); closes G-13, G-23 |
| Offer prepared by the loan officer from `CoreBankingPort.quote`, stored as returned, one per application; an auto-approved offer carries the recommended terms (§4, §6, §7; ADR-004) | AIM-6 | Built (main); closes G-1 and G-12 (ADR-004 R4). The explicit step is a departure (G-31) |
| Offer acceptance with a simulated e-signature, after a confirmation; `ESignaturePort` and its adapter, fault mode normal, outage or timeout set at start-up (§4, §6) | AIM-6 | Built (main). Timeout is a superset of §4 (G-33) |
| Case page panels: recommendation form, approver panel with their authority, offer figures with differences from the request, acceptance; each consequential action behind a confirmation (§6, §9) | AIM-4, AIM-5, AIM-6 | Built (main); 360 px browser check and web-e2e pending (G-29) |
| Schedule calculation: add-on interest, half-up instalments, fee, reconciliation, due dates (§4, §5; ADR-001 with its 2026-11-28 amendments) | AIM-7 | Built (main) |
| `CoreBankingPort` quote (read-only, same schedule calculation, derived SIM-QT- reference), create and find (§4, §8) | AIM-7 | Built (main); the offer (AIM-6) uses the quote (G-1 closed) |
| `DisbursementPort`, simulated disbursement up to the principal (§4) | AIM-8 | Built (main) |
| `core_sim` schema: accounts, schedule lines, disbursements, key ledger; unique keys, amount-within-principal trigger, tenant-tied foreign key, append-only triggers, SELECT and INSERT only for the app login (§5, §9) | AIM-7, AIM-8 | Built (main) |
| Core and disbursement fault modes on the one fault switch, incl. timeout after commit; deadline checks at the start and before the write; visible-ASCII references (§4, §8c, §12) | AIM-7, AIM-8 | Built (main) |
| Booking maker-checker, keys, BOOKING_FAILED, account reference, records-agree check against the stored offer, booking deadline (§6, §8) | AIM-7, AIM-8 (slice 4b) | Merged (main, PR #12); not yet reviewed here (G-42). Rules in ADR-003 |
| Payout under the booking check (§6) | AIM-8 (slice 4b) | Merged (main, PR #12); not yet reviewed here (G-42). Rules in ADR-003 R1, R2, R6, R8 |
| Booking exceptions list (§8c) | AIM-7, AIM-8 (slice 4b) | Merged (main, PR #12), not AIM-9 as first planned; not yet reviewed here (G-42) |
| Runtime fault switch for all five simulated services: admin endpoints under `/api/v1/admin/simulated-services`, tenant administrator only, enforced on the server, no second approver (ADR-006 R1); 10 changes per administrator per 60 s, then 429 `TOO_MANY_MODE_CHANGES`; live mode in memory per instance, env var as the start-up default (R2) (§2, §4, §9) | AIM-9 | Built (main, PR #15) |
| Append-only, tenant-scoped mode-change record: tenant, service, from, to, when, administrator and role or start-up; a start-up reset recorded for each tenant; trigger and INSERT-only grant; administrator tied to the entry's tenant by a composite foreign key (ADR-006 R3–R5) (§5, §9) | AIM-9 | Built (main, PR #15); covers part of G-27 |
| Admin page: each service's mode labelled Simulated, its start-up mode, a warning while any service is not normal, a switch behind a confirmation, recent changes (§2) | AIM-9 | Built (main, PR #15); manual browser test and the web-e2e journey pending (tasks 9.2, 9.4) |
| Failure demo through the admin switch: bureau outage → Referred (decline-only, G-30); core timeout after commit → BOOKING_FAILED → loan operations retries with the same key → BOOKED once (§8c, §8d) | AIM-9 | Built (main, PR #15) as an API e2e test and a README demo path; the manual run of the booking steps is pending (tasks 8.3, 9.2) |
| Simulation controls setting `SIM_CONTROLS_ENABLED` (`true` or `false`), read at start-up: blank means on outside production and off in production; `true` in production, or any other value, stops the API and names the setting without printing its value (§9, §10; ADR-006 AIM-30 amendment) | AIM-30 (Should) | Built (branch AIM-30, not merged) |
| Mode-switch controller registered only while the controls are on; while off, the three admin endpoints are not served and answer 404 `NOT_FOUND` for every role; the simulated services keep their start-up modes, labels and the start-up reset record (§4, §9) | AIM-30 (Should) | Built (branch AIM-30, not merged) |
| Admin console off note: "Simulation controls are off in this environment.", read from the API's 404, saying each service still runs in its start-up mode; no cards, warning or change list (§2) | AIM-30 (Should) | Built (branch AIM-30, not merged) |
| Admin simulation files grouped in one private folder, `apps/admin/app/(console)/_simulation/`, with their mode-change Server Action and tests; no behaviour change (§3) | AIM-30 (Should) | Built (branch AIM-30, not merged) |
| Removal guide in `docs/simulated-core.md`: folders to delete per layer, wiring to remove, and a new migration to drop the record table; adapters and `SIM_*_MODE` stay (§4) | AIM-30 (Should) | Built (branch AIM-30, not merged) |
| Browser journeys F1, F2, failure (§8) | AIM-10 | Part 1 (harness) merged (main, PR #11); not yet reviewed here (G-42) |
| Versioned API: business endpoints under `/api/v1` with Nest URI versioning, default version 1; health and docs unversioned; an unversioned or unknown-version path is a 404 problem detail with no fallback; route audit at every version; `instance` carries the versioned path; one shared base path (`API_V1_BASE_PATH`) for both consoles and the API tests (§3, §9, §11; ADR-005) | AIM-25 | Built (main, PR #8). Its security review opened G-39 and G-40; its manual test found G-41 |
| Case-sensitive, strict API routing (§9; ADR-005 amendment) | AIM-26 (Should) | Planned, not required; closes G-39 |
| Disclosure from the stored offer (§6; ADR-004 R6) | AIM-11 (Should) | Planned, not required |
| Audit log view beyond case history (§9) | AIM-12 (Should) | Planned, not required |
| Request information and statement analysis (§6) | AIM-14 (Should) | Planned, not required. The re-check that would reopen G-30's decline-only cases is not in its story yet |
| Withdraw (§6) | AIM-15 (Should) | Planned, not required |
| AML re-screen before disbursement (§6, §9) | AIM-18 (Could) | Planned, not required |
