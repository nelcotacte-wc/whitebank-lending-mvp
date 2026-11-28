# Spec Delta

## MODIFIED Requirements

### Requirement: The API reports its health
The API SHALL answer `GET /api/health` without a session. The path SHALL carry no API version, so the Docker Compose healthcheck does not change when the business endpoints are versioned. It SHALL return 200 when it can reach the database and 503 with code `DEPENDENCY_UNAVAILABLE` when it cannot.

#### Scenario: Healthy API
- **GIVEN** the database is reachable
- **WHEN** `GET /api/health` is called without a session
- **THEN** the response is 200 and reports the database as up

#### Scenario: Database down
- **GIVEN** the database cannot be reached
- **WHEN** `GET /api/health` is called
- **THEN** the response is 503 with code `DEPENDENCY_UNAVAILABLE`

#### Scenario: Compose healthcheck uses the unversioned path
- **GIVEN** the stack is started with Docker Compose
- **WHEN** the API container's healthcheck runs
- **THEN** it calls `/api/health`, and the API is reported healthy once the database is reachable
