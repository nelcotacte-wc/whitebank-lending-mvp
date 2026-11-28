# loan-offer Specification

## Purpose
Turns an approved or auto-approved case into an offer whose figures are quoted by the simulated core banking service, and records the borrower's acceptance of that offer with a simulated e-signature so the case can move to booking.

## Requirements

### Requirement: The loan officer prepares the offer from the core's quote
The system SHALL let a loan officer prepare the offer for an AUTO_APPROVED or APPROVED case by asking the simulated core banking service for a quote on the offer's terms, the grade's monthly add-on rate and the product's processing fee rate. It SHALL store what the core returns (interest, total of payments, processing fee, instalments, value and maturity dates, schedule) and SHALL compute none of it.

#### Scenario: F1, Maria Santos's offer
- **GIVEN** Maria Santos's case is AUTO_APPROVED for "150000.00" over 24 months, grade A
- **WHEN** Paolo Tan prepares the offer
- **THEN** the response is 201 with the offer: "150000.00" over 24 months at "1.2000" percent a month, interest "43200.00", total of payments "193200.00", processing fee "3000.00", and 24 instalments of "8050.00"

#### Scenario: F2, Joel Reyes's offer
- **GIVEN** Joel Reyes's case is APPROVED for the counter-offer "120000.00" over 36 months, grade C
- **WHEN** Paolo Tan prepares the offer
- **THEN** the offer is "120000.00" over 36 months at "1.6000" percent a month, interest "69120.00", total of payments "189120.00", processing fee "2400.00", 35 instalments of "5253.33" and a last instalment of "5253.45"

#### Scenario: The figures are the core's
- **WHEN** any offer is read from the API or shown on the case page
- **THEN** it is marked as quoted by "Simulated core banking", labelled "Simulated", with the quote's reference (starting "SIM-QT-") and the date it was quoted for

### Requirement: The offer carries the terms the case was approved on
An AUTO_APPROVED case's offer SHALL carry the decision's recommended terms. An APPROVED case's offer SHALL carry the approved terms. When the offer's amount or tenor differs from the request, the case page SHALL say so next to the offer. A case with no terms to offer SHALL be refused with 409 `OFFER_NOT_AVAILABLE`.

#### Scenario: Auto-approved for less than requested
- **GIVEN** Maria Santos's application for "300000.00" over 24 months with declared and verified income "72000.00" is AUTO_APPROVED with recommended terms "280000.00" over 24 months, grade A
- **WHEN** Paolo Tan prepares the offer
- **THEN** the offer is "280000.00" over 24 months, interest "80640.00", total of payments "360640.00", processing fee "5600.00", 23 instalments of "15026.67" and a last instalment of "15026.59"
- **AND** the case page shows "Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income."

#### Scenario: Approved counter-offer differs from the request
- **GIVEN** Joel Reyes requested "200000.00" over 24 months and his case was APPROVED for "120000.00" over 36 months
- **WHEN** his offer is shown on the case page
- **THEN** it says "Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer."

#### Scenario: Offer equal to the request
- **GIVEN** Maria Santos's F1 case is AUTO_APPROVED for exactly what she requested
- **WHEN** her offer is shown
- **THEN** no difference message is shown

#### Scenario: Auto-approved case with no recommended amount
- **GIVEN** an AUTO_APPROVED case whose decision recommended no amount
- **WHEN** Paolo Tan prepares the offer
- **THEN** the response is 409 with code `OFFER_NOT_AVAILABLE` and no offer is stored

### Requirement: A core banking outage prepares no offer
When the simulated core banking service is unavailable (outage or timeout), preparing the offer SHALL be refused with 503 `DEPENDENCY_UNAVAILABLE`, a detail naming the simulated service and the cause and saying to try again, and SHALL store nothing. Preparing again once the service answers SHALL succeed.

#### Scenario: Core banking in outage
- **GIVEN** the simulated core banking service is set to outage
- **WHEN** Paolo Tan prepares Maria Santos's offer
- **THEN** the response is 503 with code `DEPENDENCY_UNAVAILABLE` and the detail "Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly."
- **AND** the case has no offer, and its status, version and history are unchanged

#### Scenario: Core banking in timeout
- **GIVEN** the simulated core banking service is set to timeout and the service timeout is 2 seconds
- **WHEN** Paolo Tan prepares Maria Santos's offer
- **THEN** the response arrives after about 2 seconds with 503 `DEPENDENCY_UNAVAILABLE` naming the cause "timeout", and no offer is stored

#### Scenario: Trying again after the outage
- **GIVEN** an offer was refused because core banking was in outage
- **AND** core banking now answers normally
- **WHEN** Paolo Tan prepares the offer again
- **THEN** the offer is stored with the core's figures

### Requirement: A case has at most one offer, and it never changes
The system SHALL keep at most one offer per application. Preparing the offer again SHALL return the stored offer with 200 without asking the core again. The database SHALL refuse a second offer for an application, an offer on terms other than those the case was approved or auto-approved on, and any update or delete of an offer; the API's database login SHALL have no privilege to update, delete or truncate offers.

