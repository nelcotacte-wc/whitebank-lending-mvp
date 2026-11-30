# Architecture: Lifecycle and decisioning

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 6. Application lifecycle

**Answers:** LND-WF-001 (stages), WF-005 (maker-checker on approval, override, booking, disbursement), WF-009 (counter-offer), WF-011 (history), WF-012 (withdrawal, expiry, cancellation), LND-BKG-001, BKG-004, BKG-005, LND-CMP-002, CMP-005; PRD flows F1, F2; mechanics cap. 1, 4, 5, std. 4–6.

**Design:** one status machine for the personal loan. A status changes only through a transition table that names the actor and the guard; the move, its guard and its history entry share one transaction, and each move states the record version it starts from.

```mermaid
stateDiagram-v2
  [*] --> DRAFT : loan officer captures
  DRAFT --> SUBMITTED : loan officer submits, idempotency key
  SUBMITTED --> AUTO_APPROVED : system, decision record
  SUBMITTED --> AUTO_DECLINED : system, decision record
  SUBMITTED --> REFERRED : system, decision record
  REFERRED --> INFO_REQUESTED : loan officer asks borrower
  INFO_REQUESTED --> REFERRED : information received
  REFERRED --> RECOMMENDED : loan officer, reason if it differs
  RECOMMENDED --> APPROVED : approver, not the recommender, within authority
  RECOMMENDED --> DECLINED : approver, reason
  RECOMMENDED --> REFERRED : approver returns, reason
  AUTO_APPROVED --> OFFER_ACCEPTED : loan officer records acceptance and signature
  APPROVED --> OFFER_ACCEPTED : loan officer records acceptance and signature
  OFFER_ACCEPTED --> BOOKING_PENDING_CHECK : loan operations submits, key created
  BOOKING_PENDING_CHECK --> BOOKED : supervisor, not the maker, core account created
  BOOKING_PENDING_CHECK --> BOOKING_FAILED : system records cause
  BOOKING_FAILED --> BOOKED : loan operations retries with the same key
  BOOKED --> DISBURSED : system pays out under the same check
  DRAFT --> WITHDRAWN : loan officer, reason
  REFERRED --> WITHDRAWN : loan officer, reason
  OFFER_ACCEPTED --> WITHDRAWN : loan officer, reason
  AUTO_DECLINED --> [*]
  DECLINED --> [*]
  WITHDRAWN --> [*]
  DISBURSED --> [*]

  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class INFO_REQUESTED,WITHDRAWN deferred
```

Dotted states are designed but Deferred in the MVP (G-22). A re-check after a provider outage keeps the case REFERRED, so it is not drawn; it is in the table below. Withdrawal is drawn from three statuses for readability; the design allows it from every status before BOOKING_PENDING_CHECK.

