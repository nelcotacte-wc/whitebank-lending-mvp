# api-versioning Specification

## Purpose

Puts the staff API's business endpoints behind a version in the path, so a later breaking change can ship as a new version while the consoles keep calling the one they were built against (ADR-005).

## Requirements

### Requirement: Business endpoints are served under a version in the path
The API SHALL serve every business endpoint under `/api/v1/`. It SHALL answer a business path with no version, or with a version it does not serve, with 404 and code `NOT_FOUND` as problem details, and SHALL NOT fall back to version 1. The health check (`/api/health`) and the API documentation (`/api/docs`) SHALL have no version in their path.

#### Scenario: A v1 path works
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/v1/backoffice/home`
- **THEN** the response is 200 with his name and role

#### Scenario: Sign-in is under v1
- **WHEN** a seeded user signs in with correct credentials at `POST /api/v1/auth/sign-in`
- **THEN** a session is started

#### Scenario: An unversioned business path is not served
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/backoffice/home`
- **THEN** the response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** its `instance` is `/api/backoffice/home`

#### Scenario: Unversioned sign-in starts no session
- **WHEN** a seeded user sends correct credentials to `POST /api/auth/sign-in`
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** no session is started

#### Scenario: An unknown version is not served
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/v2/backoffice/home`
- **THEN** the response is 404 with code `NOT_FOUND` and content type `application/problem+json`

#### Scenario: Health has no version
- **GIVEN** the database is reachable
- **WHEN** `GET /api/health` is called without a session
- **THEN** the response is 200
- **AND** `GET /api/v1/health` answers 404 with code `NOT_FOUND`

#### Scenario: API documentation has no version
- **GIVEN** the API runs outside production
- **WHEN** `/api/docs` is opened without a session
- **THEN** it is shown
- **AND** `/api/v1/docs` answers 404 with code `NOT_FOUND`

### Requirement: Paths match only in their exact letter case
The API SHALL match a request path to an endpoint only when its letter case is exactly the endpoint's. A path that differs from an endpoint only in letter case SHALL answer 404 with code `NOT_FOUND` as problem details, whether or not a session is sent. It SHALL NOT answer 401, 403 or 429 for such a path, and SHALL NOT count it against any sign-in attempt limit. This applies to business paths, the health check and the API documentation.

#### Scenario: A mixed-case business path is not served
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/V1/backoffice/home`, `GET /api/v1/Backoffice/home` and `GET /API/v1/backoffice/home`
- **THEN** each response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** each response's `instance` is the path as he sent it, such as `/api/V1/backoffice/home`
- **AND** `GET /api/v1/backoffice/home` still answers 200 with his name and role

#### Scenario: A mixed-case sign-in never reaches the password check or the rate limit
- **GIVEN** no sign-in attempts for paolo.tan@whitebank.test in the last 60 seconds
- **WHEN** 6 sign-in attempts for paolo.tan@whitebank.test are sent to `POST /api/V1/auth/sign-in` and `POST /api/v1/auth/Sign-In`, some with his correct password and some with a wrong one
- **THEN** each response is 404 with code `NOT_FOUND`, and none is 401 or 429
- **AND** no session is started
- **AND** a sign-in for paolo.tan@whitebank.test with correct credentials at `POST /api/v1/auth/sign-in` then starts a session, because the mixed-case attempts used none of his attempt allowance

#### Scenario: A mixed-case admin path cannot reach admin data with a staff console session
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/v1/ADMIN/home` and `GET /api/v1/Admin/home` with that session
- **THEN** each response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** no response carries the admin console's landing data

#### Scenario: A mixed-case admin path is not served to an administrator either
- **GIVEN** Leo Santiago has an admin console session
- **WHEN** he requests `GET /api/v1/Admin/home`
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** `GET /api/v1/admin/home` still answers 200 with his name and role

#### Scenario: Mixed-case documentation paths are not served in production
- **GIVEN** the API runs in production
- **WHEN** `GET /api/DOCS`, `GET /api/Docs`, `GET /api/DOCS-json` and `GET /api/docs-JSON` are called without a session
- **THEN** each response is 404 with code `NOT_FOUND`

#### Scenario: A mixed-case documentation path is not served outside production
- **GIVEN** the API runs outside production
- **WHEN** `GET /api/DOCS` and `GET /api/Docs-json` are called without a session
- **THEN** each response is 404 with code `NOT_FOUND`
- **AND** `/api/docs` is still shown

#### Scenario: A mixed-case health path is not served
- **GIVEN** the database is reachable
- **WHEN** `GET /api/HEALTH` is called without a session
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** `GET /api/health` still answers 200

### Requirement: A trailing slash makes a different path
The API SHALL NOT treat a path ending in `/` as the same path without it. A business path or the health path with a trailing slash SHALL answer 404 with code `NOT_FOUND` as problem details, whether or not a session is sent. The one exception is the API documentation outside production, which `/api/docs/` shows as `/api/docs` does.

#### Scenario: A business path with a trailing slash is not served
- **GIVEN** Paolo Tan has a staff console session
- **WHEN** he requests `GET /api/v1/backoffice/home/`
- **THEN** the response is 404 with code `NOT_FOUND` and content type `application/problem+json`
- **AND** its `instance` is `/api/v1/backoffice/home/`

#### Scenario: Sign-in with a trailing slash starts no session
- **GIVEN** the seeded user Paolo Tan is active
- **WHEN** he sends correct credentials to `POST /api/v1/auth/sign-in/`
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** no session is started

#### Scenario: Health with a trailing slash is not served
- **GIVEN** the database is reachable
- **WHEN** `GET /api/health/` is called without a session
- **THEN** the response is 404 with code `NOT_FOUND`
- **AND** `GET /api/health` still answers 200

#### Scenario: Documentation with a trailing slash outside production
- **GIVEN** the API runs outside production
- **WHEN** `/api/docs/` is opened without a session
- **THEN** the documentation is shown
- **AND** `GET /api/docs-json/` answers 404 with code `NOT_FOUND`, because the exception covers only the documentation page

#### Scenario: Documentation with a trailing slash in production
- **GIVEN** the API runs in production
- **WHEN** `GET /api/docs/` is called without a session
- **THEN** the response is 404 with code `NOT_FOUND`