#### Scenario: Preparing twice
- **GIVEN** Maria Santos's offer was prepared
- **WHEN** Paolo Tan prepares it again
- **THEN** the response is 200 with the same offer and the case still has one offer

#### Scenario: Two prepares at the same time
- **WHEN** two requests to prepare Maria Santos's offer arrive at the same time
- **THEN** exactly one offer is stored and both responses show it

#### Scenario: Editing an offer is refused
- **WHEN** an update of an offer's total of payments is attempted directly in the database
- **THEN** the database refuses it and the offer is unchanged

#### Scenario: The API's database login cannot change offers
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate offers
- **THEN** each attempt is refused with a permission error

#### Scenario: Database refuses an offer on other terms
- **GIVEN** Joel Reyes's case was approved for "120000.00" over 36 months
- **WHEN** an offer for "200000.00" over 24 months is inserted for it directly in the database
- **THEN** the database refuses it

### Requirement: Only a loan officer prepares an offer, for an approved case
The system SHALL refuse to prepare an offer for any role but loan officer with 403 `ROLE_NOT_ALLOWED`, and for a case that is not AUTO_APPROVED or APPROVED with 409 `OFFER_NOT_AVAILABLE`, storing nothing.

#### Scenario: Approver tries to prepare the offer
- **GIVEN** Joel Reyes's case is APPROVED
- **WHEN** Rina Aquino prepares its offer
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Offer for a referred case
- **GIVEN** Joel Reyes's case is REFERRED
- **WHEN** Paolo Tan prepares its offer
- **THEN** the response is 409 with code `OFFER_NOT_AVAILABLE` and the detail "An offer can be prepared only for an approved or auto-approved case."

### Requirement: The loan officer records the borrower's acceptance with a simulated e-signature
The system SHALL let a loan officer record, on the borrower's behalf, that the borrower accepted the prepared offer and signed it with the simulated e-signature service. It SHALL obtain the signature first; then, in one transaction, store the acceptance with the offer, the recorder and the signature reference, move the case to OFFER_ACCEPTED and append one history entry naming the simulated signature.

#### Scenario: F1, Maria Santos accepts
- **GIVEN** Maria Santos's case is AUTO_APPROVED with a prepared offer
- **WHEN** Paolo Tan records her acceptance, confirming that she accepted the offer
- **THEN** the response is 200 and the case is OFFER_ACCEPTED
- **AND** the acceptance shows "Accepted by Maria Santos, recorded by Paolo Tan", the signature reference starting "SIM-ES-" labelled "Simulated e-signature", and the time
- **AND** its newest history entry is "Auto-approved → Offer accepted" by Paolo Tan, Loan officer, with a reason naming the simulated e-signature reference

#### Scenario: F2, Joel Reyes accepts the counter-offer
- **GIVEN** Joel Reyes's case is APPROVED with a prepared offer of "120000.00" over 36 months
- **WHEN** Paolo Tan records his acceptance
- **THEN** the case is OFFER_ACCEPTED and the acceptance refers to that offer

#### Scenario: Loan operations can see the accepted case
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Marco Bautista opens it
- **THEN** he sees the case with its offer and acceptance

### Requirement: Acceptance needs a prepared offer and the borrower's confirmation
The system SHALL refuse an acceptance on a case without a prepared offer with 409 `OFFER_NOT_AVAILABLE`, and one that does not state the borrower accepted (`borrowerAccepted` true) with 422 `VALIDATION_FAILED`. Neither SHALL call the e-signature service, store anything or write history.

#### Scenario: Acceptance before the offer is prepared
- **GIVEN** Maria Santos's case is AUTO_APPROVED with no offer
- **WHEN** Paolo Tan records her acceptance
- **THEN** the response is 409 with code `OFFER_NOT_AVAILABLE` and the detail "Prepare the offer before recording the borrower's acceptance."

#### Scenario: Borrower's acceptance not stated
- **WHEN** an acceptance is sent with `borrowerAccepted` false or missing
- **THEN** the response is 422 with a field error for "borrowerAccepted" reading "Confirm that the borrower accepted the offer."

### Requirement: An unavailable e-signature service records nothing
When the simulated e-signature service is unavailable (outage or timeout), the acceptance SHALL be refused with 503 `DEPENDENCY_UNAVAILABLE`, a detail naming the simulated service and the cause and saying nothing was recorded, and the case's status, version and history SHALL be unchanged.

#### Scenario: E-signature in outage
- **GIVEN** the simulated e-signature service is set to outage
- **WHEN** Paolo Tan records Maria Santos's acceptance
- **THEN** the response is 503 with code `DEPENDENCY_UNAVAILABLE` and the detail "E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly."
- **AND** the case is still AUTO_APPROVED with no acceptance and no new history entry

#### Scenario: E-signature in timeout
- **GIVEN** the simulated e-signature service is set to timeout and the service timeout is 2 seconds
- **WHEN** Paolo Tan records Maria Santos's acceptance
- **THEN** the response arrives after about 2 seconds with 503 `DEPENDENCY_UNAVAILABLE` naming the cause "timeout", and nothing is recorded

