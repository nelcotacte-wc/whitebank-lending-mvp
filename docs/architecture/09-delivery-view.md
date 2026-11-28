# Architecture: Delivery view

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 13. Delivery view

The only place in this file that names tickets and branches. "Main" is `main` at 5a22ca7. "Branch 2-3" is `feat/AIM-2-3-application-and-decision` (committed, its change archived on the branch, not merged). "Branch 7-8 core" is `feat/AIM-7-8-independent-core` (uncommitted worktree; the migration, adapter e2e tests and final checks are still open in its tasks).

| Component or capability (section) | Item | State |
|---|---|---|
| Compose stack, `prepare-database`, loopback ports, limited DB login (§3, §10) | AIM-1 | Built (main) |
| Staff sign-in, sessions, roles per endpoint, route audit, console landing pages (§9) | AIM-1 | Built (main) |
| Seed: tenant, six staff, authorities, applicants, product v1, rule set v1; immutable versions (§5) | AIM-1 | Built (main) |
| Money helper, problem details, request ids (§5, §9) | AIM-1 | Built (main) |
| CI: lint, typecheck, test, build, secrets scan (§10) | AIM-1 | Built (main) |
| Capture, consents, idempotent submit, duplicate rule, case list and page, case views (§6, §9) | AIM-2 | In progress (branch 2-3) |
| Status set, transition table, version check, append-only history (§6) | AIM-2 | In progress (branch 2-3) |
| Decision engine, scorecard v1, decision record, replay (§7) | AIM-3 | In progress (branch 2-3) |
| `CreditBureauPort`, `KycAmlPort`, simulated adapters, fault switch from config (§4, §12) | AIM-3 | In progress (branch 2-3) |
| Recommendation with override reason (§6) | AIM-4 | Planned |
| Approval within authority, recommender ≠ approver, return, decline (§6) | AIM-5 | Planned |
| Offer acceptance and simulated e-signature; `ESignaturePort` (§4, §6) | AIM-6 | Planned |
| Core quote on `CoreBankingPort` (§4, §8) | none | Not in any item (G-1) |
| Schedule calculation, `CoreBankingPort` create and find, `core_sim`, key ledger, timeout after commit (§4, §5, §8c) | AIM-7 | In progress (branch 7-8 core) |
| `DisbursementPort`, simulated disbursement (§4) | AIM-8 | In progress (branch 7-8 core) |
| Booking maker-checker, keys, BOOKING_FAILED, account reference, records-agree check (§6, §8) | AIM-7, AIM-8 (slice 4b) | Planned |
| Payout under the booking check (§6) | AIM-8 (slice 4b) | Planned; trigger still open (G-5) |
| Admin fault switch, booking exception view, failure demo (§2, §8c, §8d) | AIM-9 | Planned |
| Browser journeys F1, F2, failure (§8) | AIM-10 | Planned |
| Disclosure from the core quote (§6) | AIM-11 (Should) | Planned, not required |
| Audit log view beyond case history (§9) | AIM-12 (Should) | Planned, not required |
| Request information and statement analysis (§6) | AIM-14 (Should) | Planned, not required |
| Withdraw (§6) | AIM-15 (Should) | Planned, not required |
| AML re-screen before disbursement (§6, §9) | AIM-18 (Could) | Planned, not required |
