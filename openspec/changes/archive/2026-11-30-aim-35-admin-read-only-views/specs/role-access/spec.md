# Spec Delta

## ADDED Requirements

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
