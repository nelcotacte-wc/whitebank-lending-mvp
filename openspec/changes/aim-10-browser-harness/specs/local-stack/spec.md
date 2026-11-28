# Spec Delta: local-stack

## MODIFIED Requirements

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
