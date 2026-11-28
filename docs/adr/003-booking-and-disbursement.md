# ADR-003: Booking and disbursement

Status: Accepted (2026-11-28, product owner). R1 and R8 were accepted where the PRD is silent,
and the maker may retry a failed booking (R4).

## Context
Slice 4a (`aim-7-8-simulated-core-and-disbursement`, on `main`) built the simulated core and
the simulated disbursement service:
- `CoreBankingPort.createLoanAccount` with a key ledger. The same key and request replays the
  first account. A new key for a booked external reference is refused with `ALREADY_BOOKED`.
  The fault mode `timeout_after_commit` stores the account and then never answers.
- `DisbursementPort.disburse` with its own ledger and one disbursement per account. It pays
  exactly the amount given, up to the principal, and decides nothing about net or gross.

Slice 3 (AIM-4, AIM-5, AIM-6) ends a case in OFFER_ACCEPTED with an immutable offer whose
figures are the core's quote (ADR-004, arriving with slice 3). Slice 4b is the lending side
of AIM-7 and AIM-8: the booking with maker-checker, the payout, and the moves from
OFFER_ACCEPTED to DISBURSED.

These questions were open in the architecture (§14):
- G-4: net or gross disbursement.
- G-5: what triggers the payout, and who checks it.
- G-11: what BOOKING_FAILED means and who retries.
- G-14: concurrency on the check, and the deadline on the core call.
- G-21: what the booking compares against the offer.
- G-24: where the money goes.

The documents also disagree on the retry actor. Architecture §6 and AIM-9's story say loan
operations retries. Slice 2's planned table (`packages/base/src/application-lifecycle/README.md`)
says the supervisor does.

**How each rule is grounded.** Every rule names its basis in this order of precedence:
1. The PRD (Draft v0.1): requirement IDs and principles. The PRD is confidential and not in
   this repository, so the IDs are cited as `docs/architecture/prd-traceability.md` and
   `docs/product/prd-analysis.md` paraphrase them.
2. The reference prototype (`docs/product/prototype-analysis.md`), where the PRD is silent.
3. The mechanics (`docs/product/mvp-definition.md`), for what this release must prove.

Where the PRD is silent, the rule says so and names what decides it.

The rules AGENTS.md already sets are not repeated here:
- maker-checker compared by user id on the server, in the same transaction;
- idempotency from a key plus database uniqueness;
- a history entry with every state change;
- a confirmation before a consequential action.

## Decision

### R1: Net disbursement (G-4)
The borrower receives the principal minus the processing fee. The amount sent to
`DisbursementPort.disburse` is the booked account's `principal` minus its `processingFee`,
both read from the account the core returned. The subtraction uses the money helper
(ADR-001 R2).
- F1: ₱150,000.00 − ₱3,000.00 = ₱147,000.00.
- F2: ₱120,000.00 − ₱2,400.00 = ₱117,600.00.

The booking confirmation, the case page and the disbursement record show the net amount and
name the fee deducted.

- **Basis:**
  - **PRD:** silent. prd-analysis §7: "PRD is silent on interest method, fees and rounding
    (core owns them)." BKG-003 asks for a disbursement but sets no amount. P2 gives every
    figure that will be booked to the core, and R1 uses only core figures.
  - **Prototype:** decides it: "net proceeds = amount − fee", with the EIR computed on net
    proceeds.
  - **Mechanics:** A-2 recommends net proceeds and leaves the choice to the product owner.
- **Trade-off:**
  - Lending performs one subtraction. It is a payout figure, not a schedule or a balance, so
    P2 and ADR-001 R7 still hold.
  - The stricter alternative is for the core to return `netProceeds`, which is one more port
    change.
  - Gross disbursement would need a separate fee-collection step that neither the PRD nor the
    simulator has.

### R2: One check books and pays out (G-5)
- Loan operations submits the booking (the maker).
- A loan operations supervisor checks it (the checker).
- In that same request, after the account is created and BOOKED is committed, the API
  disburses.

The move BOOKED → DISBURSED in that request is recorded with the supervisor as its actor
(see Amendments, 2026-11-28).

- **Basis:**
  - **PRD:** section 4 lists "booking and disbursement" as one maker-checker pair: loan
    operations, then a loan operations supervisor. WF-005 and CMP-011 require maker-checker
    and segregation of duties on both. WF-001's example stages run "booking, disbursed" with
    no step between them.
  - **Prototype:** decides it. The supervisor's "Approve and book" moves the case from
    Pending checker to Disbursed: "core creates the account, funds released".
  - **Mechanics:** require BOOKED and DISBURSED as separate records that agree (capability 5,
    A-18), so the payout is a separate call with its own key and record.
