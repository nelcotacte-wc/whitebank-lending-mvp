# api-errors Specification

## Purpose

Gives every API failure one predictable shape, RFC 9457 problem details with a stable code, so that consoles and tests can tell what happened and what to do without parsing messages.

## Requirements

### Requirement: Errors are problem details with a stable code
Every error response from the API SHALL be an RFC 9457 problem details body. It SHALL have content type `application/problem+json`, the fields `type`, `title`, `status`, `detail` and `instance`, and a `code` taken from a fixed list. `status` SHALL equal the HTTP status. `title` and `type` SHALL be the same for every occurrence of a code.

#### Scenario: Unauthenticated request
- **WHEN** a non-public endpoint, such as `GET /api/v1/backoffice/home`, is called without a session
- **THEN** the response has status 401 and content type `application/problem+json`
- **AND** the body has `status` 401, `code` "AUTHENTICATION_REQUIRED", a `type` and `title` fixed for that code, a `detail` saying a sign-in is needed, and an `instance` naming the request path as called, with its version segment (for example `/api/v1/backoffice/home`)

#### Scenario: Same code, same type and title
- **WHEN** two different requests each fail with `ROLE_NOT_ALLOWED`
- **THEN** both bodies have the same `type` and `title`

### Requirement: Invalid input returns 422 with the invalid fields
The API SHALL reject a request whose body, query or path parameters fail validation with 422 and code `VALIDATION_FAILED`. The body SHALL include an `errors` list with one entry per invalid field (`field` and `message`). Fields the endpoint does not accept SHALL be invalid.

#### Scenario: Missing required field
- **WHEN** a sign-in request omits the email
- **THEN** the response is 422 with code `VALIDATION_FAILED`
- **AND** `errors` has an entry for "email"

#### Scenario: Unexpected field
- **WHEN** a sign-in request includes an extra field "role"
- **THEN** the response is 422 with code `VALIDATION_FAILED`
- **AND** `errors` has an entry for "role"

#### Scenario: Body that is not valid JSON
- **WHEN** a sign-in request body is not valid JSON
- **THEN** the response is 422 with code `VALIDATION_FAILED` and a `detail` saying the body could not be read

#### Scenario: Body larger than the API accepts
- **WHEN** a sign-in request body is larger than 100 kB
- **THEN** the response is 422 with code `VALIDATION_FAILED`, not a server error
- **AND** no session is started

### Requirement: Request bodies are JSON only
The API SHALL read request bodies only when they are sent as JSON. A body sent in any other format SHALL be treated as missing, so the request fails validation with 422 `VALIDATION_FAILED` and has no effect.

#### Scenario: Form-encoded sign-in is refused
- **WHEN** a sign-in request with correct credentials is sent as `application/x-www-form-urlencoded`
- **THEN** the response is 422 with code `VALIDATION_FAILED`
- **AND** no session is started

### Requirement: Unknown routes return 404 problem details
The API SHALL answer a request to a path it does not serve with 404 and code `NOT_FOUND`, as problem details. A business path with no version or a version the API does not serve is such a path (api-versioning).

#### Scenario: Unknown path
- **WHEN** `GET /api/v1/does-not-exist` is requested
- **THEN** the response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** its `instance` is `/api/v1/does-not-exist`

### Requirement: Unexpected failures do not leak internals
The API SHALL answer an unexpected failure with 500 and code `INTERNAL_ERROR`, and a `detail` telling the user to try again and quote the request id. The response SHALL NOT contain stack traces, SQL, file paths or personal data. Every response SHALL carry a request id header, which also appears in the log entry for the failure.

#### Scenario: Database unavailable during a request
- **GIVEN** the database cannot be reached
- **WHEN** a signed-in user requests their console's landing data
- **THEN** the response is 500 with code `INTERNAL_ERROR` and no stack trace or SQL
- **AND** the response's request id header matches the logged error entry
