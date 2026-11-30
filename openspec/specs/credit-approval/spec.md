# credit-approval Specification

## Purpose
Lets an approver approve, decline or return a recommended case within their delegated amount and grade authority, never on their own recommendation, and keeps the authority applied with every approval.

## Requirements

### Requirement: An approver approves a recommended case
The system SHALL let an approver approve a RECOMMENDED case whose recommendation is approval or a counter-offer. The approval SHALL be stored with the approver, the terms approved, the case's grade and the authority applied; the case SHALL move to APPROVED and one history entry SHALL be appended, all in one transaction. The approver SHALL NOT change the terms.

#### Scenario: F2, Rina Aquino approves Joel Reyes's counter-offer
- **GIVEN** Joel Reyes's case is RECOMMENDED with Paolo Tan's counter-offer of "120000.00" over 36 months, grade C
- **WHEN** Rina Aquino approves it
- **THEN** the response is 200 and the case is APPROVED
- **AND** the approval reads "Approved ₱120,000.00 over 36 months, grade C" by Rina Aquino, with the authority applied "up to ₱1,000,000.00 for grades A, B, C"
- **AND** its newest history entry is "Recommended → Approved" by Rina Aquino, Approver

#### Scenario: Approving a recommendation to decline is refused
- **GIVEN** Nico Villareal's case is RECOMMENDED with a recommendation to decline
- **WHEN** Rina Aquino approves it
- **THEN** the response is 409 with code `NOT_APPROVABLE` and the detail "The loan officer recommended a decline. Return the case to change the recommendation, or decline it."

#### Scenario: Approval request that tries to change the terms
- **WHEN** an approval includes an extra field "amount"
- **THEN** the response is 422 with a field error for "amount" and nothing changes

### Requirement: Authority is checked on the amount being approved and the grade
The system SHALL approve only when the amount being approved (the counter-offer amount when there is one, otherwise the recommended amount) is at most the approver's authority limit and the case's grade is one of the approver's grades. Otherwise it SHALL refuse with 403 `AUTHORITY_EXCEEDED`, a detail naming the amount or grade and the approver's authority, and change nothing; the case stays RECOMMENDED for an approver whose authority covers it.

#### Scenario: Above the approver's limit
- **GIVEN** Rafael Gomez's case is RECOMMENDED for approval of the recommended terms "480000.00" over 36 months, grade B
- **WHEN** Ben Castro, with authority up to "250000.00" for grades A, B, C, approves it
- **THEN** the response is 403 with code `AUTHORITY_EXCEEDED` and the detail "₱480,000.00 is above your approval authority of ₱250,000.00. An approver with a higher authority must decide this case."
- **AND** the case is still RECOMMENDED with the same version and no new history entry

#### Scenario: Within a higher authority
- **GIVEN** the same case after Ben Castro's refused approval
- **WHEN** Rina Aquino approves it
- **THEN** the case is APPROVED with the authority applied "up to ₱1,000,000.00 for grades A, B, C"

#### Scenario: Checked on the counter-offer amount, not the request
- **GIVEN** Rafael Gomez requested "500000.00" over 36 months and Paolo Tan recommended a counter-offer of "240000.00" over 36 months
- **WHEN** Ben Castro approves it
- **THEN** the case is APPROVED, because "240000.00" is within his authority of "250000.00"

#### Scenario: Exactly on the limit
- **GIVEN** a RECOMMENDED counter-offer of "250000.00", grade B
- **WHEN** Ben Castro approves it
- **THEN** the case is APPROVED

#### Scenario: Grade outside the approver's grades
- **GIVEN** an approver whose authority is up to "1000000.00" for grades A and B only
- **AND** a RECOMMENDED case of grade C for "120000.00"
- **WHEN** that approver approves it
- **THEN** the response is 403 with code `AUTHORITY_EXCEEDED` and a detail saying grade C is outside their grades A, B

#### Scenario: Approver without an authority
- **GIVEN** an approver with no approval authority recorded
- **WHEN** they approve any RECOMMENDED case
- **THEN** the response is 403 with code `AUTHORITY_EXCEEDED` and the detail "You have no approval authority recorded."

### Requirement: Each approval keeps the authority it was checked against
Each approval SHALL store the approver's limit and grades as they were when it was checked, and SHALL show them later even if the authority changes. The database SHALL refuse an approval whose stored authority is not the approver's authority on record, differs from it at that moment, or does not cover the approval's amount and grade.

