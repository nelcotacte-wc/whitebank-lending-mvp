# application-lifecycle Specification

## Purpose
Defines the statuses a loan application moves through, which moves are allowed and by whom, how concurrent moves are resolved, and the append-only case history every move leaves behind.

## Requirements

### Requirement: An application is always in one status from a closed set
The system SHALL keep every application in exactly one of these statuses: DRAFT, SUBMITTED, AUTO_APPROVED, AUTO_DECLINED, REFERRED, RECOMMENDED, APPROVED, DECLINED, OFFER_ACCEPTED, BOOKING_PENDING_CHECK, BOOKED, BOOKING_FAILED, DISBURSED. The database SHALL refuse any other value.

#### Scenario: Unknown status is refused by the database
- **GIVEN** an application exists
- **WHEN** its status is set directly in the database to "ON_HOLD"
- **THEN** the database refuses the change and the status is unchanged

#### Scenario: Every status has a staff label
- **WHEN** an application in any of the thirteen statuses is shown in the staff console
- **THEN** its status reads as a plain label, for example AUTO_APPROVED as "Auto-approved", REFERRED as "Referred for review" and AUTO_DECLINED as "Auto-declined"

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

### Requirement: Concurrent moves on one application have one winner
Each move SHALL state the application version it starts from. When two moves start from the same version, the system SHALL apply exactly one; the other SHALL be refused with 409 and code `CONCURRENT_UPDATE`, with a detail telling the user to reload the case, and SHALL change nothing.

#### Scenario: Two moves from the same version
- **GIVEN** an application in SUBMITTED at version 2
- **WHEN** two moves out of SUBMITTED, both starting from version 2, run at the same time
- **THEN** exactly one is applied and the version becomes 3
- **AND** the other is refused with 409 and code `CONCURRENT_UPDATE`
- **AND** exactly one history entry records a move out of SUBMITTED

#### Scenario: Move from a stale version
- **GIVEN** an application at version 3
- **WHEN** a listed move starting from version 2 is attempted
- **THEN** it is refused with 409 and code `CONCURRENT_UPDATE` and nothing changes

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

### Requirement: Case history cannot be changed or deleted
Case history SHALL be append-only. The database SHALL refuse any update or delete of a history entry, and the database login the API uses SHALL have no privilege to update, delete or truncate history.

#### Scenario: Editing a history entry is refused
- **GIVEN** an application with history entries
- **WHEN** an update of one entry's reason is attempted directly in the database
- **THEN** the database refuses it and the entry is unchanged

#### Scenario: Deleting a history entry is refused
- **WHEN** deleting a history entry is attempted directly in the database
- **THEN** the database refuses it

#### Scenario: The API's database login cannot change history
- **GIVEN** the database login the API uses
- **WHEN** it tries to update, delete or truncate case history
- **THEN** each attempt is refused with a permission error and the entries are unchanged

### Requirement: Staff can read a case's history on the case page
The case page's History tab SHALL show the application's history newest first. Each entry SHALL show who, their role, when, from, to and the reason. The history SHALL be readable at phone width (360 px) without horizontal scrolling.

#### Scenario: History on the case page
- **GIVEN** Maria Santos's application has been auto-approved
- **WHEN** Paolo Tan opens its case page's History tab
- **THEN** the history shows "Submitted → Auto-approved" by "System (automated decision)" first, then "Draft → Submitted" and the creation entry by "Paolo Tan, Loan officer", each with its time and reason

#### Scenario: History at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** the History tab of a case page with history is opened
- **THEN** every history entry's actor, time, statuses and reason are visible without horizontal scrolling
