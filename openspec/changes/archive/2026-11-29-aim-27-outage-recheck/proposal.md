# Proposal: AIM-27 Re-check a case referred after a provider outage

## Why

Today, a case referred because the simulated credit bureau or KYC/AML service was unavailable can only be declined. Assumption S3-1 (slice 3) allows approve or counter-offer only on a case with a grade, a verified identity and a completed sanctions screening, and the only decision record such a case will ever have lacks one of those (G-30). So the mechanics' own failure example ends in a dead end: the outage refers the case, the service comes back, and nobody can act on the evidence.

AIM-27 (BACKLOG.md, Should, first after the UI/UX lane in the 2026-11-29 order) is the way back that the 2026-11-28 decisions name. AIM-9's runtime switch is now on `main` (PR #15), so the whole story can be shown from the consoles: outage, referral, service back, re-check, review.

## What Changes

- **A re-check action for the loan officer.** On a REFERRED case whose current decision recorded the credit bureau or KYC/AML as unavailable, the loan officer can re-check that one service. The request names the service. Only that service is called again. Everything else is taken unchanged from the decision being re-checked: the inputs, the decision date, the other service's result, and the product, rule set and scorecard versions.
- **A new decision record, never an update.** A successful re-check appends a decision record of kind "re-check". It holds the inputs, both service results (the fresh one and the carried one, each labelled simulated), the derived values, every rule's result, the score breakdown, score, grade, outcome, reasons, recommended terms and versions. It also names the record it re-checks, the service re-run, and who asked and when. The earlier record is never changed. Decision records stay append-only.
- **The case stays REFERRED.** A re-check moves no status. The newest decision record becomes the case's current decision. From then on, the case's grade, recommended terms, approvability (S3-1), the approver's grade check and the offer's grade all come from it. If it meets S3-1, the loan officer can recommend approval or a counter-offer as on any referred case. The normal maker-checker and authority path follows.
- **A re-check that finds a decline leaves the case decline-only (Q2, product owner, 2026-11-29).** If the recomputed outcome is a decline, the case stays REFERRED and can only be recommended for a decline. The detail names what the re-check found. A decline means a knockout such as a sanctions match or an existing default on the fresh result, or a score in the decline band. A person still closes it through the normal path; the system does not decline it automatically.
- **Still down: nothing changes.** If the service is still unavailable (outage, or timeout after the service deadline), the re-check answers 503 `DEPENDENCY_UNAVAILABLE`, naming the service and the cause and saying to try again. Nothing is stored, the version doesn't move, and the same idempotency key works on the next try.
- **Safe to repeat, one at a time.**
  - The re-check needs an `Idempotency-Key` (UUID). A repeat with the same key, body and user returns the original result with `Idempotent-Replayed: true`. The same key with a different body or user gets 409 `IDEMPOTENCY_KEY_REUSED`.
  - The request carries the case version it started from. A stale version gets 409 `CONCURRENT_UPDATE`.
  - The database allows each decision record to be re-checked at most once and keeps the records in one line per case, so two concurrent re-checks store exactly one record.
  - A successful re-check raises the case version, so a recommendation form opened before it is refused as stale.
- **Refusals.**
  - Any role other than loan officer: 403 `ROLE_NOT_ALLOWED`.
  - A case that is not REFERRED, or whose current decision did not record the named service as unavailable: 409 `RECHECK_NOT_AVAILABLE`, following loan-offer's `OFFER_NOT_AVAILABLE` style for an action that moves no status.
  - An unknown service or an unknown field: 422 `VALIDATION_FAILED`.
  - A refused re-check calls no service and stores nothing.
- **Clearer refusals on an outage referral.** The `NOT_APPROVABLE` detail for "no grade" and for "screening did not run" now tells the loan officer to re-check the service once it is back, or recommend a decline. Today it says to decline and let the applicant apply again.
- **The case page (UI, gated).** For a loan officer on such a case, one action appears: "Re-check credit bureau" or "Re-check KYC/AML". It asks for confirmation first, then shows the result next to the decision. The result shows the new score, grade and reasons, a "Simulated" label on the service result, and whether the case can now be recommended for approval. The decision section lists the earlier record as the automated decision. This group waits until the UI/UX lane's group 4a is on `main`, because both edit the case page.
- **No case history entry (Q1 option B, product owner, 2026-11-29).** A re-check moves no status, so it writes no history entry. Its decision record carries who (user and role), when, the service and the outcome, and the case page shows it in the decision section.

## Product owner decisions (2026-11-29)

Both questions were put to the product owner with the options below. Answers: **Q1 option B** (no history entry) and **Q2 decline-only**. The options stay here as the record of what was considered.

**Q1. Does a re-check append a case history entry when no status moves?** (decisions.md 2026-11-28 "Open: calls still to make"; G-34)

| | Option A: history entry | Option B: no history entry (recommended) |
|---|---|---|
| What | A `REFERRED → REFERRED` entry by the loan officer, with a reason such as "Re-checked the credit bureau (simulated): score 742, grade A. Can now be recommended for approval." | The re-check's decision record carries who (user and role), when, the service and the outcome. The case page shows it in the decision section. History stays status moves only. |
| Spec cost | application-lifecycle gains a `REFERRED → REFERRED` row ("loan officer (re-check)"). Its "transition table … exactly these" scenario changes. "A move that skips the lifecycle" style tests need a check that a self-move is allowed only for a re-check. | None beyond this change. It follows the reading the product owner accepted for preparing an offer (G-34, 2026-11-28). |
| Audit | Everything is in one timeline on the case page. | The audit trail is split across history and decision records, the same as offers today. G-27 (the wider audit view) still covers it. |
| Risk to the freeze | Higher. It touches the lifecycle's transition table, its guard, and the history tests every slice relies on. | Low. |

