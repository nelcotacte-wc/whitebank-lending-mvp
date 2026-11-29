# referral-recommendation Specification

## Purpose
Lets a loan officer review a referred case and recommend approving the recommended terms, a counter-offer or a decline, with a recorded reason whenever the recommendation differs from the automated recommendation.

## Requirements

### Requirement: A loan officer recommends on a referred case
The system SHALL let a loan officer make one recommendation on a REFERRED case: approve the recommended terms, a counter-offer with an amount and tenor, or a decline. A valid recommendation SHALL be stored with the recommender, move the case to RECOMMENDED and append one history entry, all in one transaction, and answer 200 with the case.

#### Scenario: F2, Joel Reyes's counter-offer
- **GIVEN** Joel Reyes's case is REFERRED with recommended terms "160000.00" over 24 months
- **WHEN** Paolo Tan recommends a counter-offer of "120000.00" over 36 months with reason code `RVW_AFFORDABILITY` and the note "Lower instalment fits his take-home pay."
- **THEN** the response is 200 and the case is RECOMMENDED
- **AND** the case shows the recommendation "Counter-offer ₱120,000.00 over 36 months" by Paolo Tan, with the reason "Affordability: a lower instalment fits the applicant's income." and the note
- **AND** its newest history entry is "Referred for review → Recommended" by Paolo Tan, Loan officer, with a reason naming the counter-offer and the reason code

#### Scenario: Approving the recommended terms needs no reason
- **GIVEN** Rafael Gomez's case is REFERRED with `REF_ABOVE_AUTO_LIMIT` and recommended terms "480000.00" over 36 months
- **WHEN** Paolo Tan recommends approval with no reason code and no note
- **THEN** the case is RECOMMENDED with the recommendation "Approve ₱480,000.00 over 36 months", marked as matching the automated recommendation

#### Scenario: Recommending a decline
- **GIVEN** Nico Villareal's case is REFERRED with `REF_DTI`
- **WHEN** Paolo Tan recommends a decline with reason code `RVW_AFFORDABILITY` and a note
- **THEN** the case is RECOMMENDED with the recommendation "Decline" and its reason and note

### Requirement: An override needs a reason code and a note
A recommendation that is not approval of the recommended terms (a counter-offer, or a decline) SHALL carry a reason code from the fixed list and a note of 1 to 1000 characters; otherwise it SHALL be refused with 422 `VALIDATION_FAILED` and change nothing. The fixed list is `RVW_AFFORDABILITY`, `RVW_CREDIT_HISTORY`, `RVW_INCOME_EVIDENCE`, `RVW_POLICY` and `RVW_OTHER`.

#### Scenario: Counter-offer without a reason
- **GIVEN** Joel Reyes's case is REFERRED
- **WHEN** Paolo Tan recommends a counter-offer of "120000.00" over 36 months with no reason code and no note
- **THEN** the response is 422 with field errors for "reasonCode" and "note" reading "Give a reason and a note when the recommendation differs from the automated recommendation."
- **AND** the case is still REFERRED with the same version and no new history entry

#### Scenario: Decline with a reason code but an empty note
- **WHEN** Paolo Tan recommends a decline with reason code `RVW_POLICY` and a note of only spaces
- **THEN** the response is 422 with a field error for "note"

#### Scenario: Unknown reason code
- **WHEN** a counter-offer is recommended with reason code "RVW_GUT_FEEL"
- **THEN** the response is 422 with a field error for "reasonCode"

#### Scenario: Reason codes read plainly
- **WHEN** the review reason codes are shown to staff
- **THEN** they read: `RVW_AFFORDABILITY` "Affordability: a lower instalment fits the applicant's income.", `RVW_CREDIT_HISTORY` "Credit history: the bureau file calls for a more cautious amount.", `RVW_INCOME_EVIDENCE` "Income evidence: the verified income does not support the terms.", `RVW_POLICY` "Lending policy: the case is outside the bank's policy.", `RVW_OTHER` "Other: see the note."

### Requirement: A counter-offer stays within the product and the request
A counter-offer SHALL have an amount within the limits of the case's product version and no more than the requested amount, a tenor within the product's tenor limits, and terms that differ from the recommended terms. Otherwise it SHALL be refused with 422 `VALIDATION_FAILED` and a field error, and change nothing. Amounts SHALL be decimal strings with at most two decimal places.

