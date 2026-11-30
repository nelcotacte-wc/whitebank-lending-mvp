# role-access Specification

## Purpose

Decides on the server what a signed-in staff user may reach: every endpoint needs a valid session unless it is declared public, and each endpoint and console page is open only to the roles it names.

## Requirements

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

### Requirement: The current role and status are checked on every request
The system SHALL check, on every request, that the session's user still exists, is still active and still has the role the session was issued for. If any of these no longer holds, the request SHALL be refused with 401 and code `SESSION_INVALID`, even before the session's expiry time.

#### Scenario: User deactivated during a session
- **GIVEN** Paolo Tan has a valid staff console session
- **AND** his account is then deactivated
- **WHEN** he requests the staff console's landing data with that session
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Role changed during a session
- **GIVEN** Ben Castro has a valid staff console session as an approver
- **AND** his role is then changed to loan officer
- **WHEN** he requests the staff console's landing data with that session
- **THEN** the response is 401 with code `SESSION_INVALID`

#### Scenario: Console says the session ended
- **GIVEN** Paolo Tan's staff console session is refused with `SESSION_INVALID`
- **WHEN** he opens the staff console's root address, or any other staff console page
- **THEN** he is taken to the sign-in page with the message "Your session ended. Sign in again."

### Requirement: A user cannot open another role's console pages
The system SHALL show a console page only when the API allows the signed-in user to read that page's data. A user without a session SHALL be taken to that console's sign-in page; this holds for every console address, including one that has no page. A user whose role may not use the page SHALL see a "not allowed" view that names their role, shows none of the page's data and offers a way back.

#### Scenario: Signed-out user opens a console page
- **GIVEN** no one is signed in to the staff console in this browser
- **WHEN** the staff console's root address, or any other staff console address, is opened
- **THEN** the staff console sign-in page is shown instead

#### Scenario: Loan officer opens the admin console
- **GIVEN** Paolo Tan is signed in to the staff console only
- **WHEN** he opens the admin console's root address
- **THEN** he is shown the admin console sign-in page
- **AND** signing in there with his credentials is refused with a message pointing him to the staff console

#### Scenario: API unavailable while opening a console page
- **GIVEN** Paolo Tan is signed in to the staff console
- **AND** the API cannot be reached or does not answer within 10 seconds
- **WHEN** he opens a staff console page, such as the root address or the case list
- **THEN** he sees "The service is not reachable. Try again shortly.", a "Try again" control, and none of the page's data
- **AND** he stays signed in: his session cookie is kept and he is not sent to the sign-in page

#### Scenario: Unexpected error on a console page
- **GIVEN** a signed-in user
- **AND** the API answers the console's landing data (the session read the shell makes for every page) with 500 `INTERNAL_ERROR` and a request id
- **WHEN** a console page, such as the root address, is opened
- **THEN** it shows the API's message, the request id labelled "Request id", a "Try again" control and none of the page's data

#### Scenario: Page whose data the API refuses
- **GIVEN** a signed-in user whose role the API refuses for a page's data
- **WHEN** that page is opened
- **THEN** a "not allowed" view names the user's role and shows none of the page's data

### Requirement: Responses carry hardening headers
Console pages SHALL refuse to be shown inside a frame on any site, and neither the consoles nor the API SHALL name their server software in a response header.

#### Scenario: Console pages cannot be framed
- **WHEN** any console page, including the sign-in page, is requested
- **THEN** the response carries `Content-Security-Policy` with `frame-ancestors 'none'` and `X-Frame-Options: DENY`

#### Scenario: Responses do not name the server software
- **WHEN** any API endpoint or console page is requested
- **THEN** the response has no `X-Powered-By` header

### Requirement: Each role lands on the first page of its console, inside the shell
After sign-in, and when a signed-in user opens the console's root address, the system SHALL show the first page of their console inside the shell: the case list for every staff role, and Simulated services for the tenant administrator. The shell shows the user's display name, role label and "Sign out". It SHALL work at phone width (360 px) and desktop width (1280 px).

#### Scenario: Loan officer lands on the case list
- **GIVEN** Paolo Tan signs in to the staff console
- **WHEN** sign-in succeeds
- **THEN** he sees the case list, with "Paolo Tan", "Loan officer" and "Sign out" in the shell

#### Scenario: Other staff roles land on the case list
- **GIVEN** Rina Aquino, Ben Castro, Marco Bautista or Ella Reyes signs in to the staff console
- **WHEN** sign-in succeeds
- **THEN** each sees the case list, with their own name, role and "Sign out" in the shell

#### Scenario: Tenant administrator lands on Simulated services
- **GIVEN** Leo Santiago signs in to the admin console
- **WHEN** sign-in succeeds
- **THEN** he sees the Simulated services page, with "Leo Santiago", "Tenant administrator" and "Sign out" in the shell

#### Scenario: The console's root address opens the first page
- **GIVEN** a signed-in staff user
- **WHEN** they open the staff console's root address
- **THEN** the case list opens
- **AND** a browser with no session that opens the same address is taken to the sign-in page

#### Scenario: Not-yet-built features are labelled
- **GIVEN** any signed-in user
- **WHEN** any console page is shown
- **THEN** each feature not built appears in the shell under the heading "Not in this release", with its label and no working link
- **AND** no internal ticket key (such as "AIM-9") appears anywhere on the page

#### Scenario: Simulated services are stated
- **GIVEN** any signed-in user
- **WHEN** any console page is shown
- **THEN** the shell shows "Prototype: services are simulated"

#### Scenario: Identity and sign-out at phone width
- **GIVEN** a 360 px wide screen
- **WHEN** a signed-in user opens the menu on their console's first page
- **THEN** the name, role and "Sign out" are visible without horizontal scrolling

### Requirement: The admin users and credit policy endpoints are for the tenant administrator only
`GET /api/v1/admin/users` and `GET /api/v1/admin/credit-policy` SHALL answer only the tenant administrator, for the administrator's own tenant. A staff role SHALL get 403 `ROLE_NOT_ALLOWED`, a request with no session SHALL get 401 `AUTHENTICATION_REQUIRED`, and the paths SHALL accept no method that changes data.

#### Scenario: Tenant administrator reads both
- **GIVEN** Leo Santiago has signed in to the admin console
- **WHEN** he requests `/api/v1/admin/users` and `/api/v1/admin/credit-policy`
- **THEN** both answer 200

#### Scenario: Staff roles are refused
- **GIVEN** a loan officer, an approver, a loan operations user and a supervisor, each with a staff session
- **WHEN** each requests either path
- **THEN** each answer is 403 with code `ROLE_NOT_ALLOWED`

#### Scenario: No session is refused
- **WHEN** either path is requested with no session
- **THEN** the answer is 401 with code `AUTHENTICATION_REQUIRED`

#### Scenario: There is no way to change data through these paths
- **GIVEN** Leo Santiago is signed in
- **WHEN** he sends a POST, PUT, PATCH or DELETE to either path
- **THEN** the answer is a 404 problem detail and nothing changes

#### Scenario: Both routes are in the route-access audit
- **GIVEN** the API's route-access audit
- **WHEN** it runs
- **THEN** both routes declare the admin console and the tenant administrator role, and the audit passes
