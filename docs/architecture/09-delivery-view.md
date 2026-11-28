# Architecture: Delivery view

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 13. Delivery view

The only place in this file that names tickets and branches. "Main" is `main` at 2f07ce2: slice 2 (AIM-2, AIM-3) merged by PR #3, this architecture by PR #5, slice 4a (AIM-7, AIM-8, core side) by PR #6, slice 3 (AIM-4, AIM-5, AIM-6, `openspec/changes/archive/2026-11-28-aim-4-5-6-recommend-approve-accept`) by PR #7, and AIM-25 (`openspec/changes/archive/2026-11-28-aim-25-api-versioning`) by PR #8. "Branch 7-8 booking" is `feat/AIM-7-8-lending-booking`, slice 4b: based on main at 2f07ce2, change `aim-7-8-booking-and-disbursement` open (about half its tasks done at 76bb4a6), not archived, not pushed. ADR-003 (booking and disbursement) exists only on that branch.

States: **Built (main)** is merged. **In progress (branch 7-8 booking)** has commits on its branch, change not archived. **Planned** has an item but no commits yet.

Main specs on `main`: slice 2 added `application-lifecycle`, `loan-applications`, `automated-decision` and `simulated-services`. Slice 4a added `repayment-schedule`, `simulated-core-banking` and `simulated-disbursement`, and scoped the three fault modes in `simulated-services` to the bureau and KYC/AML, with core banking's fourth mode in a requirement of its own. Slice 3 added `referral-recommendation`, `credit-approval`, `loan-offer` and `simulated-e-signature`, and updated `application-lifecycle` (six new moves) and `role-access` (four new endpoints). AIM-25 added `api-versioning` and restated `role-access`, `api-errors` and `local-stack` at `/api/v1` paths. ADR-004 (offer figures come from the core) landed with slice 3, ADR-005 (API versioning, with its 2026-11-28 amendment) with AIM-25; both Accepted.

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
| Booking maker-checker, keys, BOOKING_FAILED, account reference, records-agree check against the stored offer, booking deadline (§6, §8) | AIM-7, AIM-8 (slice 4b) | In progress (branch 7-8 booking): booking tables and submit for check built, the check not yet. Until it is archived: deadline carried from 4a (G-14); compares money, not dates (ADR-004 R5, G-21) |
| Payout under the booking check (§6) | AIM-8 (slice 4b) | In progress (branch 7-8 booking): the destination on the port and the simulated payout built, the lending-side payout not yet. Until it is archived: trigger (G-5) and destination (G-24) still open |
| Admin fault switch, booking exception view, failure demo (§2, §8c, §8d) | AIM-9 | Planned |
| Browser journeys F1, F2, failure (§8) | AIM-10 | Planned (branch `test/AIM-10-browser-harness` exists with no commits) |
| Versioned API: business endpoints under `/api/v1` with Nest URI versioning, default version 1; health and docs unversioned; an unversioned or unknown-version path is a 404 problem detail with no fallback; route audit at every version; `instance` carries the versioned path; one shared base path (`API_V1_BASE_PATH`) for both consoles and the API tests (§3, §9, §11; ADR-005) | AIM-25 | Built (main, PR #8). Its security review opened G-39 and G-40; its manual test found G-41 |
| Case-sensitive, strict API routing (§9; ADR-005 amendment) | AIM-26 (Should) | Planned, not required; closes G-39 |
| Disclosure from the stored offer (§6; ADR-004 R6) | AIM-11 (Should) | Planned, not required |
| Audit log view beyond case history (§9) | AIM-12 (Should) | Planned, not required |
| Request information and statement analysis (§6) | AIM-14 (Should) | Planned, not required. The re-check that would reopen G-30's decline-only cases is not in its story yet |
| Withdraw (§6) | AIM-15 (Should) | Planned, not required |
| AML re-screen before disbursement (§6, §9) | AIM-18 (Could) | Planned, not required |