### Requirement: Only a loan officer records acceptance, from an approved case, on the current version
The system SHALL refuse an acceptance from any role but loan officer with 403 `ROLE_NOT_ALLOWED`, on a case not in AUTO_APPROVED or APPROVED with 409 `INVALID_STATUS_TRANSITION`, and from a version that is no longer current with 409 `CONCURRENT_UPDATE`. A refused acceptance SHALL store nothing and write no history.

#### Scenario: Loan operations tries to record acceptance
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Marco Bautista sends an acceptance for it
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Accepting twice with different keys
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Paolo Tan sends another acceptance with a new key
- **THEN** the response is 409 with code `INVALID_STATUS_TRANSITION` and there is still one acceptance

#### Scenario: Acceptance from a stale page
- **GIVEN** Maria Santos's case is AUTO_APPROVED at version 3 with a prepared offer
- **WHEN** Paolo Tan sends an acceptance that starts from version 2
- **THEN** the response is 409 with code `CONCURRENT_UPDATE` and nothing is stored

### Requirement: Recording acceptance is idempotent
Every acceptance SHALL carry an `Idempotency-Key` header holding a UUID, or be refused with 422. A repeat with the same key, body and user SHALL return the original result with 200 and store nothing new. The same key with a different body or user SHALL be refused with 409 `IDEMPOTENCY_KEY_REUSED`. The database SHALL hold at most one acceptance per application and per key.

#### Scenario: Acceptance sent twice
- **GIVEN** Paolo Tan recorded Maria Santos's acceptance with key K
- **WHEN** the same request with key K is sent again
- **THEN** the response is 200 with the same acceptance and signature reference, and the header `Idempotent-Replayed: true`
- **AND** the case has exactly one acceptance and one "Auto-approved → Offer accepted" history entry

#### Scenario: Missing idempotency key on acceptance
- **WHEN** an acceptance is sent without an `Idempotency-Key` header, or with a value that is not a UUID
- **THEN** the response is 422 with a field error for "Idempotency-Key" and nothing is recorded

#### Scenario: Same key used on another case
- **GIVEN** Paolo Tan recorded Maria Santos's acceptance with key K
- **WHEN** he sends an acceptance for Joel Reyes's APPROVED case with key K
- **THEN** the response is 409 with code `IDEMPOTENCY_KEY_REUSED` and Joel Reyes's case is unchanged

### Requirement: Acceptances cannot be changed or deleted
Offer acceptances SHALL be append-only. The database SHALL refuse any update or delete of one, and an acceptance that names another application's offer. The database login the API uses SHALL have no privilege to update, delete or truncate them.

#### Scenario: Acceptances cannot be changed
- **GIVEN** a stored acceptance
- **WHEN** an update of its signature reference, or a delete, is attempted directly in the database
- **THEN** the database refuses it and the acceptance is unchanged

#### Scenario: The API's database login cannot change acceptances
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate offer acceptances
- **THEN** each attempt is refused with a permission error

#### Scenario: Database refuses an acceptance of another case's offer
- **GIVEN** Maria Santos's case and Joel Reyes's case each have an offer
- **WHEN** an acceptance for Joel Reyes's application that names Maria Santos's offer is inserted directly in the database
- **THEN** the database refuses it

### Requirement: The case page shows the offer and records acceptance after a confirmation
For an AUTO_APPROVED or APPROVED case, the case page SHALL show the loan officer a "Prepare offer" action when there is no offer, and the offer's figures, labels and any difference from the request when there is. "Record acceptance and e-signature" SHALL ask for confirmation showing the offer's amount, tenor, instalments, total of payments and fee before anything is sent. Errors SHALL say what happened and what to do. The panel SHALL work at 360 px and 1280 px wide.

#### Scenario: Offer panel before and after preparing
- **GIVEN** Paolo Tan opens Maria Santos's AUTO_APPROVED case with no offer
- **WHEN** he presses "Prepare offer"
- **THEN** the panel shows the offer's figures with "Quoted by core banking" and a "Simulated" label, and a "Record acceptance and e-signature" action

#### Scenario: Acceptance confirmation
- **GIVEN** Joel Reyes's APPROVED case has its offer
- **WHEN** Paolo Tan presses "Record acceptance and e-signature"
- **THEN** a confirmation shows "₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00. Processing fee ₱2,400.00. Simulated e-signature.", the line "Differs from the request (₱200,000.00 over 24 months)." and a statement that the borrower accepted, and nothing is sent until he confirms

#### Scenario: Service unavailable shown on the page
- **GIVEN** the simulated e-signature service is set to outage
- **WHEN** Paolo Tan confirms an acceptance
- **THEN** the page shows "E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly." and the case still reads "Auto-approved"

#### Scenario: Quote date shown with the offer
- **GIVEN** Maria Santos's offer was quoted for 28 November 2026
- **WHEN** Paolo Tan opens her case on a later day
- **THEN** the offer shows "Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked." and the same amounts as when it was prepared

#### Scenario: Offer panel at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** Paolo Tan opens a case with a prepared offer
- **THEN** every offer figure and the acceptance action are readable and usable without horizontal scrolling
