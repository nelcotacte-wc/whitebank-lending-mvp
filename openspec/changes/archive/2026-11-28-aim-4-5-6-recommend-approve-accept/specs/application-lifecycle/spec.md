# Spec Delta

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

#### Scenario: A move that skips the lifecycle is refused
- **GIVEN** an application in AUTO_APPROVED
- **WHEN** a move to BOOKED is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`
- **AND** the application is still AUTO_APPROVED with the same version and no new history entry

#### Scenario: A move planned for a later release is refused for now
- **GIVEN** an application in OFFER_ACCEPTED
- **WHEN** a move to BOOKING_PENDING_CHECK is attempted
- **THEN** it is refused with 409 and code `INVALID_STATUS_TRANSITION`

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