| Move | Actor | Guard | PRD | MVP |
|---|---|---|---|---|
| capture, submit | loan officer | product limits; three consents; one open application per applicant and product; idempotency key | INT-005–007, CMP-001 | In scope; capture and submit in one request (A-29) |
| SUBMITTED → outcome | system | knockouts, score, bands, triggers (§7); decision record in the same transaction | DEC-*, AIS-004 | In scope. The PRD's "checks" stage happens inside this one request (G-10) |
| REFERRED ⇄ INFO_REQUESTED | loan officer; borrower answers | request recorded; answer recorded | WF-007, F2 | Deferred: the mechanics' review needs no borrower exchange |
| re-check on REFERRED (no status move) | loan officer | the current decision recorded the named service (credit bureau or KYC/AML) as unavailable, and that service now answers; version check; idempotency key. Appends a decision record of kind re-check (§5, §7), raises the version, writes no history (G-34). A service still down → 503 `DEPENDENCY_UNAVAILABLE`, nothing stored; not available → 409 `RECHECK_NOT_AVAILABLE` | IH-003, NFR-005, NFR-011 | In scope (cap. 6); manual, no automatic retry |
| REFERRED → RECOMMENDED | loan officer | approve, decline or counter-offer; reason code and note when the decision or terms differ from the automated recommendation. Approve or counter-offer only when the current decision (the newest record) has a grade, a verified identity and a completed sanctions screening, and is not a re-check that found a decline (S3-1); otherwise 409 `NOT_APPROVABLE`, decline only | AIS-011, PRD 7.4 | In scope (cap. 4). The guard narrows A-26 (G-30, closed by the re-check) |
| RECOMMENDED → APPROVED | approver | approver id ≠ recommender id, compared in the transaction; the amount being approved and the grade within the approver's authority, else refused with `AUTHORITY_EXCEEDED`; the authority applied is stored; the grade equals the current decision's, and a current decision that declined is refused, also in the database | WF-004, WF-005, CMP-011 | In scope (cap. 1, 4). Escalation to committee Deferred (A-16) |
| RECOMMENDED → DECLINED or back to REFERRED | approver | reason | PRD 7.4 | In scope |
| → OFFER_ACCEPTED | loan officer for the borrower | offer figures from a core quote; simulated e-signature; disclosure acknowledged (Deferred) | WF-009, DOC-005, CMP-002, SS-002 | In scope except disclosure (G-2); acceptance by staff is MVP-only (A-15) |
| → BOOKING_PENDING_CHECK | loan operations | pre-booking checklist: approved, accepted, signed; idempotency key created and stored | BKG-001, BKG-004 | In scope |
| → BOOKED | loan operations supervisor | checker id ≠ maker id in the transaction; AML re-screen (Deferred); core creates account and schedule with the stored key; figures equal the offer | WF-005, BKG-002, BKG-004, CMP-005 | In scope except the re-screen (G-3) |
| → BOOKING_FAILED | system | cause stored: unavailable (retry is safe) or rejected (retry will not help) | BKG-005 | In scope (cap. 6) |
| BOOKING_FAILED → BOOKED | loan operations | cause is unavailable; same key and same request; the earlier check stands because the request is unchanged | BKG-004, BKG-005 | In scope (G-11) |
| BOOKED → DISBURSED | system, under the supervisor's booking check | disbursement key; one per account; amount net or gross (G-4) | BKG-003, WF-005 | In scope (G-5) |
| → WITHDRAWN | loan officer | reason; only before booking | WF-012 | Deferred: not required by the mechanics |
| offer rejection, offer expiry | borrower, system | — | WF-009, WF-012 | Deferred: no borrower channel; expiry needs a clock |

Refusals: a move not in the table → 409 `INVALID_STATUS_TRANSITION`; a wrong actor → 403 `ROLE_NOT_ALLOWED`; a stale version → 409 `CONCURRENT_UPDATE`. A refusal writes no history.

One checker approval covers booking and disbursement: the supervisor checks one request that books the account and pays it out. That satisfies the PRD's rule that a supervisor checks bookings and disbursements (section 4, WF-005) without a second check on a payment whose amount the checked booking already fixes.

**MVP scope:** personal loan only, so collateral, committee and documentation stages are Deferred; the PRD's configurable stages per product (WF-001) become one fixed machine (P1 partly deferred).

---

## 7. Decision pipeline

**Answers:** PRD §7.1 pipeline, LND-DEC-002, DEC-005, DEC-006, DEC-007, LND-AIS-001, AIS-003, AIS-004, LND-NFR-005, NFR-011, LND-WF-006 (the case view); mechanics cap. 3, std. 3.

**Design:** gather data, then deterministic knockouts that nothing overrides, then a score, then bands and referral triggers. The engine is pure (no I/O), so the live decision and the replay run the same code. A missing input can refer a case, or decline it on the knockouts it can still evaluate; it never approves it.

```mermaid
flowchart LR
  IN["Application inputs<br/>amount, tenor, incomes, age"]
  SV["Service results<br/>bureau, KYC/AML, Simulated"]
  KO{"Knockouts<br/>age, sanctions, existing default"}
  SC["Scorecard version<br/>points, grade"]
  BD{"Bands and triggers<br/>score band, above auto limit,<br/>thin file, DTI, income mismatch,<br/>service unavailable, identity not verified"}
  AA["AUTO_APPROVED<br/>with recommended terms"]
  RF["REFERRED<br/>with reason codes"]
  AD["AUTO_DECLINED<br/>with reason codes"]
  DR[("Decision record<br/>inputs, results, versions, outcome")]

  IN --> KO
  SV --> KO
  KO -->|"any fails"| AD
  KO -->|"all pass or not evaluable"| SC
  SC -->|"below refer band"| AD
  SC --> BD
  SV -->|"bureau unavailable: no score"| BD
  BD -->|"no trigger"| AA
  BD -->|"any trigger"| RF
  AA --> DR
  RF --> DR
  AD --> DR
```

