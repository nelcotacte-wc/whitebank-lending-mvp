# Architecture: Gaps and open decisions

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 14. Gaps and open decisions

Kinds:
- **Delivery vs design**: a spec, ticket or open change differs from this design. Fix: change the spec or ticket, or record the deviation.
- **Materials conflict**: the mechanics, PRD, prototype, AGENTS.md or an ADR disagree. Fix: record which wins.
- **Undecided**: no document decides it. Fix: a decision or an ADR.
- **Delivery only**: a housekeeping issue inside delivery; the design is unaffected.

| # | Topic | Kind | What differs or is missing | Recommendation |
|---|---|---|---|---|
| G-1 | Core quote | Delivery vs design | P2 and PRD §9.3 make the core quote the source of offer figures (§4, §8). `CoreBankingPort` on branch 7-8 core has only create and find, and no item adds a quote. | ADR-004 (quotes come from the core); then add `quote` to the 4a spec or to AIM-6's, reusing the schedule function |
| G-2 | Disclosure statement | Delivery vs design | The design puts disclosure before acceptance (CMP-002, SS-002, BKG-001). The backlog keeps it Should and the mechanics don't require it. Depends on G-1. | Decision exists (2026-11-27); state it as a limitation in the design notes |
| G-3 | AML re-screen before disbursement | Delivery vs design | The design puts it in the booking check (CMP-005). Delivery screens at onboarding only; AIM-18 is Could; AIM-3 lists CMP-005 as covered. | Change AIM-3's PRD line to "onboarding only"; AIM-18 keeps the re-screen |
| G-4 | Net or gross disbursement | Undecided | A-2 is open. The core pays any amount up to principal. The figure affects the disclosure and the agreement check. | Decide before slice 4b; record in ADR-003 |
| G-5 | Disbursement trigger and checker | Delivery vs design | The design has the supervisor's one check cover booking and payout, with the system paying out (§6). Delivery leaves the trigger open (A-18). | ADR-003; update AIM-8's story |
| G-6 | ADR-001 R4 edited in place | Materials conflict | Branch 7-8 core rewrites R4 of an accepted ADR (interest rounded half-up before the total). The rule is sound. | Product owner confirms; better as a dated amendment section in ADR-001 |
| G-7 | Shared files across two branches | Delivery only | Both branches add `service-unavailable.error.ts` and the fault-switch files. Checked 2026-11-28: the error file differs by a comment and a wider service list; `simulated-fault.ts` is identical; `simulated-service-faults.ts` is a superset without the source comment its design promises. One fault-switch instance is needed after merge. | The second merge runs the 4a design's D1 checklist; add the missing comment |
| G-8 | Fault-mode spec contradiction | Delivery only | Slice 2's simulated-services spec allows three modes; core banking adds timeout after commit. | MODIFIED delta in the 4a change before it is archived |
| G-9 | Two consoles vs one shell | Materials conflict | PRD 5.1 puts configuration inside the staff shell. AGENTS.md and the Port Kit name a separate admin app. The admin console has no feature until the fault switch lands. | Record that AGENTS.md wins; say so in the design notes |
| G-10 | Synchronous checks | Materials conflict | The PRD implies orchestrated checks with progress, retries and breakers (journey, NFR-003, IH-003). The design decides inside the submit request with deadlines. | Record the trade-off in decisions.md (an ADR if the panel should see it); revisit with real providers |
| G-11 | BOOKING_FAILED meaning and retry actor | Delivery vs design | Design: one BOOKING_FAILED with a stored cause; only an unavailable cause is retried, by loan operations, with the same key (§6). Slice 2's planned table has the supervisor retrying; the 4a design sends rejections to BOOKING_FAILED and unavailability to "an exception"; AIM-9's story has loan operations. | ADR-003; align slice 2's planned table and AIM-9's story |
| G-12 | Offer terms when auto-approved | Undecided | Recommended terms can be lower than the request on an auto-approved case. Nothing says what the offer carries. | Decide in slice 3: refer when they differ (recommended), or offer the recommended terms |
| G-13 | Amount checked against authority | Delivery vs design | Design: the amount being approved (§6). A-16 doesn't say which amount. | Write into AIM-5's spec |
| G-14 | Booking concurrency and deadline | Undecided | The maker creates the key, so two concurrent checks send the same key and the core replays. Version check vs a row lock across the core call is not chosen; the core call needs an explicit deadline (the port's signal is optional). | ADR-003 |
| G-15 | ADR-002 still Proposed | Delivery only | Sign-in is merged and in force. | Mark ADR-002 Accepted |
| G-16 | Core in the same database and login | Materials conflict | P2 treats the core as a separate system. The MVP keeps `core_sim` in the same database and login, and its entities in `apps/api`, a layout AGENTS.md doesn't foresee. | Record as MVP-only; add a lint or review rule that lending modules never import core entities |
| G-17 | Override second approval | Materials conflict | PRD 7.4 and the prototype want a second approver above a threshold; A-17 drops it because the approver already checks every referred case. | Decided (A-17); list as a deferral |
| G-18 | Straight-through booking | Materials conflict | PRD F1 allows booking without staff where the bank allows; the design always maker-checks booking. | Decided; list as a deferral |
| G-19 | Dev environment | Materials conflict | The mechanics expect deployment to a provided dev environment; none was provided. | Decided (A-21); state it plainly in the README and notes |
| G-20 | Assumption numbering | Delivery only | A-numbers overlap across documents; branch 7-8 core uses 4a-1…4a-5. | AIM-21 assigns final numbers |
| G-21 | Records-agree check | Delivery vs design | The design compares the offer figures, the decision record, the core account and schedule, and the disbursement on the case (§5, §8). No item names it. | Add it to AIM-8's Proves line and the 4b spec |
| G-22 | Statuses missing from the closed set | Delivery vs design | The design has WITHDRAWN (WF-012) and INFO_REQUESTED (WF-007). The delivered status set has neither; offer rejection and expiry are deferred. | Add each by migration when AIM-14 or AIM-15 is taken; until then record them as deferred |
| G-23 | Authority applied is not stored | Delivery vs design | Authority rows can change. The design stores the limit and grades used with each approval (§5), so an approval can be explained later. No spec has it. | Add to AIM-5's spec |
| G-24 | Disbursement destination | Delivery vs design | BKG-003 pays to the borrower's account or a third party. The disbursement port pays "against the loan account" with no destination. | Record an assumption (paid to the borrower's account on file, simulated) or add a destination reference to the port |
| G-25 | Case visibility stricter than the PRD | Materials conflict | PRD 4.2 lets approvers view intake and loan operations view case review; delivery shows each role only the stages it acts on (A-28). The mechanics only say users can't view cases outside their role. | Record A-28 as the decision; mention it in the design notes |
| G-26 | Core product and servicing parameters | Materials conflict | P2 and PC-001 keep servicing parameters in the core product catalogue, referenced by lending. The MVP sends rate and fee rate on each call, and the add-on method is fixed in the simulated core. | Record as MVP-only |
| G-27 | Audit beyond case history | Delivery vs design | PLT-004 and CMP-010 cover all user, system, configuration and data-access actions. The MVP keeps per-case history only; sign-ins and reads are not recorded. | Record as a limitation; AIM-12 if time allows |

