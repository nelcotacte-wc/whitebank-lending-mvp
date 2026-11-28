# Proposal: AIM-4 + AIM-5 + AIM-6 Recommend, approve within authority, and accept the offer

## Why

AIM-4, AIM-5 and AIM-6 (BACKLOG.md, Must, slice 3) take a decided case to the point where it can be booked. After slice 2, a referred case has no next step, and an auto-approved case has no offer. This slice delivers mechanics capability 4 (referral review, a reason for overrides, approval within a configured authority) and the maker-checker part of capability 1. It also closes F1 (Maria Santos) and F2 (Joel Reyes) up to OFFER_ACCEPTED, the status that slice 4b books from.

## What Changes

- **Recommendation on a referred case (AIM-4):**
  - The loan officer reviews a REFERRED case and recommends one of three things: approve the recommended terms, a counter-offer (another amount or tenor), or a decline.
  - Anything other than approving the recommended terms is an override. An override needs a reason code from a fixed list and a note (A-17). F2's counter-offer of ₱120,000.00 over 36 months is one.
  - A counter-offer stays within the product's limits and is never more than the amount requested.
  - A case can be recommended for approval only when it has a risk grade, a verified identity and a completed sanctions screening (assumption S3-1). Otherwise it can only be declined: a case referred because the bureau or KYC/AML service was unavailable can't be priced or cleared in this release.
  - Each recommendation is stored, append-only, with the recommender's id. The case moves REFERRED → RECOMMENDED.
- **Approver decision (AIM-5):**
  - The approver approves, declines (reason code and note) or returns (note) a RECOMMENDED case. The approver does not edit terms; to change them, they return the case to the loan officer (S3-3).
  - **Maker-checker:** the user who made the current recommendation can never decide it. The server compares user ids in the move's transaction, and a database trigger refuses the row as well. The refusal is 403 `SELF_APPROVAL_NOT_ALLOWED`.
  - **Authority:** approval is checked against the amount being approved, which is the counter-offer amount when there is one (G-13), and against the case's grade. Above the approver's limit, or for a grade outside their grades, the approval is refused with 403 `AUTHORITY_EXCEEDED` and the case waits for an approver whose authority covers it (A-16).
  - Each approval stores the authority applied, meaning the approver's limit and grades at that moment (G-23). The database checks the approval against the authority on record: it must be the approver's own row, equal to it at that moment, and it must cover the approval's amount and grade. The approved terms must equal the recommendation's.
  - Approve, decline and return are idempotent. Two concurrent decisions on one case have one winner; the other gets `CONCURRENT_UPDATE`.
- **Offer from the core quote (AIM-6):**
  - On an AUTO_APPROVED or APPROVED case, the loan officer prepares the offer. Lending sends the terms, grade rate and fee rate to the simulated core's quote, `CoreBankingPort.quote` (G-1). It stores the figures the core returns: interest, total of payments, fee and the instalments. Lending computes none of them (ADR-001 R7).
  - An auto-approved offer carries the recommended terms. An approved offer carries the approved terms. The case page shows any difference from the request (G-12).
  - One offer per application, immutable, labelled as quoted by the simulated core.
- **Acceptance and simulated e-signature (AIM-6):**
  - The loan officer records the borrower's acceptance and simulated e-signature on the borrower's behalf (A-15), after a confirmation that shows the offer figures. The case moves to OFFER_ACCEPTED.
  - The acceptance is stored with the signature reference, labelled simulated in the API, the case page and the history. It is idempotent.
