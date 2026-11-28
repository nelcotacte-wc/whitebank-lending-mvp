# ADR-004: Offer figures come from the core

Status: Accepted (2026-11-28, product owner, slice 3 proposal review)

## Context
PRD principle P2 draws a clear line between lending and the core. The core owns the loan account, the schedule and any figure that will be booked, and lending asks it for quotes. ADR-001 R7 already puts the schedule in the simulated core.

Slice 3 (AIM-6) is the first slice to show a borrower figures before booking: the offer they accept and sign. Three questions were open:
- **G-1:** where those figures come from.
- **G-12:** what an auto-approved offer carries when the recommended terms are lower than the request.
- **G-21:** what slice 4b compares the booked account against.

Slice 4a gives `CoreBankingPort` a `quote` method that runs the same schedule calculation as `createLoanAccount`, valued at the current date in Asia/Manila. It stores nothing, and returns:
- the terms, interest, total of payments and processing fee;
- the value date and maturity date;
- the full schedule;
- a reference "SIM-QT-" plus 16 hex characters, stable for the same terms on the same day.

The disclosure statement (CMP-002, AIM-11, G-2) will need the same figures when it is built.

## Decision
- **R1: The core computes every offer figure.** The offer's interest, total of payments, processing fee, instalments, value date and maturity date come from `CoreBankingPort.quote`. Lending sends:
  - the principal and tenor;
  - the monthly add-on rate for the case's grade, from the application's pinned product version;
  - the product's processing fee rate.

  Lending computes none of the figures. It reads the regular instalment (lines 1 to n−1) and the final instalment (line n) from the schedule lines the core returns.
- **R2: The offer keeps the quote as returned.** It stores:
  - the terms and rates;
  - interest, total of payments and processing fee;
  - the regular and final instalments, and the schedule lines;
  - the value and maturity dates;
  - the quote reference, the provider and the time the offer was prepared.

  An offer is immutable, and there is at most one per application.
- **R3: The offer is an explicit step.** The loan officer prepares it for an AUTO_APPROVED or APPROVED case. When the core is unavailable, no offer is stored and the officer tries again. Submit and approve never call the core.
- **R4: What the offer carries (G-12).**
  - An auto-approved offer carries the decision's recommended terms: the requested tenor, and the lower of the requested amount and the amount verified income supports.
  - An approved offer carries the approved terms.
  - The case page shows any difference from the request.

  This departs from the architecture's recommendation for G-12, which was to refer the case when the terms differ. The product owner decided it on 2026-11-28. The automated decision has already found the case approvable with no referral trigger, and the recommended amount never exceeds what verified income supports. Referring would add a manual review that has nothing to review.
- **R5: An offer quoted on an earlier day stays valid.** Under ADR-001 R4–R8 the interest, total of payments, processing fee and every instalment amount depend only on the principal, tenor and rates, never on the date. Only the due dates and maturity date move with the value date. So:
  - Slice 4b compares the booked account with the offer on principal, tenor, rates, interest, total of payments, processing fee and instalment amounts, and treats any difference as a mismatch.
  - The account's dates come from the booking day and are not compared.
  - Offers have no expiry in this release.

  If the pricing method ever depends on the date (for example a declining balance or a first-period adjustment), this rule must be revisited.
- **R6: Later documents use the stored offer.** The disclosure statement (AIM-11), when built, is produced from the stored offer and its schedule lines, not from a new quote.

## Consequences
- The numbers the borrower accepts are the numbers booked, and both sides can be compared field by field (G-21).
- Lending has no schedule code to drift from the core's. A change of pricing method touches the simulated core only, as ADR-001 already says.
- Preparing an offer is one more step for the loan officer, and a core outage blocks offers but never decisions.
- An offer accepted days before booking shows due dates that differ from the account's. The case page must show the account's dates once booked, and the disclosure (when built) must say the dates are fixed at booking.
- An auto-approved borrower may be offered less than they asked for without a staff review. The difference is shown on the case page and in the confirmation before acceptance.
