# local-stack Specification

## Purpose

Lets anyone with Docker start the whole system (database, API, staff console and admin console, with migrations and seed data) from a clean clone with one command, since no shared environment is provided. Also covers the workspace build, test and lint tasks.

## Requirements

### Requirement: One command starts the whole stack from a clean clone
From a fresh clone with no `.env` file, `docker compose up --build` SHALL:
1. Start the database.
2. Apply migrations, then load the seed.
3. Start the API, the staff console and the admin console only after the seed succeeds.
4. Report each service healthy.

The README SHALL name the command, the console addresses and the seeded accounts.

#### Scenario: Clean clone to signed-in user
- **GIVEN** a fresh clone of the repository on a machine with Docker Compose v2.24 or later, no `.env` file and none of the stack's containers or volumes
- **WHEN** `docker compose up --build` is run from the repository root
- **THEN** the database, API, staff console and admin console report healthy
- **AND** the staff console at http://localhost:3001 shows its sign-in page
- **AND** the admin console at http://localhost:3002 shows its sign-in page
- **AND** Paolo Tan can sign in to the staff console and Leo Santiago to the admin console with the demo password from the README

#### Scenario: API starts only after migrations and seed succeed
- **GIVEN** the migration or the seed fails
- **WHEN** `docker compose up` runs
- **THEN** the API and the consoles do not start
- **AND** the failing step's log says what failed

### Requirement: Restarting the stack keeps data and does not duplicate the seed
Stopping and starting the stack again SHALL keep the stored data, run the seed again without changing anything, and reach the same healthy state. Removing the stack's volumes SHALL return it to a freshly seeded state.

#### Scenario: Restart keeps one copy of the seed
- **GIVEN** the stack has been started once
- **WHEN** it is stopped with `docker compose down` and started again with `docker compose up`
- **THEN** all services report healthy
- **AND** there are still exactly six seeded staff users

#### Scenario: Reset to a fresh seed
- **WHEN** the stack is removed with `docker compose down -v` and started again
- **THEN** the database holds only the seed data

### Requirement: Configuration is checked when the API starts
The API SHALL check its configuration at start-up and refuse to start, naming the variable without printing its value, when a required variable is missing, a set JWT secret is under 32 characters or is a published example value, the session lifetime is outside 1 to 60 minutes, or the environment is production and no JWT secret is set. Outside production, an unset JWT secret SHALL be replaced by a random key for that process.

#### Scenario: No JWT secret outside production
- **GIVEN** the environment is not production and `JWT_SECRET` is not set or empty, as in a clean clone
- **WHEN** the API starts
- **THEN** it starts with a random signing key for this process and logs that sessions end when the API restarts, without printing the key
- **AND** a session token signed with any value published in this repository is refused with 401 `SESSION_INVALID`

#### Scenario: Missing JWT secret in production
- **GIVEN** the environment is production and `JWT_SECRET` is not set
- **WHEN** the API starts
- **THEN** it exits with a non-zero status and a message naming `JWT_SECRET` as missing

#### Scenario: Published example secret is refused
- **GIVEN** `JWT_SECRET` is set to the example value this repository once published
- **WHEN** the API starts, in any environment
- **THEN** it exits with a non-zero status and a message that the secret must be replaced, without printing the secret

### Requirement: Services listen only on this machine
Every port the Docker Compose stack publishes SHALL be bound to the loopback address, so the database, the API and the consoles cannot be reached from other machines on the network.

#### Scenario: Published ports are loopback only
- **GIVEN** the stack started with `docker compose up --build`
- **WHEN** the published ports of postgres, api, backoffice and admin are listed
- **THEN** each is bound to `127.0.0.1`, none to `0.0.0.0` or `::`

### Requirement: The API uses a limited database login
The API SHALL connect to the database with its own login, which does not own the tables and is not a superuser. That login SHALL hold only the table privileges the API needs. Migrations and the seed SHALL run with the owner login.

#### Scenario: API login cannot change the schema
- **GIVEN** the database login the API uses
- **WHEN** it tries to create a table, alter a table, disable a trigger or drop a trigger
- **THEN** each attempt is refused with a permission error

#### Scenario: API login reads what it needs
- **GIVEN** the database login the API uses
- **WHEN** the API signs in a seeded user and serves their console's landing data
- **THEN** both succeed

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

### Requirement: The customer site is a labelled placeholder
The customer site SHALL show a single page saying it is outside this MVP's scope, and SHALL NOT be part of the Docker Compose stack.

#### Scenario: Customer site placeholder
- **WHEN** the customer site is started on its own with the workspace dev command and its page is opened
- **THEN** the page says the customer site is not part of this MVP and offers no sign-in or application

### Requirement: The workspace builds, tests and lints from the root
From the repository root, `pnpm build`, `pnpm test` and `pnpm lint` SHALL each run across every app and package and finish with exit status 0 on a clean checkout. `pnpm test` needs only the database the README names. It SHALL NOT need the Docker Compose stack or an installed browser. The browser journeys run separately, against the stack.

#### Scenario: Root tasks pass
- **GIVEN** a clean checkout with dependencies installed and the test database running as the README describes
- **WHEN** `pnpm build`, `pnpm lint` and `pnpm test` are run from the root
- **THEN** each exits with status 0
- **AND** each covers all nine apps and packages, including the browser journey package

#### Scenario: Root tests do not run the browser journeys
- **GIVEN** a clean checkout with dependencies installed, the test database running, no Compose stack running and no browser installed for the journeys
- **WHEN** `pnpm test` is run from the root
- **THEN** it exits with status 0
- **AND** for the browser journey package it runs only the checks that need neither the stack nor a browser