| Element | Design | MVP |
|---|---|---|
| Model | Cold-start scorecard plus rules (AIS-004) | Scorecard v1, our own points (A-25); no trained model (mechanics) |
| Outputs | Score, grade, reasons, recommended terms (AIS-001) | No probability of default |
| Reason codes | Staff wording, plus borrower-safe wording for declines (DEC-007) | Staff wording only; borrower wording Deferred (no borrower channel) |
| Recommended terms | Lower of the request and the income-supported amount (A-27) | In scope; an auto-approved offer carries the recommended terms and the case shows any difference from the request (ADR-004 R4; G-12, closed) |
| Reproducibility | Stored inputs, service results, rule set, scorecard and engine versions; replay | In scope (NFR-011). Replay runs on the current decision |
| Re-check after an outage | Re-run the one service that was unavailable, decide again with the same engine on the stored inputs, the other service's stored result and the versions of the record it re-checks; append a new record, the current decision from then on (§5, §6, §8d) | In scope, started by a loan officer; no automatic retry (IH-003 partial). The database cannot check that the result is what the engine computes; replay does (G-52) |
| Kill switch, shadow mode, model registry, test harness | PRD 7.5, AIS-007/008, DEC-004 | Deferred (mechanics: no production ML model, not the whole platform) |

**Case view (LND-WF-006):** staff see where a case stands and what to do next without scrolling. The case page has a header, a tab bar and one open tab. The header shows the reference, the status and, once a person has decided, that decision: who, the terms or the reason, and whether it was a counter-offer. Each tab is a plain link at its own address, rendered on the server from the one case load. No tab needs script, and nothing sits behind a control: a tab's content is one link away, at its own address.

| Tab | Address | Holds |
|---|---|---|
| Overview | `/cases/<id>` or `?tab=overview`; an unknown value opens it | The progress row; the outcome banner, labelled "Automated decision", with its reasons and referral trigger; the Next step panel; the information panels (request and income, consents, earlier on this case, offer, loan account with every schedule line in a keyboard-scrollable region, records agree); the status notice after an action |
| Decision | `?tab=decision` | The decision summary: reasons, rule results with failing and warning rules first and every rule shown, the score breakdown, recommended terms, versions used, service results labelled Simulated, earlier decision records |
| Decision record | `?tab=record` | The stored record (inputs, versions, outcome; stored once, never changed) and "Run replay check" at `?tab=record&replay=1`. The older `?replay=1` opens the same tab. The result is scrolled into view and focused |
| History | `?tab=history` | Every history entry, newest first: who, role, when, from, to, reason |

- **Progress row.** Decision, Review (only when the case went through review, read from its history), Offer, Booking, Payout. Each step reads done, current, stopped or not yet, in words and a mark, never colour alone. An auto-declined case shows Decision, stopped.
- **Next step.** A panel headed "Next step · <role>" holds the signed-in role's existing action panels, shown only for the actions the API lists for that role on this case: recommend, approve, decline or return, prepare the offer and record acceptance, submit or check the booking, retry, re-check. With nothing to do on an open case, it says what the case waits for and who acts. On a closed case (declined, auto-declined, disbursed) it shows "Closed". On desktop it sits beside the information panels; on a phone, straight after the outcome banner.
- **Notices.** A status notice after an action shows on the Overview only. Opening another tab drops it, so it never describes a tab or a later state it was not written for.
- **Cross-references.** A sentence that points to another tab names it ("see Service results on the Decision tab").

After a re-check, the Decision tab reads the current decision: the re-check's result line, who asked and when, the service result labelled Simulated, and the earlier records listed as "Automated decision" or "Re-check of <service>". The status stays "Referred for review", and the automated outcome keeps its label.

The page only reflects what the API returns. It never derives an outcome, a reason, a grade or an authority of its own. The progress row and the waiting and Closed cards restate the status and history the API returns; they decide nothing (one card's wording goes further, G-60). The approver's next step on a case outside their authority comes from the API's answer about that approver's authority. The rules stay in the API and the database (§9).

| Element | PRD target | MVP |
|---|---|---|
| Outcome, reasons and the decision a person made, together | One case view with the decision, its rationale and the history (WF-006) | In scope: the outcome on the Overview, the decision a person made in the header on every tab |
| Where the case stands and what to do next | Same view | In scope: the progress row and the Next step panel, from the status, the history and the API's actions for the role |
| Rule results, score, versions, decision record, replay | Same | In scope, each on its tab; every rule and every schedule line kept, none behind a control |
| Documents, relationship data, notes, credit memo | Same view | Deferred: no documents or relationship data in scope; credit memo not needed for the mechanics' review |
