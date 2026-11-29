# ADR-006: Simulated service modes at runtime

Status: Accepted (2026-11-28, product owner); amended 2026-11-29 (twice)

## Context
Every simulated service has a fault mode: `normal`, `outage` or `timeout`. Core banking also
has `timeout_after_commit`. Today the mode is set only from an environment variable when the
API starts (`SIM_CREDIT_BUREAU_MODE`, `SIM_KYC_AML_MODE`, `SIM_CORE_BANKING_MODE`,
`SIM_DISBURSEMENT_MODE`, `SIM_E_SIGNATURE_MODE`; assumption A-30). The mode is held in memory by
`SimulatedServiceFaults` in `apps/api`. Each adapter reads its service's mode once, when a call
starts.

The mechanics require an outage or timeout trigger for every simulated service, and a
demonstrable failure with a safe retry (capability 6). A-19 puts that trigger in the admin
console, for the tenant administrator. AIM-9 (change `aim-9-simulated-service-modes`) adds a
runtime switch. That raises five questions:
- Is a mode switch tenant configuration, which would need versioning and maker-checker?
- Where does the live mode live, and does a change survive a restart?
- How is each change recorded?
- How does the record meet the tenant rule?
- Does ADR-003 need to change?

**How each rule is grounded.** Every rule names its basis in this order of precedence:
1. The PRD (Draft v0.1): requirement IDs and principles. The PRD is confidential and not in
   this repository, so the IDs are paraphrased, as `docs/architecture/prd-traceability.md` and
   `docs/product/prd-analysis.md` do.
2. The reference prototype, where the PRD is silent.
3. The mechanics, for what this release must prove.

Where the PRD is silent, the rule says so and names what decides it.

Options considered for where the mode lives:
- **In memory per API instance, with an append-only record of changes.** The env var stays
  the start-up default.
- **A table as the live source, read on every simulated call.**
- **A table as the source, cached in memory and refreshed.**

## Decision

### R1: A fault mode is a simulator control, not tenant configuration
Switching a simulated service's fault mode takes effect at once, by one tenant administrator.
It has no draft, no review, no second approver and no version. It is recorded (R3).

- **Basis:**
  - **PRD:**
    - LND-IH-007 makes a configurable simulator for every adapter, including outages and
      timeouts, used for development, demos, automated tests and training. A fault mode is
      part of that simulator, not part of the bank's lending policy.
    - LND-IH-008's provider mode (simulated, sandbox or live) is "set in configuration". That
      choice is a different switch, and it is not built: only simulated providers exist.
    - P1, LND-PC-005 and LND-WF-005 put versioning and maker-checker on tenant configuration
      (products, rules, workflows, approval matrix). They name no simulator control.
  - **Prototype:** decides it. The tenant administrator's "Simulate outage" control on the
    Integrations screen takes effect at once, is limited to that role, and writes an audit
    entry with who, role and what changed.
  - **Mechanics:** require "a way to trigger failures such as an outage or a timeout" for each
    simulated service, and a demonstrable failure. A two-person trigger adds nothing to that.
- **Trade-off:**
  - A strict reading of IH-008 could treat the mode as configuration under maker-checker.
    That would make every failure demo a two-person act, for a switch that exists only
    outside production.
  - If a real provider mode (sandbox or live) is ever built, it is configuration, and it gets
    versioning and maker-checker. This rule does not cover it.

### R2: The live mode is in memory; the env var is the start-up default
- Each API instance holds each service's live mode in memory.
- When the API starts, every service takes its configured start-up mode, defaulting to
  `normal`, whatever mode it had before.
- The tenant administrator changes a mode at runtime. A change applies to calls that start
  after it, and lasts until the next change or restart.
- A change does not survive a restart.

- **Basis:**
  - **PRD:** silent on whether a simulator's mode survives a restart. LND-IH-008 sets modes
    "in configuration", which the env vars already are. NFR-004 asks services to scale
    horizontally. That applies to production providers, and simulators exist only for
    development, demos and tests (IH-007).
  - **Prototype:** keeps its switch in browser state, so it says nothing about a server.
  - **Mechanics:** need a demonstrable failure. A restart that always clears an outage keeps
    every later demo safe.
- **Why:**
  - A demo can't leave a service in outage by accident.
  - Simulated calls stay free of database reads.
  - The env vars keep their meaning.
  - In-memory state and one API instance are already a known limit (architecture §9, §11).
- **Trade-off:** more than one API instance would give each instance its own mode. A shared
  store would then be needed, and this rule would be revisited.

### R3: Every change is recorded, append-only
- Each change of mode is recorded with:
  - the tenant;
  - the service, from and to;
  - when;
  - its source: a tenant administrator, with user and role, or the start-up configuration,
    with no user.
- Setting the mode a service already has records nothing.
- The record is never updated or deleted. The database enforces this with a trigger and
  INSERT-only grants.
- The record is written before the mode is applied, so a failed write changes nothing.
- Changes to one service are serialised in the process, so each entry's "from" is the
  previous entry's "to".

