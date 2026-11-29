# Spec Delta

## MODIFIED Requirements

### Requirement: Roles are checked on the server for every endpoint
The system SHALL let a user call an endpoint only when the user's role is one the endpoint allows and the session was issued for the console that endpoint serves. Otherwise it SHALL answer 403 with code `ROLE_NOT_ALLOWED`, return no data from the endpoint, and change nothing.

#### Scenario: Each staff role reaches the staff console's landing data
- **GIVEN** staff console sessions for a loan officer, an approver, loan operations and a loan operations supervisor
- **WHEN** each requests the staff console's landing data
- **THEN** each gets 200 with their own name and role

#### Scenario: Staff role is refused the admin console's data
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests the admin console's landing data
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED` and contains no admin data

#### Scenario: Tenant administrator is refused the staff console's data
- **GIVEN** Leo Santiago has an admin console session
- **WHEN** he requests the staff console's landing data
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: Every role against every endpoint
- **GIVEN** a session for each seeded user on the console their role uses
- **WHEN** each calls every non-public endpoint with a valid request
- **THEN** each call the endpoint allows for the user's role passes the role check: it answers 200 or 201, or the record-level answer its own spec defines (such as 403 for a case outside the role's view)
- **AND** every other call returns 403 `ROLE_NOT_ALLOWED`, per this table (business endpoints are under `/api/v1/`; the health check has no version):

| Endpoint | Public | Console | Roles allowed |
|---|---|---|---|
| `POST /api/v1/auth/sign-in` | yes | — | — |
| `GET /api/health` | yes | — | — |
| `GET /api/v1/backoffice/home` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/admin/home` | no | admin console | tenant administrator |
| `GET /api/v1/admin/simulated-services` | no | admin console | tenant administrator |
| `PUT /api/v1/admin/simulated-services/:service/mode` | no | admin console | tenant administrator |
| `GET /api/v1/admin/simulated-services/mode-changes` | no | admin console | tenant administrator |
| `GET /api/v1/applications/form-options` | no | staff console | loan officer |
| `POST /api/v1/applications` | no | staff console | loan officer |
| `GET /api/v1/applications` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id/decision-record/replay` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `POST /api/v1/applications/:id/recommendation` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/recheck` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/approval-decision` | no | staff console | approver |
| `POST /api/v1/applications/:id/offer` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/offer-acceptance` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/booking` | no | staff console | loan operations |
| `POST /api/v1/applications/:id/booking/check` | no | staff console | loan operations supervisor |
| `POST /api/v1/applications/:id/booking/retry` | no | staff console | loan operations |
| `POST /api/v1/applications/:id/disbursement/retry` | no | staff console | loan operations |

#### Scenario: Other staff roles cannot submit a booking
- **GIVEN** Maria Santos's case is OFFER_ACCEPTED
- **WHEN** Paolo Tan (loan officer), Rina Aquino (approver) and Ella Reyes (loan operations supervisor) each call `POST /api/v1/applications/:id/booking` for it with a valid body and a new `Idempotency-Key`
- **THEN** each response is 403 with code `ROLE_NOT_ALLOWED`
- **AND** the case is still OFFER_ACCEPTED with the same version, no booking and no new history entry

#### Scenario: Loan operations cannot check a booking
- **GIVEN** Maria Santos's case is BOOKING_PENDING_CHECK, submitted by Marco Bautista
- **WHEN** Marco Bautista, loan operations, calls `POST /api/v1/applications/:id/booking/check` for it with a valid body and a new `Idempotency-Key`
- **THEN** the response is 403 with code `ROLE_NOT_ALLOWED`
- **AND** nothing is sent to the simulated core banking service, and the case is still BOOKING_PENDING_CHECK with the same version and no new history entry