Chosen: B. It is consistent with the G-34 reading, it keeps the lifecycle untouched hours before the freeze, and the re-check record is already append-only with its own who and when.

**Q2. A re-check that finds a decline: decline-only, or approvable under S3-1 as written?** Read literally, S3-1 ("a grade, a verified identity, a completed sanctions screening") would let a bureau re-check that scores 577 (grade D, decline band) be recommended for approval. Had the bureau been up at submit, that case would have been auto-declined. Chosen: decline-only. a person can't approve what the automated decision would have declined. This tightens S3-1 for re-check records only; it relaxes nothing. A sanctions match found by a KYC/AML re-check is a knockout, so it has no grade and is not approvable either way.

## Architecture

**Implements** (docs/architecture/):

| Section | What this change builds |
|---|---|
| §5 Data | `decision_records` holds one automated decision and zero or more re-check records per application. The newest record is the case's current decision. |
| §6 Lifecycle | No new move (Q1 option B). The S3-1 guard on REFERRED → RECOMMENDED reads the current decision. |
| §7 Decision pipeline | A re-check re-runs the pure decision engine on the stored inputs with one fresh service result, using the stored versions. |
| §8d Credit bureau outage | The step "when the bureau returns, a person reviews the referred case" becomes a re-check, then the review. |
| §9 Security | Loan officer only. Idempotent. Database-enforced line of records. Append-only. Simulated labels. |

**Closes:** G-30 (outage and unverified referrals are decline-only). An outage referral can now be carried on when the service returns. A case referred for an unverified identity stays decline-only: the KYC/AML service answered, so there is nothing to re-check.

**Records:** G-34. The re-check follows the reading that history holds status moves (Q1 option B). decisions.md moves the AIM-27 question from "Open" to settled.

**Departures from the architecture:**
- **§5 "one, immutable" and §8d "A case is decided once."** A case still has exactly one automated decision, and every record stays immutable. A re-check adds a record; it never replaces one. The reason is standard 3: every automated decision keeps its inputs, versions and outcome, so the re-check gets a record of its own instead of an edit to the old one. The solutions-architect updates §5 and §8d at archive.
- **Re-check versions.** A re-check uses the versions of the decision it re-checks, not the newest versions in force. Only the missing evidence should change the outcome, not a rule change made in between.
- **Replay** reproduces the case's current decision (the newest record). Earlier records stay readable, and a re-check record names its predecessor. A replay of a chosen earlier record is not added (limitation, listed for AIM-21).

## Capabilities

### New Capabilities
- `decision-recheck`: re-checking the one simulated service that was unavailable when a case was referred. It covers who can re-check which cases, the new append-only decision record and its contents, the current decision (newest record) that approvability, terms and grade checks read, idempotency and concurrency, still-down behaviour, refusals, simulated labels, and the case page action.

### Modified Capabilities
- `automated-decision`: "Each decision is stored as an immutable decision record" changes from at most one record per application to at most one automated decision per application, with re-check records as `decision-recheck` defines. "A replay check reproduces the stored decision" replays the case's current decision. "The case page explains the decision" shows the current decision and labels the earlier one.
- `role-access`: "Roles are checked on the server for every endpoint" gains the row `POST /api/v1/applications/:id/recheck`, staff console, loan officer.
- `referral-recommendation`: "Only a priced and screened case can be recommended for approval" reads the case's current decision. It refuses approval when the current decision is a re-check that found a decline (Q2). Its `NOT_APPROVABLE` details for an outage say to re-check or recommend a decline.

## Impact

- **packages/base:**
  - `decisioning/`: the record entity gains its kind, its sequence, the record it re-checks, the service re-run, the requester and the idempotency fields. The repository gains "current decision for an application".
  - A new `decision-recheck/` module holds the service, the rules and the DTO.
  - `referral-review/`: the approvability rules, the recommendation and approver services and the viewer authority read the current decision.
  - `applications/`: the read service and mapper keep `decision` as the automated decision, and add `currentDecision`, the record list and a new case action flag. The case list shows the current decision's grade and first reason.
  - One migration:
    - replaces `UNIQUE (application_id)` with one automated decision per application plus `UNIQUE (application_id, sequence)` and `UNIQUE (supersedes_id)`;
    - adds an insert guard for re-check records;
    - replaces the two slice 3 guard functions, `approval_decisions_guard_insert` and `offers_guard_insert`, so they read the newest record.

  No applied migration is edited.
- **packages/core:** the problem code `RECHECK_NOT_AVAILABLE` (409); a new `NotApprovableReason` for a re-check that found a decline, plus the updated outage wording; the re-check request and the views.
- **apps/api:** `POST /api/v1/applications/:id/recheck` (loan officer), next to `:id/recommendation`, on the existing applications controller, with Swagger. It is added to role-access's endpoint table and to the role-matrix test.
- **apps/backoffice (gated):** the re-check action and confirmation on the case page, the server action, the API client and the decision-line display.
- **Tests:** API e2e (Jest), DB specs, unit tests, console scenario tests (Vitest). Existing API e2e assertions of the two outage `NOT_APPROVABLE` details change with the spec. No browser journey asserts them.
- **Docs:** README endpoint list; decisions.md (Q1 and Q2 answers, G-30 closed); docs/architecture §5, §6, §8d and G-30 (solutions-architect, at archive); AI evidence log.
- **No new dependency, no new external service, no Docker change.** Money is untouched: recommended terms come from the existing engine.
