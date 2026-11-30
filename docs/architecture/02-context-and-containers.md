# Architecture: Context and containers

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 2. System context

**Answers:** PRD §5 solution context, P2, LND-IH-001, LND-IH-007; mechanics cap. 1 (seeded staff), std. 8 (transparent simulations), std. 9 (isolated simulated services).

**Design:** staff use one lending application. Lending calls every external system through a port; the core is the account of record.

### 2a. MVP

```mermaid
flowchart LR
  LO["Loan officer"]
  AP["Approver"]
  OPS["Loan operations"]
  SUP["Loan operations supervisor"]
  TA["Tenant administrator"]

  subgraph SYS["WhiteBank Lending MVP"]
    BO["Staff console"]
    AD["Admin console<br/>MVP-only: separate app"]
    API["Lending API<br/>rules, roles, decisions, workflow"]
    DB[("Lending database")]
  end
  subgraph SIMS["Simulated external systems, inside the API process"]
    CB["Credit bureau<br/>Simulated"]
    KYC["KYC/AML screening<br/>Simulated"]
    ES["E-signature<br/>Simulated"]
    CORE["Core banking<br/>Simulated, own schema"]
    DIS["Disbursement<br/>Simulated"]
  end
  REAL["Real providers and core<br/>Deferred: mechanics forbid them"]

  LO -->|"capture, recommend, record acceptance"| BO
  AP -->|"approve, decline, return"| BO
  OPS -->|"submit booking"| BO
  SUP -->|"check booking and disbursement"| BO
  TA -->|"set simulated faults; read users and credit policy"| AD
  BO -->|"REST, bearer JWT"| API
  AD -->|"REST, bearer JWT"| API
  API -->|"SQL"| DB
  API -->|"port calls with a deadline"| CB
  API --> KYC
  API --> ES
  API -->|"quote, create account, read account"| CORE
  API -->|"disburse"| DIS
  SIMS -.->|"no route exists"| REAL

  classDef sim fill:#e8eefc,stroke:#435289,stroke-dasharray:5 3,color:#1e1e29
  classDef mvp fill:#fff1d6,stroke:#d88728,color:#1e1e29
  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class CB,KYC,ES,CORE,DIS sim
  class AD mvp
  class REAL deferred
```

### 2b. PRD target, for comparison

```mermaid
flowchart LR
  subgraph CH["Channels"]
    MOB["Borrower mobile app<br/>Deferred"]
    WEB["Borrower web app<br/>Deferred"]
    STAFF["Staff workspace, one shell<br/>MVP: two consoles"]
  end
  subgraph LEND["WhiteBank Lending"]
    MODS["Intake, workflow, decisioning, documents,<br/>collateral, booking, collections, reports"]
    HUB["Integration hub"]
  end
  PROV["Bureaus, eKYC, AML, fraud, e-sign, OCR, appraisers"]
  CORE["WhiteBank core: account of record,<br/>calculation, payments, events"]
  BOP["WhiteBank backoffice:<br/>identity, roles, audit, notifications"]
  CH -->|"lending APIs"| MODS
  MODS --> HUB
  HUB -->|"adapters"| PROV
  HUB -->|"calculate, create account, disburse"| CORE
  MODS -->|"reuse"| BOP

  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class MOB,WEB deferred
```

**MVP scope:**

| PRD element | MVP design | Mark and reason |
|---|---|---|
| Borrower apps and SDK (LND-INT-001, SS-*) | The loan officer records the borrower's acceptance and signature (A-15); `apps/web` is a labelled placeholder | Deferred: mechanics exclude a borrower-facing app |
| One staff shell with configuration inside (PRD 5.1) | Staff console plus an admin console for the tenant administrator. Each has one shell: a sidebar listing only the pages the role may open, a top bar with a menu on a phone, and no landing page; each console opens on its first page (the case list; Simulated services). The admin console shows users and credit policy read only | MVP-only: AGENTS.md "Where to edit" names both apps; see G-9 and G-46. Editing users, products, rules and scorecards is Deferred (mechanics: no configuration editors) |
| Integration hub (LND-IH-*) | A port per service, a simulated adapter, a fault switch, a caller deadline | Simulated; §12 |
| WhiteBank core (P2, §9.3) | Separate `core_sim` schema reached only through the core and disbursement ports; it quotes, creates accounts with schedules, and pays out | Simulated, same database: MVP-only (G-16) |
| Backoffice identity and audit (LND-PLT-001, PLT-004) | The API issues sessions for seeded staff (ADR-002); per-case append-only history | MVP-only; full audit log Deferred (G-27) |