#### Scenario: Counter-offer above the requested amount
- **GIVEN** Joel Reyes requested "200000.00"
- **WHEN** Paolo Tan recommends a counter-offer of "210000.00" over 24 months
- **THEN** the response is 422 with a field error for "amount" reading "A counter-offer can't be more than the amount requested (₱200,000.00)."

#### Scenario: Counter-offer below the product minimum
- **WHEN** a counter-offer of "19999.99" is recommended
- **THEN** the response is 422 with a field error for "amount" reading "Amount must be between ₱20,000.00 and ₱500,000.00."

#### Scenario: Counter-offer tenor outside 6 to 36 months
- **WHEN** a counter-offer with a tenor of 48 months is recommended
- **THEN** the response is 422 with a field error for "tenorMonths" reading "Tenor must be 6 to 36 months."

#### Scenario: Counter-offer equal to the recommended terms
- **GIVEN** Joel Reyes's recommended terms are "160000.00" over 24 months
- **WHEN** Paolo Tan recommends a counter-offer of "160000.00" over 24 months
- **THEN** the response is 422 with a field error for "decision" reading "These are the recommended terms. Choose Approve instead."

#### Scenario: Amount sent as a number
- **WHEN** a counter-offer's amount is sent as the JSON number 120000
- **THEN** the response is 422 with a field error for "amount"

### Requirement: Only a priced and screened case can be recommended for approval
The system SHALL refuse a recommendation to approve, or a counter-offer, on a case whose current decision (decision-recheck capability) has no risk grade, an unverified identity, a sanctions screening that did not complete, or is a re-check that found a decline, with 409 `NOT_APPROVABLE` and a detail saying why and what to do next. A decline SHALL still be accepted. Approving SHALL also be refused with 422 when the current decision has no recommended terms.

#### Scenario: Case referred because the bureau was unavailable
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE` and has no score or grade
- **WHEN** Paolo Tan recommends approval, or a counter-offer
- **THEN** the response is 409 with code `NOT_APPROVABLE` and the detail "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline."
- **AND** a recommendation to decline with a reason code and note is accepted

#### Scenario: Case referred because KYC/AML was unavailable
- **GIVEN** Maria Santos's case was REFERRED with `REF_KYC_AML_UNAVAILABLE`, score 742 and grade A
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 409 with code `NOT_APPROVABLE` and the detail "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline."

#### Scenario: Case whose identity was not verified
- **GIVEN** a case REFERRED with `REF_IDENTITY_NOT_VERIFIED`
- **WHEN** Paolo Tan recommends a counter-offer
- **THEN** the response is 409 with code `NOT_APPROVABLE` and a detail saying the identity was not verified

#### Scenario: Re-checked case becomes approvable
- **GIVEN** Maria Santos's case was REFERRED with `REF_BUREAU_UNAVAILABLE` and has since been re-checked to score 742 and grade A
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 200 and the case is RECOMMENDED

#### Scenario: No recommended terms to approve
- **GIVEN** a REFERRED case whose decision recommended no amount because verified income supports less than the product minimum
- **WHEN** Paolo Tan recommends approval
- **THEN** the response is 422 with a field error for "decision" reading "There are no recommended terms to approve. Make a counter-offer or recommend a decline."

### Requirement: Only a loan officer recommends, from REFERRED, on the current version
The system SHALL refuse a recommendation from any role but loan officer with 403 `ROLE_NOT_ALLOWED`, on a case not in REFERRED with 409 `INVALID_STATUS_TRANSITION`, and from a version that is no longer current with 409 `CONCURRENT_UPDATE`. A refused recommendation SHALL store nothing and write no history. Input with an unknown field SHALL be refused with 422.

#### Scenario: Approver tries to recommend
- **GIVEN** Joel Reyes's case is REFERRED
- **WHEN** Rina Aquino sends a recommendation for it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and the case is unchanged

#### Scenario: Recommending on an auto-approved case
- **GIVEN** Maria Santos's case is AUTO_APPROVED
- **WHEN** Paolo Tan sends a recommendation for it
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION`

#### Scenario: Recommending from a stale page
- **GIVEN** Joel Reyes's case is REFERRED at version 3
- **WHEN** Paolo Tan sends a recommendation that starts from version 2
- **THEN** the response is 409 with code `CONCURRENT_UPDATE` telling him to reload the case, and nothing is stored

#### Scenario: Client tries to set the recommender
- **WHEN** a recommendation includes an extra field "recommenderId"
- **THEN** the response is 422 with a field error for "recommenderId" and nothing is stored