#### Scenario: Authority changes after an approval
- **GIVEN** Rina Aquino approved Joel Reyes's counter-offer with authority "1000000.00" for grades A, B, C
- **AND** her authority is later changed to "500000.00"
- **WHEN** Joel Reyes's case is read
- **THEN** the approval still shows the authority applied "up to ₱1,000,000.00 for grades A, B, C"

#### Scenario: Database refuses an approval outside its stored authority
- **WHEN** an approval of "300000.00" with a stored limit of "250000.00" is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses an approval whose authority is not the approver's
- **GIVEN** Ben Castro's authority is up to "250000.00" for grades A, B, C
- **WHEN** an approval by Ben Castro is inserted directly in the database with Rina Aquino's authority, or with a stored limit of "1000000.00" that his authority on record does not have
- **THEN** the database refuses it

#### Scenario: Database refuses an approval whose grade differs from the decision
- **GIVEN** Joel Reyes's case was decided at grade C
- **WHEN** an approval of his case recorded at grade A is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses an approval whose terms differ from the recommendation
- **GIVEN** a recommended counter-offer of "120000.00" over 36 months
- **WHEN** an approval of it for "130000.00" over 36 months is inserted directly in the database
- **THEN** the database refuses it

### Requirement: The recommender cannot decide their own recommendation
The system SHALL refuse an approve, decline or return by the user who made the case's current recommendation with 403 `SELF_APPROVAL_NOT_ALLOWED`, comparing user ids on the server in the same transaction as the move, and SHALL change nothing. The database SHALL refuse to store such a decision as well.

#### Scenario: Loan officer who became an approver decides his own recommendation
- **GIVEN** Paolo Tan recommended Joel Reyes's counter-offer
- **AND** his role is then changed to approver with an authority up to "1000000.00" for grades A, B, C, and he signs in again
- **WHEN** he approves Joel Reyes's case
- **THEN** the response is 403 with code `SELF_APPROVAL_NOT_ALLOWED` and the detail "You made this recommendation, so another approver must decide it."
- **AND** declining or returning it is refused the same way, and the case is still RECOMMENDED

#### Scenario: Database refuses a decision by the recommender
- **GIVEN** a recommendation made by Paolo Tan
- **WHEN** an approver decision on it with Paolo Tan as the approver is inserted directly in the database
- **THEN** the database refuses it

#### Scenario: Database refuses a decision on a superseded recommendation
- **GIVEN** Joel Reyes's case was returned and then recommended again, so it has an older and a newer recommendation
- **WHEN** an approver decision that names the older recommendation is inserted directly in the database
- **THEN** the database refuses it

### Requirement: An approver declines a recommended case with a reason
The system SHALL let an approver decline a RECOMMENDED case with a reason code from the review reason list and a note of 1 to 1000 characters, moving it to DECLINED with one history entry. A decline without them SHALL be refused with 422. Declining SHALL NOT be checked against the approver's authority. A declined case is closed.

#### Scenario: Approver declines
- **GIVEN** Nico Villareal's case is RECOMMENDED
- **WHEN** Rina Aquino declines it with reason code `RVW_AFFORDABILITY` and a note
- **THEN** the case is DECLINED and reads "Declined" with her reason and note

#### Scenario: Decline without a note
- **WHEN** Rina Aquino declines a RECOMMENDED case with a reason code and no note
- **THEN** the response is 422 with a field error for "note" and the case is unchanged

#### Scenario: A declined applicant can apply again
- **GIVEN** Nico Villareal's only personal loan application is DECLINED
- **WHEN** Paolo Tan submits a new one for him
- **THEN** it is accepted and decided

### Requirement: An approver returns a case to the loan officer
The system SHALL let an approver return a RECOMMENDED case with a note of 1 to 1000 characters, moving it back to REFERRED with one history entry. The earlier recommendation SHALL be kept, and the loan officer SHALL be able to recommend again.

#### Scenario: Return and recommend again
- **GIVEN** Joel Reyes's case is RECOMMENDED with a counter-offer of "120000.00" over 36 months
- **WHEN** Ben Castro returns it with the note "Check whether 24 months works."
- **THEN** the case is REFERRED and its newest history entry is "Recommended → Referred for review" by Ben Castro with his note
- **AND** Paolo Tan can then recommend a counter-offer of "120000.00" over 24 months, and the case shows both recommendations, newest first

