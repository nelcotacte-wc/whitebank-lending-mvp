# Spec Delta

## MODIFIED Requirements

### Requirement: Errors are problem details with a stable code
Every error response from the API SHALL be an RFC 9457 problem details body. It SHALL have content type `application/problem+json`, the fields `type`, `title`, `status`, `detail` and `instance`, and a `code` taken from a fixed list. `status` SHALL equal the HTTP status. `title` and `type` SHALL be the same for every occurrence of a code.

#### Scenario: Unauthenticated request
- **WHEN** a non-public endpoint, such as `GET /api/v1/backoffice/home`, is called without a session
- **THEN** the response has status 401 and content type `application/problem+json`
- **AND** the body has `status` 401, `code` "AUTHENTICATION_REQUIRED", a `type` and `title` fixed for that code, a `detail` saying a sign-in is needed, and an `instance` naming the request path as called, with its version segment (for example `/api/v1/backoffice/home`)

#### Scenario: Same code, same type and title
- **WHEN** two different requests each fail with `ROLE_NOT_ALLOWED`
- **THEN** both bodies have the same `type` and `title`

### Requirement: Unknown routes return 404 problem details
The API SHALL answer a request to a path it does not serve with 404 and code `NOT_FOUND`, as problem details. A business path with no version or a version the API does not serve is such a path (api-versioning).

#### Scenario: Unknown path
- **WHEN** `GET /api/v1/does-not-exist` is requested
- **THEN** the response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** its `instance` is `/api/v1/does-not-exist`