- **Simulated e-signature service:** a new port, `ESignaturePort`, with a simulated adapter. It gives a deterministic signature reference per idempotency key and has its own fault mode (normal, outage, timeout), set at start-up like slice 2's services. When it is unavailable, the acceptance is refused with 503 `DEPENDENCY_UNAVAILABLE`, nothing is recorded, and the user is told to try again.
- **Status machine:** six new rows in the transition table, each with its guard: REFERRED → RECOMMENDED; RECOMMENDED → APPROVED, DECLINED or REFERRED (return); AUTO_APPROVED or APPROVED → OFFER_ACCEPTED.
- **Staff console:** the case page gains a recommendation form (loan officer, REFERRED), the approver's panel with their authority and whether it covers the case (approver, RECOMMENDED), an offer panel (prepare, figures, differences from the request) and the acceptance action. Every consequential action asks for confirmation first, and every form works at 360 px and 1280 px.
- **Docs:**
  - ADR-004 (offer figures come from the core's quote), Accepted by the product owner on 2026-11-28 with this proposal, and part of this change.
  - The README's new endpoints and the e-signature fault variable.
  - The lifecycle README's table, and this slice's assumptions carried to the design notes.

## Architecture

**Implements** (docs/architecture/):

| Section | What this slice builds |
|---|---|
| §4 Components and integrations | `ESignaturePort` and its simulated adapter. Lending's first use of `CoreBankingPort.quote` |
| §5 Data | `Recommendation`, `ApprovalDecision` (with the authority applied), `Offer` (figures from the core quote), and the acceptance record, all append-only |
| §6 Lifecycle | The rows REFERRED → RECOMMENDED, RECOMMENDED → APPROVED / DECLINED / REFERRED, and AUTO_APPROVED / APPROVED → OFFER_ACCEPTED, with their guards |
| §7 Decision pipeline | The "recommended terms" row: what an auto-approved offer carries |
| §8a, §8b | F1 and F2 from the decision up to OFFER_ACCEPTED |
| §9 Security | The override-reason guard, the authority limit, maker-checker (recommender ≠ approver), idempotent approve, and confirmations before approve and decline |

**Closes:**
- **G-12:** an auto-approved offer carries the recommended terms, and the difference is shown. This is a product owner decision (ADR-004 R4) and goes against the architecture's recommendation; see Departures.
- **G-13:** authority is checked on the amount being approved.
- **G-23:** the authority applied is stored with each approval.
- **G-1 (lending side):** offer figures come from `CoreBankingPort.quote` (ADR-004 R1). Slice 4a adds the quote method; this slice uses 4a's shape unchanged. ADR-004 R5 also settles 4a's open point on an offer quoted on an earlier day: the money figures don't depend on the date, so 4b compares money, not dates.

**Stale architecture text found:** G-1 says 4a's port has no quote, and §15 lists ADR-004 as still to be written. The solutions-architect updates both at archive.

**Records:**
- **G-17:** A-17 stands, so there is no second approver tier; listed as a deferral.
- **G-2:** disclosure before acceptance remains with AIM-11.

**Departures from the architecture:**
- **Offer timing (§8a, §8b).** The diagrams have the API ask for the quote right after AUTO_APPROVED or APPROVED. Here the loan officer prepares the offer as an explicit step (S3-4). The reasons:
  - Slice 2's submit and this slice's approve stay free of core calls, so a core outage never fails a decision.
  - A failed quote needs one retry path, not two.
  - The same step serves both auto-approved and approved cases.
- **Approver confirmation (§8b step "showing the quoted instalment").** No quote exists before approval, so the approver's confirmation shows the amount, tenor, grade and monthly rate instead of the instalment. Adding a quote preview for approvers would need a second core call per case.
- **G-12 (10-gaps).** The architecture recommends referring an auto-approved case whose recommended terms differ from the request. The product owner decided instead that the offer carries the recommended terms and shows the difference (ADR-004 R4, 2026-11-28). The automated decision found no referral trigger, and the recommended amount never exceeds what verified income supports, so a referral would add a review with nothing to review.
- **A guard §6 doesn't list (S3-1).** REFERRED → RECOMMENDED refuses approve or counter-offer unless the case has a grade, a verified identity and a completed sanctions screening. This also narrows A-26 ("a referral leaves the decision to a person") to "decline only" for referrals caused by an unavailable service or an unverified identity. The reasons: without a grade there is no rate to price with, and without screening, approving breaks P3. The way back is a re-check action with AIM-14.
- **E-signature fault modes (§4).** §4 lists normal and outage. This slice adds timeout as well, like every other simulated service, which fits AGENTS.md's "an outage or timeout". It is a superset, not a conflict.

## Capabilities

### New Capabilities
- `referral-recommendation`: the loan officer's recommendation on a referred case (approve, counter-offer, decline), the override rule with reason codes and a note, the limits on a counter-offer, which cases can be recommended for approval, and the recommendation form.
- `credit-approval`: the approver's approve, decline and return; maker-checker between recommender and approver; the authority check on amount and grade; the stored authority applied; idempotent and concurrent approver decisions; and the approver's panel.
- `loan-offer`: preparing the offer from the simulated core's quote, what an auto-approved and an approved offer carry, the offer panel and its differences from the request, and recording acceptance with a simulated e-signature.
- `simulated-e-signature`: the simulated e-signature service behind its own port, its deterministic result, its labels and its fault mode.

### Modified Capabilities
- `application-lifecycle`: the transition table for this release gains the six moves above. The "planned for a later release" scenario moves to a booking transition.
- `role-access`: the "every role against every endpoint" table gains the four new endpoints.

`simulated-services` is not modified. Slice 4a merged with its fault-mode requirements scoped to the credit bureau and KYC/AML, and with core banking's extra mode in a requirement of its own. E-signature's fault mode lives entirely in `simulated-e-signature`, so nothing in `simulated-services` contradicts it.

## Impact

**Modules:**

| Module | Change and why |
|---|---|
| `packages/contracts` | New `ESignaturePort` (request, result, token). `ServiceName` gains `e_signature`. Lending consumes `CoreBankingPort.quote` as slice 4a defines it (design D4) |
| `packages/core` | Problem codes `AUTHORITY_EXCEEDED` and `SELF_APPROVAL_NOT_ALLOWED` (403), `NOT_APPROVABLE` and `OFFER_NOT_AVAILABLE` (409). Review reason codes with staff wording. API types for recommendations, approver decisions, offers and acceptance |
| `packages/base` | New feature modules `referral-review` (recommendation and approver decision) and `offers` (offer and acceptance). Six transition rows with guards in `application-lifecycle`. One migration for four append-only tables, the maker-checker trigger, the authority check constraint and the grants |
| `apps/api` | Four endpoints on the applications controller. The simulated e-signature adapter in `src/adapters/e-signature/`, and its fault mode in the fault switch and config |
| `apps/backoffice` | Case page panels and Server Actions for recommend, approver decision, prepare offer and accept, with confirmation dialogs |
| `packages/ui` | Shared confirmation dialog (native `<dialog>`), offer figures display, recommendation form component |

**API:**
- `POST /api/applications/:id/recommendation` (loan officer; `Idempotency-Key`).
- `POST /api/applications/:id/approval-decision` (approver; `Idempotency-Key`).
- `POST /api/applications/:id/offer` (loan officer; one offer per application, so a repeat returns the same offer).
- `POST /api/applications/:id/offer-acceptance` (loan officer; `Idempotency-Key`).
- `GET /api/applications/:id` adds the recommendations, approver decisions, offer, acceptance, and, for an approver, their authority and whether it covers the case.

**Dependencies:**
- **No external package is added.** The confirmation dialog uses the native `<dialog>` element, so no Radix package is needed.
- **Slice 4a (`aim-7-8-simulated-core-and-disbursement`) defines `CoreBankingPort.quote`** (its design D9, task 12.2), and this slice uses that shape unchanged (design D4). 4a merges first. Groups 1–8 of this change don't depend on it. Groups 9 and 10 (offer and acceptance) start once 4a is on `main` and this branch is rebased onto it.
- **Shared files with 4a:** `ServiceName`, the fault-switch files and `app-config.ts`, as in G-7. Design D10 lists the merge steps.

**Database:**
- One new migration adds `recommendations`, `approval_decisions`, `offers` and `offer_acceptances`:
  - append-only triggers, and INSERT and SELECT grants only;
  - one offer and one acceptance per application, and unique idempotency keys;
  - a trigger on approver decisions. It refuses a decision that names a superseded recommendation or is made by the recommender. For an approval, it also refuses a grade other than the decision's, an authority that isn't the approver's own row as it stands, and terms other than the recommendation's;
  - a check that an approval's amount and grade sit inside its stored authority;
  - a trigger on offers that ties their terms, grade and rates to the case's approval or decision and its product;
  - a composite foreign key so an acceptance can only name its own case's offer.
- No applied migration is edited, and no status migration is needed, because all 13 statuses already exist.
- The migration is timestamped after 4a's `1796083200000-AddCoreSimSchema`. If the repo's guard hook blocks agents from `migrations/index.ts`, the human adds the registration line.

**Non-negotiables exercised:**
- Maker-checker on the server and in the database, in the same transaction.
- Authority limits.
- Idempotent approve (and recommend and accept).
- Version-checked concurrent moves.
- History in the same transaction.
- Exact money (ADR-001), with figures from the core.
- A simulated service behind a port with an outage/timeout switch, labelled.
- Confirmation before approve, decline and acceptance.
- Synthetic data only.

**Out of scope:**
- The escalation route above authority (A-16).
- A second approver tier (A-17, G-17).
- Request for information (AIM-14) and withdraw (AIM-15).
- The disclosure statement (AIM-11, G-2).
- Offer rejection and expiry.
- Booking and disbursement (slice 4).
- The admin-console fault control (AIM-9).
