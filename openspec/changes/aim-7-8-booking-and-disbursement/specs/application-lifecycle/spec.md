# Spec Delta

<!-- Base: slice 3 (aim-4-5-6-recommend-approve-accept) as archived. Re-check against openspec/specs after the slice 3 merge (task 1.1). -->

## MODIFIED Requirements

### Requirement: Only moves in the transition table are allowed
The system SHALL change an application's status only through a move listed in the transition table for the current release. Any other move SHALL be refused with 409 and code `INVALID_STATUS_TRANSITION`, SHALL leave the status and version unchanged and SHALL write no history entry.

#### Scenario: The transition table for this release
- **WHEN** the allowed moves are listed
- **THEN** they are exactly these:

| From | To | Made by |
|---|---|---|
| (new) | DRAFT | loan officer |
| DRAFT | SUBMITTED | loan officer |
| SUBMITTED | AUTO_APPROVED | system (automated decision) |
| SUBMITTED | AUTO_DECLINED | system (automated decision) |
| SUBMITTED | REFERRED | system (automated decision) |
| REFERRED | RECOMMENDED | loan officer |
| RECOMMENDED | APPROVED | approver |
| RECOMMENDED | DECLINED | approver |
| RECOMMENDED | REFERRED | approver (return) |
| AUTO_APPROVED | OFFER_ACCEPTED | loan officer |
| APPROVED | OFFER_ACCEPTED | loan officer |
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | loan operations |
| BOOKING_PENDING_CHECK | BOOKED | loan operations supervisor |
| BOOKING_PENDING_CHECK | BOOKING_FAILED | loan operations supervisor (a check whose booking failed: core unavailable, refused, or not matching the offer) |
| BOOKING_FAILED | BOOKED | loan operations (retry with the same key) |
| BOOKED | DISBURSED | loan operations supervisor (the payout in the check), or loan operations (the payout after a booking retry, or a payout retry) |

#### Scenario: A move that skips the lifecycle is refused
- **GIVEN** an application in AUTO_APPROVED
- **WHEN** a move to BOOKED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`
- **AND** the application is still AUTO_APPROVED with the same version and no new history entry

#### Scenario: A move planned for a later release is refused for now
- **GIVEN** an application in OFFER_ACCEPTED
- **WHEN** a withdrawal (a move to WITHDRAWN, planned with AIM-15 and not in this release's closed set of statuses) is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`
- **AND** the application is still OFFER_ACCEPTED with the same version and no new history entry

#### Scenario: A disbursed application cannot move
- **GIVEN** an application in DISBURSED
- **WHEN** a move to BOOKED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`
- **AND** the application is still DISBURSED with the same version and no new history entry

#### Scenario: A failed booking cannot be disbursed directly
- **GIVEN** an application in BOOKING_FAILED
- **WHEN** a move to DISBURSED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`
- **AND** the application is still BOOKING_FAILED with the same version and no new history entry

#### Scenario: A finished application cannot be decided again
- **GIVEN** an application in AUTO_DECLINED
- **WHEN** a move to REFERRED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`

#### Scenario: A declined application cannot be approved
- **GIVEN** an application in DECLINED
- **WHEN** a move to APPROVED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`

#### Scenario: A referred application cannot skip the approver
- **GIVEN** an application in REFERRED
- **WHEN** a move to APPROVED or to OFFER_ACCEPTED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`

### Requirement: A move is made only by the actor the table names
The system SHALL refuse a listed move attempted by an actor the transition table does not name for it, with 403 and code `ROLE_NOT_ALLOWED`, and SHALL change nothing. A move the table assigns to the system SHALL NOT be made by any staff user. One move MAY name more than one staff role: BOOKED → DISBURSED is made by the loan operations supervisor whose check pays out, or by loan operations retrying.

#### Scenario: Staff user cannot make an automated-decision move
- **GIVEN** an application in SUBMITTED
- **WHEN** Paolo Tan, a loan officer, attempts the move to AUTO_APPROVED
- **THEN** it is refused with 403 and code `ROLE_NOT_ALLOWED` and the application is still SUBMITTED

#### Scenario: Wrong staff role cannot create an application
- **WHEN** Rina Aquino, an approver, attempts the move from (new) to DRAFT
- **THEN** it is refused with 403 and code `ROLE_NOT_ALLOWED` and no application exists

#### Scenario: Loan operations cannot check a booking
- **GIVEN** Maria Santos's application is in BOOKING_PENDING_CHECK
- **WHEN** Marco Bautista, loan operations, attempts the move to BOOKED
- **THEN** it is refused with 403 and code `ROLE_NOT_ALLOWED`
- **AND** the application is still BOOKING_PENDING_CHECK with the same version and no new history entry

#### Scenario: Loan operations cannot fail a booking
- **GIVEN** an application in BOOKING_PENDING_CHECK
- **WHEN** Marco Bautista, loan operations, attempts the move to BOOKING_FAILED
- **THEN** it is refused with 403 and code `ROLE_NOT_ALLOWED`
- **AND** the application is still BOOKING_PENDING_CHECK with the same version and no new history entry

### Requirement: Every status change appends a case history entry in the same transaction
Every applied move SHALL append one case history entry in the same transaction as the status change. The entry SHALL record the application, the actor (a staff user, or "System (automated decision)"), the actor's role, the time, the from and to statuses, a reason and the before and after values the move changed. If either write fails, neither SHALL be kept.

#### Scenario: Created and decided application has three entries in order
- **GIVEN** Paolo Tan submits an application for Maria Santos that is auto-approved
- **WHEN** its history is read
- **THEN** it has exactly three entries, oldest first:

| From | To | Actor | Role |
|---|---|---|---|
| (none) | DRAFT | Paolo Tan | loan officer |
| DRAFT | SUBMITTED | Paolo Tan | loan officer |
| SUBMITTED | AUTO_APPROVED | System (automated decision) | system |

- **AND** each entry has a time and a reason, and the last entry's reason names the outcome and the decision record

#### Scenario: F1 booked and disbursed
- **GIVEN** Maria Santos's application is OFFER_ACCEPTED
- **AND** the simulated core banking and disbursement services are in normal mode
- **AND** Marco Bautista submits its booking with the synthetic destination account "100200300401"
- **AND** Ella Reyes checks the booking
- **WHEN** its history is read
- **THEN** the entries after the acceptance are exactly these, oldest first:

| From | To | Actor | Role |
|---|---|---|---|
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | Marco Bautista | loan operations |
| BOOKING_PENDING_CHECK | BOOKED | Ella Reyes | loan operations supervisor |
| BOOKED | DISBURSED | Ella Reyes | loan operations supervisor |

- **AND** the first entry's reason is "Booking submitted for check. Payout to synthetic account ending 0401."
- **AND** the second entry's reason is "Checked and booked. Loan account " followed by the loan account number starting "SIM-LA-" and " (Simulated core banking)."
- **AND** the third entry's reason is "Disbursed ₱147,000.00 net of the ₱3,000.00 processing fee. Reference " followed by the payout reference starting "SIM-DB-" and " (Simulated disbursement)."
- **AND** each entry records its actor as the staff user and role shown, and no reason names a person

#### Scenario: History write failure rolls back the move
- **GIVEN** the history entry for a move cannot be written
- **WHEN** the move is attempted
- **THEN** the application's status and version are unchanged

#### Scenario: Refused move leaves no history
- **WHEN** any move is refused with `INVALID_STATUS_TRANSITION`, `ROLE_NOT_ALLOWED` or `CONCURRENT_UPDATE`
- **THEN** the application's history has no new entry
