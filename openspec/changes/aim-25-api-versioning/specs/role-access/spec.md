# Spec Delta

## MODIFIED Requirements

### Requirement: Every endpoint requires a valid session unless declared public
The system SHALL refuse any request to a non-public endpoint that has no session with 401 and code `AUTHENTICATION_REQUIRED`. It SHALL refuse a session it cannot verify (bad signature, wrong issuer, unknown console) with 401 and code `SESSION_INVALID`. Only sign-in, the health check and, outside production, the API documentation SHALL be public.

#### Scenario: Request without a session
- **WHEN** a request to the staff console's landing data has no session
- **THEN** the response is 401 with code `AUTHENTICATION_REQUIRED`

#### Scenario: Tampered session
- **GIVEN** a session issued to Paolo Tan whose content was changed to the role "approver"
- **WHEN** it is used to request the staff console's landing data
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Unusable Authorization header
- **WHEN** a request to the staff console's landing data has an `Authorization` header that is not a bearer token, such as `Basic …`, an empty `Bearer` or a value that is not a token
- **THEN** the response is 401 with code `SESSION_INVALID`
- **AND** a request with no `Authorization` header at all still gets `AUTHENTICATION_REQUIRED`

#### Scenario: Session signed with another key
- **GIVEN** a well-formed session signed with a key the system does not use
- **WHEN** it is used on any non-public endpoint
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Public endpoints need no session
- **WHEN** the health check or sign-in is called without a session
- **THEN** neither answers 401

#### Scenario: API documentation is public only outside production
- **GIVEN** the API runs outside production
- **WHEN** the API documentation at `/api/docs` is opened without a session
- **THEN** it is shown
- **AND** when the API runs in production, `/api/docs` answers 404 `NOT_FOUND`

#### Scenario: No endpoint is left without an access rule
- **GIVEN** every endpoint the API exposes, at every version it serves
- **WHEN** the access rules are inspected
- **THEN** each endpoint is either declared public or names the roles allowed to call it
- **AND** the API refuses to start if any versioned endpoint has no access rule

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
| `GET /api/v1/applications/form-options` | no | staff console | loan officer |
| `POST /api/v1/applications` | no | staff console | loan officer |
| `GET /api/v1/applications` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `GET /api/v1/applications/:id/decision-record/replay` | no | staff console | loan officer, approver, loan operations, loan operations supervisor |
| `POST /api/v1/applications/:id/recommendation` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/approval-decision` | no | staff console | approver |
| `POST /api/v1/applications/:id/offer` | no | staff console | loan officer |
| `POST /api/v1/applications/:id/offer-acceptance` | no | staff console | loan officer |