## 15. Recommended ADRs and backlog changes

| Proposal | Covers | Before |
|---|---|---|
| ADR-003 Booking and disbursement: key created by the maker; one check covers booking and payout; BOOKING_FAILED with a cause and who retries; core deadline; version vs row lock; net or gross | G-4, G-5, G-11, G-14 | Proposing slice 4b |
| ADR-004 Quotes come from the core: `CoreBankingPort.quote` reuses the schedule function; offer figures stored and compared at booking | G-1, G-2, G-21 | Proposing slice 3 |
| ADR-001: move the R4 change into a dated amendment section | G-6 | Merging branch 7-8 core |
| ADR-002: mark Accepted | G-15 | Now |
| decisions.md: synchronous decisioning with deadlines; two consoles over one shell; A-28 visibility; core in one database | G-9, G-10, G-16, G-25, G-26 | Design notes |
| 4a change: MODIFIED delta to `simulated-services`; source comment on the fault-switch copy | G-7, G-8 | Archiving the 4a change |
| AIM-3: PRD line says onboarding screening only | G-3 | Next backlog edit |
| AIM-5 spec: authority checked on the amount being approved; authority applied stored | G-13, G-23 | Proposing slice 3 |
| AIM-6 spec: offer figures from the core quote; what an auto-approved offer carries | G-1, G-12 | Proposing slice 3 |
| AIM-8: payout under the booking check; records-agree check; destination assumption | G-5, G-21, G-24 | Proposing slice 4b |
| AIM-9: retry actor and cause rule as ADR-003 decides | G-11 | Proposing AIM-9 |
