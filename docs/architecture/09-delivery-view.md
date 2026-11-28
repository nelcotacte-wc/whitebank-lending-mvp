# Architecture: Delivery view

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 13. Delivery view

The only place in this file that names tickets and branches. "Main" is `main` at 707b5b1: slice 2 (AIM-2, AIM-3) merged by PR #3, this architecture by PR #5. "Branch 7-8 core" is `feat/AIM-7-8-independent-core`, slice 4a: based on main, its change archived on the branch (2026-11-28), not yet committed or merged; its PR targets main.

States: **Built (main)** is merged. **Built (branch 7-8 core, not merged)** is done, tested and archived on the branch, waiting for the commit and PR. **Planned** has an item but no branch yet.

Slice 2 added the main specs `application-lifecycle`, `loan-applications`, `automated-decision` and `simulated-services`. Branch 7-8 core adds `repayment-schedule`, `simulated-core-banking` and `simulated-disbursement`, and updates `simulated-services` (bureau and KYC/AML keep three fault modes; core banking has a fourth).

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
| Recommendation with override reason (§6) | AIM-4 | Planned |
| Approval within authority, recommender ≠ approver, return, decline (§6) | AIM-5 | Planned |
| Offer acceptance and simulated e-signature; `ESignaturePort` (§4, §6) | AIM-6 | Planned |
| Schedule calculation: add-on interest, half-up instalments, fee, reconciliation, due dates (§4, §5; ADR-001 with its 2026-11-28 amendments) | AIM-7 | Built (branch 7-8 core, not merged) |
| `CoreBankingPort` quote (read-only, same schedule calculation, derived SIM-QT- reference), create and find (§4, §8) | AIM-7 | Built (branch 7-8 core, not merged); closes G-1 |
| `DisbursementPort`, simulated disbursement up to the principal (§4) | AIM-8 | Built (branch 7-8 core, not merged) |
| `core_sim` schema: accounts, schedule lines, disbursements, key ledger; unique keys, amount-within-principal trigger, tenant-tied foreign key, append-only triggers, SELECT and INSERT only for the app login (§5, §9) | AIM-7, AIM-8 | Built (branch 7-8 core, not merged) |
| Core and disbursement fault modes on the one fault switch, incl. timeout after commit; deadline checks at the start and before the write; visible-ASCII references (§4, §8c, §12) | AIM-7, AIM-8 | Built (branch 7-8 core, not merged) |
| Booking maker-checker, keys, BOOKING_FAILED, account reference, records-agree check, booking deadline (§6, §8) | AIM-7, AIM-8 (slice 4b) | Planned; deadline carried from 4a (G-14) |
| Payout under the booking check (§6) | AIM-8 (slice 4b) | Planned; trigger (G-5) and destination (G-24) still open |
| Admin fault switch, booking exception view, failure demo (§2, §8c, §8d) | AIM-9 | Planned |
| Browser journeys F1, F2, failure (§8) | AIM-10 | Planned |
| Disclosure from the core quote (§6) | AIM-11 (Should) | Planned, not required |
| Audit log view beyond case history (§9) | AIM-12 (Should) | Planned, not required |
| Request information and statement analysis (§6) | AIM-14 (Should) | Planned, not required |
| Withdraw (§6) | AIM-15 (Should) | Planned, not required |
| AML re-screen before disbursement (§6, §9) | AIM-18 (Could) | Planned, not required |