#### Scenario: Return without a note
- **WHEN** an approver returns a RECOMMENDED case with no note
- **THEN** the response is 422 with a field error for "note"

### Requirement: Only an approver decides, from RECOMMENDED, on the current version
The system SHALL refuse an approver decision from any role but approver with 403 `ROLE_NOT_ALLOWED`, on a case not in RECOMMENDED with 409 `INVALID_STATUS_TRANSITION`, and from a version that is no longer current with 409 `CONCURRENT_UPDATE`. When two decisions start from the same version, exactly one SHALL be applied. A refused decision SHALL store nothing and write no history.

#### Scenario: Loan officer tries to approve
- **GIVEN** Joel Reyes's case is RECOMMENDED
- **WHEN** Paolo Tan, as a loan officer, sends an approval
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Approving an already approved case
- **GIVEN** Joel Reyes's case is APPROVED
- **WHEN** Ben Castro sends an approval with a new key
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION`

#### Scenario: Two approvers decide at the same time
- **GIVEN** Joel Reyes's case is RECOMMENDED at version 4
- **WHEN** Rina Aquino approves and Ben Castro declines, both starting from version 4, at the same time
- **THEN** exactly one decision is stored and applied
- **AND** the other is refused with 409 and code `CONCURRENT_UPDATE`, and exactly one history entry records a move out of RECOMMENDED

### Requirement: Approver decisions are idempotent
Every approver decision SHALL carry an `Idempotency-Key` header holding a UUID, or be refused with 422. A repeat with the same key, body and user SHALL return the original result with 200 and store nothing new. The same key with a different body or user SHALL be refused with 409 `IDEMPOTENCY_KEY_REUSED`.

#### Scenario: Approve sent twice
- **GIVEN** Rina Aquino approved Joel Reyes's case with key K
- **WHEN** the same approval with key K is sent again
- **THEN** the response is 200 with the same approval and the header `Idempotent-Replayed: true`
- **AND** the case has exactly one approval and one "Recommended → Approved" history entry

#### Scenario: Approver decision without an idempotency key
- **WHEN** an approval is sent without an `Idempotency-Key` header
- **THEN** the response is 422 with a field error for "Idempotency-Key" and the case is unchanged

#### Scenario: Same key, different decision
- **GIVEN** Rina Aquino approved a case with key K
- **WHEN** she sends a decline with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED`

### Requirement: Approver decisions cannot be changed or deleted
Approver decisions SHALL be append-only. The database SHALL refuse any update or delete of one, and the database login the API uses SHALL have no privilege to update, delete or truncate them.

#### Scenario: Editing an approval is refused
- **GIVEN** a stored approval
- **WHEN** an update of its authority limit is attempted directly in the database
- **THEN** the database refuses it and the approval is unchanged

#### Scenario: The API's database login cannot change approver decisions
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate approver decisions
- **THEN** each attempt is refused with a permission error

### Requirement: The case page gives the approver what they need to decide
For an approver on a RECOMMENDED case, the Overview's "Next step" panel SHALL show the recommendation (terms, recommender, whether it differs from the automated recommendation, reason and note), the approver's own authority and whether it covers this case, and a link to the decision summary on the Decision tab. Approve SHALL be unavailable, with the reason, when it does not. Approve and decline SHALL each ask for confirmation showing the terms, grade and monthly rate. The panel SHALL work at 360 px and 1280 px wide.

#### Scenario: Approver within authority
- **GIVEN** Joel Reyes's case is RECOMMENDED with a counter-offer of "120000.00" over 36 months, grade C
- **WHEN** Ben Castro opens it on the Overview
- **THEN** he sees "Your authority: up to ₱250,000.00 for grades A, B, C" and "This case is within your authority"
- **AND** the counter-offer shows "Differs from the automated recommendation (₱160,000.00 over 24 months)" with Paolo Tan's reason and note
- **AND** the panel links to the decision summary on the Decision tab

#### Scenario: Approver outside authority
- **GIVEN** Rafael Gomez's case is RECOMMENDED for "480000.00"
- **WHEN** Ben Castro opens it
- **THEN** "Approve" is unavailable with the message "₱480,000.00 is above your approval authority of ₱250,000.00."
- **AND** "Decline" and "Return to loan officer" are still available

#### Scenario: Approval confirmation
- **GIVEN** Rina Aquino is on Joel Reyes's RECOMMENDED case
- **WHEN** she presses "Approve"
- **THEN** a confirmation shows "Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?" and nothing is sent until she confirms