### Requirement: Recommending is idempotent
Every recommendation SHALL carry an `Idempotency-Key` header holding a UUID, or be refused with 422. A repeat with the same key, the same body and the same user SHALL return the original result with 200 and store nothing new. The same key with a different body or user SHALL be refused with 409 `IDEMPOTENCY_KEY_REUSED`.

#### Scenario: Same recommendation sent twice
- **GIVEN** Paolo Tan recommended Joel Reyes's counter-offer with key K
- **WHEN** the same request with key K is sent again
- **THEN** the response is 200 with the same recommendation and the header `Idempotent-Replayed: true`
- **AND** the case has exactly one recommendation and one "Referred for review → Recommended" history entry

#### Scenario: Same key, different terms
- **GIVEN** a recommendation was made with key K for "120000.00" over 36 months
- **WHEN** a request with key K for "130000.00" over 36 months is sent
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and nothing changes

#### Scenario: Missing idempotency key
- **WHEN** a recommendation is sent without an `Idempotency-Key` header
- **THEN** the response is 422 with a field error for "Idempotency-Key"

### Requirement: Recommendations cannot be changed or deleted
Recommendations SHALL be append-only. The database SHALL refuse any update or delete of one, and the database login the API uses SHALL have no privilege to update, delete or truncate them. A case returned by the approver keeps its earlier recommendations.

#### Scenario: Editing a recommendation is refused
- **GIVEN** a stored recommendation
- **WHEN** an update of its amount is attempted directly in the database
- **THEN** the database refuses it and the recommendation is unchanged

#### Scenario: The API's database login cannot change recommendations
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate recommendations
- **THEN** each attempt is refused with a permission error

### Requirement: The case page offers the recommendation form on a referred case
For a loan officer on a REFERRED case, the case page SHALL show the automated recommendation next to a form to approve, counter-offer or decline. The reason code and note SHALL be required in the form whenever the choice differs from the recommended terms. Sending SHALL ask for confirmation first. Field errors SHALL appear next to their fields with the entries kept. The form SHALL work at 360 px and 1280 px wide.

#### Scenario: Counter-offer in the form
- **GIVEN** Paolo Tan opens Joel Reyes's REFERRED case
- **WHEN** he chooses "Counter-offer", enters "120000" and 36 months, picks "Affordability" and a note, and confirms
- **THEN** the page shows the case as "Recommended" with his counter-offer, and the form is gone

#### Scenario: Reason fields appear for an override
- **GIVEN** Paolo Tan is on the recommendation form of Joel Reyes's case
- **WHEN** he chooses "Decline"
- **THEN** the reason code and note are shown as required, and a message says the recommendation differs from the automated recommendation

#### Scenario: Cancelling the confirmation sends nothing
- **GIVEN** Paolo Tan filled in a counter-offer
- **WHEN** he presses "Send recommendation" and then "Cancel" in the confirmation
- **THEN** nothing is sent and his entries are kept

#### Scenario: Other roles do not get the form
- **GIVEN** Rina Aquino opens a RECOMMENDED case
- **THEN** no recommendation form is shown

#### Scenario: Recommendation form at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Paolo Tan opens a REFERRED case
- **THEN** every field of the recommendation form and its button are usable without horizontal scrolling

### Requirement: A missing override reason or note is named on its own field
When the recommendation form is sent for a counter-offer or a decline without a reason code or a note, the form SHALL show "Choose a reason." on the reason field and "Enter a note." on the note field, each only when that field is missing. It SHALL not repeat the same sentence on both fields or in a banner. The explanation that the recommendation differs from the automated recommendation SHALL appear once. The API's own refusal is unchanged.

#### Scenario: Counter-offer with no reason and no note
- **GIVEN** Paolo Tan chose "Counter-offer" on Joel Reyes's REFERRED case and entered terms
- **WHEN** he presses "Send recommendation" with no reason code and no note
- **THEN** the reason field shows "Choose a reason." and the note field shows "Enter a note."
- **AND** "Give a reason and a note when the recommendation differs from the automated recommendation." appears at most once on the form
- **AND** nothing is sent, and his entries are kept

#### Scenario: Only the note is missing
- **GIVEN** Paolo Tan chose "Decline" and picked a reason code
- **WHEN** he presses "Send recommendation" with no note
- **THEN** only the note field shows "Enter a note."