- **Basis:**
  - **PRD:** LND-PLT-004 asks for an immutable audit log of all user, system and configuration
    actions. LND-IH-008 asks for simulated activity to be labelled in the audit log. LND-WF-011
    asks for who, what, when, and before and after values.
  - **Prototype:** its outage switch writes an audit entry.
- **Trade-off:** this is a record for one kind of action, not the general audit log. G-27
  stays open, and so does the tamper evidence of LND-CMP-010 (AIM-19).

### R4: A restart that resets a mode is recorded, for every tenant
At start-up, the API compares each service's most recent recorded "to" with its start-up
mode. When they differ, it records a change to the start-up mode for each tenant, with the
start-up configuration as the source. This keeps the record matching what the API runs.

- **Basis:**
  - **PRD:** LND-PLT-004 includes system actions in the audit log. A reset at start-up is
    one.
  - The record would otherwise show a mode the API no longer runs.
- **Limitation:** a crash between the record's commit and the switch leaves an entry for a
  change that was never applied. The restart that follows resets the mode and records the
  reset, so the record ends true.

### R5: Modes are global; every record carries a tenant
- The simulated services serve the whole deployment, so a mode applies to every tenant.
- Every entry in the record carries a tenant identifier:
  - an administrator's change, the administrator's tenant;
  - a start-up reset, one entry per tenant (R4).
- The tenant administrator reads the entries for their own tenant.

- **Basis:**
  - **PRD:** LND-NFR-007 runs phase 1 as one deployment for one bank, with a tenant
    identifier on every record. LND-IH-002 makes provider selection per tenant, which is
    phase-2 work with multi-tenancy (LND-PLT-002).
- **Trade-off:**
  - With several tenants, one administrator's switch would change every tenant's simulators,
    and only their own tenant's record would show it.
  - Per-tenant modes belong to phase 2, with per-tenant providers. One tenant is seeded in
    this release.

### R6: ADR-003 is unchanged
ADR-003 decides booking and payout rules (R1 to R8). The runtime switch only triggers the
core's existing modes, whose behaviour the `simulated-core-banking` and `loan-booking` specs
define. No ADR-003 rule changes, so it needs no amendment.

## Consequences
- Who may read and change modes, the allowed modes, and the record are specified in the
  `simulated-service-modes` capability. Role checks are on the server, for the tenant
  administrator only.
- A read-only view of modes and changes for compliance (PRD §4.2 gives compliance a view of
  Integrations) waits for the compliance role (AIM-12).
- `SimulatedServiceFaults.setMode` remains a test-only hook, and it bypasses the record.
  Production changes go through the admin endpoint.
- A-30 is resolved by this ADR. A-19 is implemented as stated.
- PRD coverage after AIM-9:
  - LND-IH-007: Partial. Outages and timeouts are switchable at runtime; configurable delays
    and malformed replies are not built.
  - LND-IH-008: Partial. Simulated results are labelled; there is no sandbox or live provider
    mode.
  - LND-IH-003: Partial. There are timeouts and fallback to referral, but no automatic retries
    with backoff and no circuit breakers.
  - LND-PLT-004: Partial. Mode changes are recorded; other actions are not (G-27).

## Amendments

### 2026-11-29: a rate limit on switches, and the actor tied to the tenant (R1, R3, R5)
The product owner decided after the security review:
- **Rate limit (R1):** "no second approver" stays, but a switch is limited to 10 per administrator per minute. An over-limit request gets 429 `TOO_MANY_MODE_CHANGES`, changes nothing and records nothing. This stops a script from flooding the append-only record (design D10).
- **Actor and tenant (R3):** the database refuses an entry whose administrator does not belong to the entry's tenant, through a composite foreign key added in a new migration (design D11).
- **No production yet (R1):** this release has only the dev environment, so the switch needs no production guard. If a production environment is added, revisit R1's trade-off before it ships.
- **R5 basis:** add PRD §13, which lists multi-tenancy among the phase-1 non-goals, beside LND-NFR-007, IH-002 and PLT-002. Global modes stay correct while one deployment serves one bank.


### 2026-11-29 (AIM-30): the switch is off in production, by one setting (R1)
Accepted by the product owner on 2026-11-29. AIM-30 (change `aim-30-simulation-controls`) makes R1's premise, that the switch "exists only outside production", an enforced rule instead of an assumption:
- **One setting, `SIM_CONTROLS_ENABLED` (`true` or `false`).** Left blank, the controls are on outside production and off in production. `true` in production stops the API from starting; so does any other value. The error names the setting and never prints its value.
- **Off means absent.** The API does not register the mode-switch controller, so its three endpoints answer 404 `NOT_FOUND` like any unknown path, for every role. The admin console says the simulation controls are off in this environment. The simulated services keep running with their start-up modes (`SIM_*_MODE`) and labels, and the record and its start-up reset are unchanged.
- **Basis:** PRD LND-IH-007 (simulators are for development, demos, tests and training), LND-IH-008 (provider mode set in configuration, and live mode is not enabled outside production; by analogy, simulator controls are not enabled in production), LND-PLT-006 (modules switched on or off by configuration). This supersedes the "No production yet" point of the earlier amendment: whether or not a production environment exists, the switch cannot be on there.
- **Removal:** `docs/simulated-core.md` lists what to delete to remove the controls entirely.
