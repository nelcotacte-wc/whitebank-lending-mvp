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