- **Trade-off:**
  - There is no second check on the payout. That is acceptable only because the check fixes
    the payout's amount (R1) and destination (R6).
  - A separate payout check would read WF-005's "booking, disbursement" as two pairs. It
    would add a step that checks nothing new.

### R3: Two server-made keys, stored when the booking is submitted
When loan operations submits, the API creates and stores:
- a booking key B for `createLoanAccount`;
- a disbursement key D for `disburse`.

Both are unique in the database. Every later call for that case uses the same B and D: the
check, and any retry. Each lending endpoint (submit, check, retry booking, retry
disbursement) also takes the client's `Idempotency-Key` header. A repeat with the same key,
action, body and user returns the original result with 200 and changes nothing, as submit
does (see Amendments, 2026-11-28). That header guards the HTTP request; B and D guard the
core and the payout.

- **Basis:**
  - **PRD:** BKG-004 requires an idempotent booking: a key per booking request, passed to
    the core, and one loan reference per application in the data model. BKG-003 requires the
    disbursement.
  - **Prototype:** creates the key on submit ("bk-<APP-id>-<hex>"; "the loan can never be
    booked twice").
  - **Mechanics:** capability 5 says a repeated disbursement cannot duplicate, which needs
    the key D.
- **Trade-off:** both keys exist before any call goes out, so every retry is stable. The cost
  is two key columns and their constraints.

### R4: One BOOKING_FAILED status with a stored cause (G-11)
When the core call fails, the check moves the case BOOKING_PENDING_CHECK → BOOKING_FAILED, with
the supervisor as its actor.
The cause is stored with the failed attempt and named in the history entry. It is one of:
- `unavailable` (outage or timeout): retrying is safe.
- `rejected`: the core answered no, and the code is stored. Retrying will not help.
- `mismatch`: R7 found a difference. The core holds an account, so the account number is
  stored too, and retrying will not help.

Retries:
- Only an `unavailable` cause can be retried. Loan operations does it, with the same key B and
  the same request. The move is BOOKING_FAILED → BOOKED.
- The supervisor's earlier check stands, because the request is unchanged and the core
  refuses any other request under B (`IDEMPOTENCY_KEY_REUSED`).
- `rejected` and `mismatch` end the case in BOOKING_FAILED in this release. The case page
  shows the cause and says to escalate, and there is no action.

BOOKING_FAILED cases are in the booking exceptions list, with booked cases whose payout failed
("Booked, not yet disbursed") or never started ("Booked, payout not started", R8). The 4b change aligns slice 2's planned
table and AIM-9's story with this rule: loan operations makes the retry, not the supervisor.

- **Basis:**
  - **PRD:** BKG-005 requires failure handling and an exception queue. IH-003 requires
    timeouts and retries. NFR-005 requires that nothing is lost. P2 makes the offer and the
    booked account the same figures, which is why `mismatch` exists. The PRD names no retry
    actor.
  - **Prototype:** decides the actor. "Retry booking (ops)", "same idempotency key", with
    failed bookings listed in "Booking exceptions".
- **Trade-off:**
  - The maker can complete a booking, but only by retrying the identical request that a
    different supervisor already checked. The core enforces that it is identical.
    - If CMP-011 is read strictly, the retrier must not be the maker. The cost of that
      reading is that a single loan operations user on duty cannot recover a failed booking.
      The product owner decided that the maker may retry (2026-11-28).
  - A supervisor retry (slice 2's table) would double the checker's work. It would also imply
    that the retry is a new decision, when it repeats the request already checked.
  - There is no way forward for `rejected` or `mismatch`. This is partial coverage of BKG-005
    and a stated limitation.
  - The prototype's message says "No account was created". Under a timeout that is not known,
    so the page says the outcome is unknown and that a retry is safe.

### R5: Version check, no lock held across a call, and a deadline on every call (G-14)
- No database transaction or row lock is held while the core or the disbursement service is
  called.
- The check reads the case and confirms three things: the status is BOOKING_PENDING_CHECK, the
  checker is not the maker, and the version is the one the page showed. Only then does it
  call the core, outside any transaction. A second transaction then re-checks checker ≠ maker
  and makes the conditional move on that version.
- The database also refuses a check whose checker equals the maker.
- Two concurrent checks send the same B. The core replays one account to both, one move wins,
  and the other gets 409 `CONCURRENT_UPDATE`.
- Every booking and disbursement call passes a deadline (`SIM_SERVICE_TIMEOUT_MS`, through
  the existing service caller). The port's `signal` stays optional. A test asserts that both
  callers always pass one.
- A timeout means the outcome is unknown: the core may have committed. It is recorded as the
  cause `unavailable` (timeout) and retried with the same key.

- **Basis:**
  - **PRD:** IH-003 requires timeouts on every integration. BKG-004 and BKG-005 make a retry
    with the same key the way to recover from an unknown outcome. CMP-011 requires
    segregation of duties, enforced here in the service and in the database. NFR-004 (volume
    and concurrency) is deferred, so the PRD sets no concurrency mechanism.
  - **Mechanics:** standard 5 requires concurrent actions on a case to be safe, with a clear
    conflict error. AGENTS.md allows a version column or a row lock.
- **Trade-off:**
  - A row lock held across the core call would hold a transaction open for up to the
    deadline, and block reads of the case. The version check is just as safe, because the
    core replays the key.
  - Making `signal` required on both ports is stronger, but it changes 4a's merged contract
    and every adapter test. Revisit it when a real adapter is added.

### R6: The payout goes to a synthetic borrower account, entered and checked with the booking (G-24)
- Nothing in the application captures a destination today, and `DisburseRequest` has no field
  for one.
- Loan operations enters the borrower's synthetic settlement account when submitting the
  booking, and the supervisor sees it in the check.
- `DisburseRequest` gains a required `destinationAccount`, and the disbursement record stores
  it.
- The simulated service validates only the format. It is labelled "Synthetic" and is never a
  real account.
- Payout to a third party, and split payouts, are deferred.

- **Basis:**
  - **PRD:** BKG-003 pays to the borrower's account or to a third party. BKG-001's pre-booking
    checklist comes before the booking is submitted. WF-005 puts the disbursement under
    maker-checker, so the payee is part of what the supervisor checks.
  - **Prototype:** the checklist item "Disbursement account verified" comes before "Submit
    booking for checker". The loan account then shows the paid-to account.
  - INT-002 (pre-fill from the core) suggests the real account would come from the bank's
    core. The simulated core holds no deposit accounts, so a synthetic entry stands in for it.
- **Trade-off:**
  - This is a MODIFIED delta to 4a's `simulated-disbursement` spec and an additive port field.
  - Capturing the destination on the application would change AIM-2's capture form, its spec
    and the seeded cases. It would also keep the payee out of the maker-checker step.
  - Third-party payout from BKG-003 stays Partial.

### R7: What booking compares (G-21, ADR-004 R5)
Before BOOKED is committed, the account the core returned is compared with the accepted
offer, by value through the money helper:
- principal, tenor, monthly add-on rate and processing fee rate;
- interest, total of payments and processing fee;
- the instalment count, and each line's instalment, principal part and interest part.

Value date, maturity date and due dates are not compared, because they are fixed on the
booking day. Any difference makes the cause `mismatch` (R4).

After disbursing, the payout's amount, account number and destination are compared with R1's
figure, the booked account and R6's entry. A difference there is recorded and shown, and the
case does not move to DISBURSED.

- **Basis:**
  - **PRD:** P2 gets quotes from the core "so the offer matches what gets booked". INT-004
    builds the offer from the core's calculation. BKG-002 requires the core account to be
    created and its reference kept.
  - **Mechanics:** capability 5 requires the status, decision record, loan account, schedule
    and disbursement record to agree.
- **Trade-off:** comparing every schedule line is stricter than ADR-004 R5's "instalment
  amounts". It costs little, because the offer stores the lines.

### R8: A failed payout leaves the case BOOKED
- When the disbursement call fails after BOOKED, the case stays BOOKED. The failed attempt is
  stored with its cause in an append-only record. The case page shows "Booked, not yet
  disbursed" with the cause, and the case appears in the booking exceptions list. A booked
  case with no payout attempt at all, because the request stopped after the booking was
  committed, shows "Booked, payout not started" and is listed and retried the same way.
- Loan operations retries with the same key D, after a confirmation. That move, BOOKED →
  DISBURSED, is made by loan operations.
- No DISBURSEMENT_FAILED status is added.

- **Basis:**
  - **PRD:** silent on a payout failure. WF-001's example stages have no failed-payout stage.
    BKG-005 (exception queue) and NFR-005 (nothing lost) require the failure to be visible
    and recoverable. PLT-004 requires an immutable audit record, which the append-only
    attempt record provides.
  - **Prototype:** books and pays out in one action and shows no payout failure.
  - The retry actor follows R4.
- **Trade-off:**
  - The failure is not a status change, so it writes no case history entry. It is visible
    through the attempt record and the exceptions list instead.
  - A DISBURSEMENT_FAILED status would put the failure into history. It would cost a
    fourteenth status, two transition rows and a migration of the status check, for a case
    whose account already exists, so BOOKED stays true.
  - A retry with D cannot pay twice: the service holds one payout per account and replays the
    same key.

## Consequences
- The case moves:
  - OFFER_ACCEPTED → BOOKING_PENDING_CHECK, by loan operations;
  - BOOKING_PENDING_CHECK → BOOKED or BOOKING_FAILED, by the supervisor whose check it is;
  - BOOKING_FAILED → BOOKED, by loan operations retrying;
  - BOOKED → DISBURSED, by the supervisor in the check, or by loan operations retrying.

  Each move appends a history entry.
- The records-agree check runs at two points, before BOOKED and before DISBURSED, from stored
  figures only. The case page can show it field by field.
- The maker can complete a booking only by retrying one that a different supervisor already
  checked, and only with the identical request.
- A case in BOOKING_FAILED with the cause `rejected` or `mismatch`, or with a payout mismatch
  (R7), has no way forward in this release. This is a known limitation, shown on the case
  page.
- 4a's `DisburseRequest` and the `simulated-disbursement` spec change (R6). This is an
  additive field, made through a MODIFIED delta in the 4b change.
- The disclosure statement (AIM-11), when built, shows net proceeds as R1 defines them.
- PRD coverage after 4b:
  - BKG-002 and BKG-004: MVP.
  - BKG-001, BKG-003 and BKG-005: Partial. Disclosure and the AML re-screen are deferred,
    third-party and split payout are deferred, and there is no resolution path for
    `rejected` or `mismatch`.
  - WF-005 and CMP-011 for booking and disbursement: MVP.

## Amendments

### 2026-11-28: the staff user who made the request is the actor (R2, R4)
The product owner decided during the slice 4b proposal review that every booking and payout
move records, as its history actor, the staff user whose request caused it. That user is
stored with their role, and the reason text never names a person.
- A check moves the case to BOOKED, or to BOOKING_FAILED when the core call fails, with the
  supervisor as actor. The payout that follows in the same request has the supervisor as
  actor too.
- A booking retry, and the payout that follows it, have the loan operations user who retried
  as actor. So does a payout retry.

This replaced the words "made by the system" in R2 and R4, "names the supervisor" in R2, and
"by the system" in Consequences. Those lines were reworded in place on 2026-11-28, before the
ADR was first committed, and this entry records the change. No move in this slice is a system
move. The reason: history needs a structured actor and
role that can be queried and audited (WF-011, PLT-004), not a name inside free text. It needs
no change to how the lifecycle works: a transition row already lists staff roles, and a staff
history entry already stores both the user and the role.

### 2026-11-28: the deadline helper (R5)
"Through the existing service caller" means the deadline helper `callWithDeadline` that slice 3
adds, with the same `SIM_SERVICE_TIMEOUT_MS` deadline. Slice 2's `ServiceCaller` is private to
the bureau and KYC/AML calls. The rule itself is unchanged: every booking, payout and
account-read call has a deadline, and a test asserts it.

### 2026-11-28: a replay returns the original result (R3)
The product owner decided in the second proposal review that a repeat of submit, check, booking
retry or payout retry, with the same key, action, body and user, returns the original result
with 200 and changes nothing, as loan-applications submit does.
- The result is rebuilt from the append-only records that request wrote. Once that request has
  finished, it is exactly what the first response said. A repeat that arrives while the first
  request is still running (for example, while a check is paying out) returns what that request
  has recorded so far. The product owner accepted this on 2026-11-28, rather than a 409 "in
  progress" answer, because a stopped request and a running one leave the same records. The
  console re-reads the case separately.
- The same key with another action, body or user gets 409 `IDEMPOTENCY_KEY_REUSED`.

This replaced "replays as slice 3 does" in R3, which returned the case as it is at the time of
the repeat. The line was reworded in place on 2026-11-28, before the ADR was first committed.

### 2026-11-28: a failed payout recorded only on an unmoved case (R8)
R8's failed attempt is stored only if the case is still at the version that request started
from. If another request has disbursed the case meanwhile, nothing is recorded as an attempt.
The request keeps "payout completed by another request" on its own result record, so attempt
counts and the exceptions list stay true and a replay returns the original response. The
product owner decided this in the third proposal review. R8's rule for a case that stays
BOOKED is unchanged.