---

## 3. Containers

**Answers:** LND-NFR-015, NFR-016, LND-PLT-003 in part (one look, one money and date format); mechanics deliverable 1 (runnable application), std. 1 (rules on the backend), A-21 (no dev environment); ADR-005 (API versioning).

**Design:** two thin web consoles in front of one API that owns every rule, and one database. Consoles hold no secrets and make no decisions. The consoles call the API at a versioned base path, `/api/v1`; health and the API docs carry no version (ADR-005).

```mermaid
flowchart LR
  BR["Browser<br/>untrusted"]
  subgraph HOST["One Docker Compose stack, ports bound to 127.0.0.1"]
    BO["backoffice<br/>Next.js staff console<br/>:3001"]
    AD["admin<br/>Next.js admin console<br/>:3002"]
    API["api<br/>NestJS, simulated adapters inside<br/>:3000"]
    PREP["prepare-database<br/>one-shot: app login, migrations, seed"]
    PG[("postgres 16<br/>lending schema and core_sim schema")]
  end
  WEBP["apps/web customer site<br/>placeholder, not deployed<br/>Deferred"]

  BR -->|"HTTP, httpOnly session cookie"| BO
  BR -->|"HTTP, httpOnly session cookie"| AD
  BO -->|"REST JSON /api/v1, Authorization: Bearer"| API
  AD -->|"REST JSON /api/v1, Authorization: Bearer"| API
  API -->|"SQL as whitebank_app, limited grants"| PG
  PREP -->|"owner login"| PG
  PREP -.->|"must exit 0 before api starts"| API

  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class WEBP deferred
```

| Container | Responsibility | Holds |
|---|---|---|
| `postgres` | Lending tables; the simulated core's `core_sim` schema; a test database | Data only; the API connects with a login that owns nothing |
| `prepare-database` | Creates the API's login, applies migrations, loads the seed; refuses to seed in production | Owner credentials |
| `api` | Identity authority, roles, workflow, decisions, money, simulated adapters. Serves business endpoints under `/api/v1`, health at `/api/health` | `JWT_SECRET` (random per process when unset), DB credentials |
| `backoffice` | Staff pages: case list (20 a page, newest first), case page (four tabs, §7), capture, recommend, approve, accept, book | The session cookie only |
| `admin` | Tenant administrator pages: each simulated service's fault mode, switched at runtime behind a confirmation, and the recent mode changes. The API decides who may switch (tenant administrator only) and records every change (ADR-006). The controls appear only while the API's `SIM_CONTROLS_ENABLED` setting is on, which it cannot be in production; while off, the page says so (ADR-006, second 2026-11-29 amendment). Two read-only pages, Users and roles and Credit policy, show the tenant's staff with each approver's authority and the product, rule set and scorecard in force; they are served whatever that setting says | The session cookie only |

Both consoles take their look from one shared UI package: the design tokens, the fonts (open-licensed, served by each console, never fetched from a font service), the primitives, and the one money format and one date format. They share one shell too: each console's frame reads the session from the API once per full page load and draws the shell around the page only when the API accepts it (§9). The consoles stay thin. They show what the API returns and decide nothing: a notice after an action is worded from the refreshed case, and an approver's next step comes from the API's answer about that approver's authority (§7, §9).

API paths (ADR-005):

| Path | Version | Who calls it |
|---|---|---|
| `/api/v1/...` | v1, the default for every business endpoint | Both consoles' servers and the API tests, through one shared base-path constant; no caller hard-codes the version |
| `/api/health` | none | The Compose healthcheck |
| `/api/docs` | none | People, outside production only |
| `/api/...` without a version, or `/api/v<n>/...` for a version not served | — | Nobody: 404 problem detail, no fallback to v1 |

A new version ships only for a breaking change, and the old one stays until both consoles have moved (ADR-005 R3, R4). Deprecation and sunset headers and version negotiation are deferred until a second version exists.

**MVP scope:** everything runs locally from one command (A-21, MVP-only). The PRD's cloud target is in §10.