#### Scenario: Refusal shown on the page
- **GIVEN** the API refuses an approval with `CONCURRENT_UPDATE`
- **WHEN** the approver's confirmation is sent
- **THEN** the page shows "This case was changed by someone else. Reload the case to see its current state." with a "Reload" control

#### Scenario: Approver panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** an approver opens a RECOMMENDED case
- **THEN** the recommendation, the authority and the three actions are usable without horizontal scrolling

### Requirement: The case header shows the decision a person made
Once a person has decided a referred case, the case header SHALL show it under the status, apart from the automated outcome banner. A RECOMMENDED case shows the current recommendation: who made it, the terms or a decline, and whether it is a counter-offer. A case an approver approved or declined shows that decision with the approver's name, the terms or the reason, and whether the terms are a counter-offer. It stays shown through every later status.

#### Scenario: Recommended case
- **GIVEN** Paolo Tan recommended a counter-offer of "120000.00" over 36 months on Joel Reyes's case
- **WHEN** the case page is shown
- **THEN** the header shows "Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next."

#### Scenario: Recommended decline
- **GIVEN** Paolo Tan recommended a decline on a referred case
- **WHEN** the case page is shown while it is RECOMMENDED
- **THEN** the header shows "Recommended by Paolo Tan: a decline. An approver decides next."

#### Scenario: Approved counter-offer, carried to disbursement
- **GIVEN** Rina Aquino approved Joel Reyes's counter-offer of "120000.00" over 36 months, and the case was later disbursed
- **WHEN** the case page is shown
- **THEN** the header shows "Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer."
- **AND** the outcome banner still reads "Referred for review", labelled as the automated decision

#### Scenario: Approved on the recommended terms
- **GIVEN** an approver approved a recommendation made on the automated recommended terms
- **WHEN** the case page is shown
- **THEN** the header shows "Approved by <approver>: <amount> over <n> months." with no counter-offer wording

#### Scenario: Approver declined
- **GIVEN** Ben Castro declined a RECOMMENDED case with the reason "Affordability"
- **WHEN** the case page is shown
- **THEN** the header shows "Declined by Ben Castro: Affordability."

#### Scenario: Automated outcomes show no person's decision
- **GIVEN** Maria Santos's case was auto-approved and no person has decided it
- **WHEN** the case page is shown
- **THEN** the header shows no "Approved by" or "Recommended by" line

### Requirement: An approver outside their authority is told what happens next
When Approve is unavailable only because the approver's authority (amount, grade or none recorded) does not cover the case, the panel SHALL show the API's reason unchanged, then "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer." The sentence SHALL not appear when the case can't be approved by anyone (a recommended decline, or a not-approvable case). The console SHALL never work out authority again.

#### Scenario: Amount above authority
- **GIVEN** Rafael Gomez's case is RECOMMENDED for "480000.00"
- **WHEN** Ben Castro opens it
- **THEN** under the unavailable "Approve" the panel shows "₱480,000.00 is above your approval authority of ₱250,000.00." unchanged
- **AND** after it, "Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer."
- **AND** "Decline" and "Return to loan officer" are available

#### Scenario: Grade outside authority
- **GIVEN** a RECOMMENDED case whose grade is outside the approver's approval grades
- **WHEN** that approver opens it
- **THEN** under the unavailable "Approve" the panel shows the API's grade reason unchanged, then the same next-step sentence

#### Scenario: Recommended decline shows no next-step sentence
- **GIVEN** Nico Villareal's case is RECOMMENDED with a recommendation to decline
- **WHEN** an approver opens it
- **THEN** under the unavailable "Approve" the panel shows "The loan officer recommended a decline. Return the case to change the recommendation, or decline it."
- **AND** it does not say that another approver must decide

#### Scenario: Case that can't be approved shows no next-step sentence
- **GIVEN** a RECOMMENDED case referred with `REF_BUREAU_UNAVAILABLE`, so it has no grade
- **WHEN** an approver opens it
- **THEN** under the unavailable "Approve" the panel shows the API's not-approvable reason unchanged
- **AND** it does not say that another approver must decide

#### Scenario: Authority covers the case
- **GIVEN** Joel Reyes's RECOMMENDED counter-offer of "120000.00", grade C
- **WHEN** Ben Castro, whose authority covers it, opens it
- **THEN** no next-step sentence is shown, and "Approve" is available
