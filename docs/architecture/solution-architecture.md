# Solution architecture

The design of the WhiteBank Lending MVP: the PRD's requirements, narrowed to the mechanics' scope (one personal loan, application to booking, seeded staff, web only, every external service simulated). Read [README.md](README.md) first for the sources and the three views.

How each section reads:
- **Answers:** the PRD requirement IDs and principles (P1 configurability, P2 a clear line with the core, P3 compliance built in) and the mechanics capabilities (cap. 1–6) or engineering standards (std. 1–9) it addresses. Numbering follows `docs/product/mvp-definition.md` §1.
- **Design:** what the system is and does.
- **MVP scope:** how the mechanics narrow it. Marks used in diagrams and tables:
  - **Simulated**: a stand-in for an external system, behind its own port, labelled in the UI and records.
  - **MVP-only**: a simplification that exists only because of the mechanics' scope, replaced in the PRD target.
  - **Deferred**: designed or required, not in this release, with the reason.

What is built, in progress or planned is only in [§13 Delivery view](#13-delivery-view). Where delivery differs from this design, the difference is in [§14](#14-gaps-and-open-decisions).

Contents: [1 Principles](#1-principles-and-scope) · [2 Context](#2-system-context) · [3 Containers](#3-containers) · [4 Components](#4-components-and-ports) · [5 Data](#5-data-ownership-and-main-entities) · [6 Lifecycle](#6-application-lifecycle) · [7 Decisioning](#7-decision-pipeline) · [8 Sequences](#8-sequence-flows) · [9 Security](#9-security-boundaries) · [10 Deployment](#10-deployment) · [11 Non-functional](#11-non-functional-targets) · [12 Integrations](#12-integration-hub-vs-ports-and-simulated-adapters) · [13 Delivery](#13-delivery-view) · [14 Gaps](#14-gaps-and-open-decisions) · [15 ADRs and backlog](#15-recommended-adrs-and-backlog-changes)

---

## 1. Principles and scope

**Answers:** PRD principles P1, P2, P3; PRD §13 release phasing; mechanics "What's in and out", standards 1–9.

**Design:** the three PRD principles become design rules that every section below follows.

| Principle | Design rule | MVP scope |
|---|---|---|
| P1 Configurability | Product limits, pricing by grade, fee, bands, triggers, scorecard points and approval authorities are data, not code. Published versions are immutable; each application pins the versions it was decided with (LND-PC-006). | Versions are seeded data. Editors, draft/review/publish and maker-checker on configuration are Deferred (mechanics: not the entire platform). |
| P2 Clear line with the core | Lending owns the application and the decision. The core owns the loan account, the schedule and any figure that will be booked; lending asks the core for quotes and keeps only the account reference afterwards. | The core is Simulated in its own schema behind a port. The core computes quotes and schedules (ADR-001 R7). |
| P3 Compliance built in | Consent, disclosure, AML screening, an immutable history and decision record, segregation of duties and labelled simulations are part of the flow, not add-ons. | Consent, history, decision record, maker-checker and labels in scope. Disclosure and the AML re-screen before disbursement are designed in, Deferred in the MVP (§6, §14). |

Scope cut by the mechanics (cited by every "MVP scope" line below):

| In scope | Out of scope |
|---|---|
| One personal loan product, staff-assisted capture, automated decision, referral review and approval within authority, offer acceptance, booking into a core, disbursement, failure handling, tests | Borrower-facing app, the rest of the platform (collateral, collections, reporting, configuration editors), a production ML model, production infrastructure, real providers, real money or personal data, regulatory reports, mobile |

---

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
  TA -->|"set simulated faults"| AD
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
| One staff shell with configuration inside (PRD 5.1) | Staff console plus an admin console for the tenant administrator | MVP-only: AGENTS.md "Where to edit" names both apps; see G-9 |
| Integration hub (LND-IH-*) | A port per service, a simulated adapter, a fault switch, a caller deadline | Simulated; §12 |
| WhiteBank core (P2, §9.3) | Separate `core_sim` schema reached only through the core and disbursement ports; it quotes, creates accounts with schedules, and pays out | Simulated, same database: MVP-only (G-16) |
| Backoffice identity and audit (LND-PLT-001, PLT-004) | The API issues sessions for seeded staff (ADR-002); per-case append-only history | MVP-only; full audit log Deferred (G-27) |

---

## 3. Containers

**Answers:** LND-NFR-015, NFR-016; mechanics deliverable 1 (runnable application), std. 1 (rules on the backend), A-21 (no dev environment).

**Design:** two thin web consoles in front of one API that owns every rule, and one database. Consoles hold no secrets and make no decisions.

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
  BO -->|"REST JSON, Authorization: Bearer"| API
  AD -->|"REST JSON, Authorization: Bearer"| API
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
| `api` | Identity authority, roles, workflow, decisions, money, simulated adapters | `JWT_SECRET` (random per process when unset), DB credentials |
| `backoffice` | Staff pages: case list, case page, capture, recommend, approve, accept, book | The session cookie only |
| `admin` | Tenant administrator pages: simulated fault switches | The session cookie only |

**MVP scope:** everything runs locally from one command (A-21, MVP-only). The PRD's cloud target is in §10.

---

## 4. Components and ports

**Answers:** LND-IH-001, IH-007, LND-NFR-016, P2; mechanics std. 9 (each simulated service behind its own interface, with an outage and timeout trigger), std. 1.

**Design:** lending modules depend on port interfaces only. Adapters implement ports; a real provider would replace an adapter without touching workflow or decision code.

```mermaid
flowchart TB
  subgraph APP["apps/api"]
    CTRL["Controllers: sign-in, cases, decision replay,<br/>recommend, approve, accept, book, faults"]
    ADS["Adapters: credit bureau, KYC/AML, e-signature,<br/>core banking with schedule, disbursement<br/>all Simulated"]
    FS["Fault switch per service<br/>normal, outage, timeout, timeout after commit"]
  end
  subgraph BASE["packages/base - lending modules"]
    M1["Identity and access: staff, sessions, tenancy"]
    M2["Applications: capture, consents, duplicates, case views"]
    M3["Lifecycle: transition table, guards, case history"]
    M4["Decisioning: pure engine, service caller, decision records, replay"]
    M5["Review and approval: recommendation, override reason, authority"]
    M6["Offer: core quote, acceptance, e-signature, disclosure"]
    M7["Booking and disbursement: maker-checker, keys, retries, agreement check"]
    CFG["Configuration versions: product, rule set, scorecard, authorities"]
  end
  subgraph PORTS["packages/contracts - ports"]
    P1["CreditBureauPort"]
    P2["KycAmlPort"]
    P3["ESignaturePort"]
    P4["CoreBankingPort: quote, create, find"]
    P5["DisbursementPort"]
  end
  CORE["packages/core: access guard, problem details,<br/>money helper, idempotency key, shared API types"]

  CTRL --> BASE
  M4 -->|"get report"| P1
  M4 -->|"screen"| P2
  M6 -->|"quote"| P4
  M6 -->|"sign"| P3
  M7 -->|"re-screen, Deferred"| P2
  M7 -->|"create, find"| P4
  M7 -->|"disburse"| P5
  ADS -.->|"implement"| PORTS
  ADS --> FS
  BASE --> CORE

  classDef sim fill:#e8eefc,stroke:#435289,stroke-dasharray:5 3,color:#1e1e29
  class ADS,FS sim
```

| Port | Operations | Fault modes | Notes |
|---|---|---|---|
| `CreditBureauPort` | get report | normal, outage, timeout | Deterministic per seeded applicant |
| `KycAmlPort` | screen | normal, outage, timeout | Used at submission; again before disbursement in the PRD design (Deferred) |
| `ESignaturePort` | sign | normal, outage | Simulated signature reference |
| `CoreBankingPort` | **quote** (no write), create loan account with schedule, find account | normal, outage, timeout, timeout after commit | Quote and account use the same schedule calculation, so the offer equals what is booked (P2) |
| `DisbursementPort` | disburse | normal, outage, timeout | Pays to a destination account (G-24) |

Rules for every port: results carry `simulated: true`, a provider name and a reference; "unavailable" (outage, timeout) and "rejected" (the service said no) are different errors, because only the first is safe to retry; the caller owns the deadline through an abort signal; lending code never reads `core_sim` tables.

**MVP scope:** every adapter is Simulated (mechanics: no real providers, trials or sandboxes). Fraud, OCR, income verification, appraisal and notification ports are Deferred: the mechanics' journey needs none of them.

---

## 5. Data ownership and main entities

**Answers:** PRD §10 data model and its ownership rule, P2, LND-NFR-007, LND-NFR-011, LND-WF-011, LND-CMP-010; mechanics cap. 5 (records agree), std. 2 (exact money), std. 3, std. 4.

**Design:** the application is the central entity. Lending owns origination records; the core owns accounts, schedules and payments, and lending keeps only references to them. Every row carries a tenant id. Decision records and history are append-only.

Lending side:

```mermaid
erDiagram
  Tenant ||--o{ StaffUser : "employs"
  StaffUser ||--o| ApprovalAuthority : "may hold"
  Tenant ||--o{ Party : "applicants"
  LoanProductVersion ||--o{ RuleSetVersion : "has"
  LoanProductVersion ||--o{ ScorecardVersion : "has"
  Party ||--o{ Application : "applies"
  LoanProductVersion ||--o{ Application : "pinned"
  RuleSetVersion ||--o{ Application : "pinned"
  ScorecardVersion ||--o{ Application : "pinned"
  Application ||--|{ ConsentRecord : "three consents"
  Application ||--o| DecisionRecord : "one, immutable"
  Application ||--o{ Recommendation : "loan officer"
  Application ||--o{ ApprovalDecision : "approver"
  Application ||--o| Offer : "terms quoted by core"
  Application ||--o| BookingRequest : "maker and checker"
  BookingRequest ||--o| LoanReference : "core account number"
  BookingRequest ||--o| DisbursementReference : "core payment reference"
  Application ||--|{ CaseEvent : "append-only history"

  DecisionRecord {
    text outcome
    jsonb inputs "application and service results, labelled simulated"
    text versions "product, rule set, scorecard, engine"
  }
  ApprovalDecision {
    uuid approver_id "not the recommender"
    numeric authority_applied "limit and grades at the time"
  }
  Offer {
    numeric amount
    int tenor_months
    numeric instalment "from the core quote"
    numeric total_of_payments "from the core quote"
  }
  BookingRequest {
    uuid maker_id
    uuid checker_id "not the maker"
    uuid idempotency_key "created by the maker"
    text failure_cause
  }
```

Core side (Simulated):

```mermaid
erDiagram
  LoanAccount ||--|{ ScheduleLine : "one per instalment"
  LoanAccount ||--o| Disbursement : "at most one"
  LoanAccount {
    text account_number
    text external_reference "the lending application, unique"
    uuid idempotency_key "unique"
    numeric principal
    numeric interest
    numeric total_of_payments
  }
  ScheduleLine {
    int instalment_number
    date due_date
    numeric instalment "principal part plus interest part"
  }
  Disbursement {
    text reference
    uuid idempotency_key "unique"
    numeric amount "at most principal"
  }
  ProcessedKey {
    text service
    uuid idempotency_key
    text request_fingerprint
  }
```

| Design entity (PRD §10) | Owner | MVP mark | Delivered as |
|---|---|---|---|
| Tenant, StaffUser, ApprovalAuthority | Lending | MVP-only identity (PLT-001) | `tenants`, `staff_users`, `approval_authorities` |
| Party (applicant) | Lending | Seeded synthetic only | `applicants` |
| Configuration version (product, rule set, scorecard) | Lending | Seeded, immutable | `loan_products`, `loan_product_grade_rates`, `rule_sets`, `scorecards` |
| Application, ConsentRecord | Lending | In scope | `applications`, `application_consents` |
| Check result | Lending | Kept inside the decision record, not its own entity | `decision_records.service_results` |
| DecisionRecord | Lending | In scope | `decision_records` |
| Recommendation, ApprovalDecision, Offer, BookingRequest | Lending | In scope | not delivered yet (§13) |
| LoanReference, DisbursementReference | Lending, pointing at the core | In scope | not delivered yet |
| CaseEvent | Lending | In scope (WF-011) | `case_events` |
| LoanAccount, ScheduleLine, Disbursement, ProcessedKey | Core | Simulated | `core_sim.*` |
| AuditEvent beyond case history, Document, Task, Collateral, CollectionCase, ModelVersion | Lending | Deferred (G-27; mechanics scope) | none |
| Core product catalogue, customer, settlement accounts | Core | Deferred: lending passes rate and fee rate per call (G-26) | none |

Money (ADR-001): `numeric(15,2)` amounts and `numeric(7,4)` percent rates; decimal strings in JSON; arithmetic through one decimal.js helper. Add-on interest rounded half-up to the centavo (the R4 wording is G-6); instalments half-up with the remainder on the last; the schedule must reconcile before it is stored.

**MVP scope:** both schemas share one database and one login (MVP-only, G-16); no foreign key crosses them, and the application id travels to the core as an opaque external reference.

---

## 6. Application lifecycle

**Answers:** LND-WF-001 (stages), WF-005 (maker-checker on approval, override, booking, disbursement), WF-009 (counter-offer), WF-011 (history), WF-012 (withdrawal, expiry, cancellation), LND-BKG-001, BKG-004, BKG-005, LND-CMP-002, CMP-005; PRD flows F1, F2; mechanics cap. 1, 4, 5, std. 4–6.

**Design:** one status machine for the personal loan. A status changes only through a transition table that names the actor and the guard; the move, its guard and its history entry share one transaction, and each move states the record version it starts from.

```mermaid
stateDiagram-v2
  [*] --> DRAFT : loan officer captures
  DRAFT --> SUBMITTED : loan officer submits, idempotency key
  SUBMITTED --> AUTO_APPROVED : system, decision record
  SUBMITTED --> AUTO_DECLINED : system, decision record
  SUBMITTED --> REFERRED : system, decision record
  REFERRED --> INFO_REQUESTED : loan officer asks borrower
  INFO_REQUESTED --> REFERRED : information received
  REFERRED --> RECOMMENDED : loan officer, reason if it differs
  RECOMMENDED --> APPROVED : approver, not the recommender, within authority
  RECOMMENDED --> DECLINED : approver, reason
  RECOMMENDED --> REFERRED : approver returns, reason
  AUTO_APPROVED --> OFFER_ACCEPTED : loan officer records acceptance and signature
  APPROVED --> OFFER_ACCEPTED : loan officer records acceptance and signature
  OFFER_ACCEPTED --> BOOKING_PENDING_CHECK : loan operations submits, key created
  BOOKING_PENDING_CHECK --> BOOKED : supervisor, not the maker, core account created
  BOOKING_PENDING_CHECK --> BOOKING_FAILED : system records cause
  BOOKING_FAILED --> BOOKED : loan operations retries with the same key
  BOOKED --> DISBURSED : system pays out under the same check
  DRAFT --> WITHDRAWN : loan officer, reason
  REFERRED --> WITHDRAWN : loan officer, reason
  OFFER_ACCEPTED --> WITHDRAWN : loan officer, reason
  AUTO_DECLINED --> [*]
  DECLINED --> [*]
  WITHDRAWN --> [*]
  DISBURSED --> [*]

  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class INFO_REQUESTED,WITHDRAWN deferred
```

Dotted states are designed but Deferred in the MVP (G-22). Withdrawal is drawn from three statuses for readability; the design allows it from every status before BOOKING_PENDING_CHECK.

| Move | Actor | Guard | PRD | MVP |
|---|---|---|---|---|
| capture, submit | loan officer | product limits; three consents; one open application per applicant and product; idempotency key | INT-005–007, CMP-001 | In scope; capture and submit in one request (A-29) |
| SUBMITTED → outcome | system | knockouts, score, bands, triggers (§7); decision record in the same transaction | DEC-*, AIS-004 | In scope. The PRD's "checks" stage happens inside this one request (G-10) |
| REFERRED ⇄ INFO_REQUESTED | loan officer; borrower answers | request recorded; answer recorded | WF-007, F2 | Deferred: the mechanics' review needs no borrower exchange |
| REFERRED → RECOMMENDED | loan officer | approve, decline or counter-offer; reason code and note when the decision or terms differ from the automated recommendation | AIS-011, PRD 7.4 | In scope (cap. 4) |
| RECOMMENDED → APPROVED | approver | approver id ≠ recommender id, compared in the transaction; the amount being approved and the grade within the approver's authority, else refused with `AUTHORITY_EXCEEDED`; the authority applied is stored | WF-004, WF-005, CMP-011 | In scope (cap. 1, 4). Escalation to committee Deferred (A-16) |
| RECOMMENDED → DECLINED or back to REFERRED | approver | reason | PRD 7.4 | In scope |
| → OFFER_ACCEPTED | loan officer for the borrower | offer figures from a core quote; simulated e-signature; disclosure acknowledged (Deferred) | WF-009, DOC-005, CMP-002, SS-002 | In scope except disclosure (G-2); acceptance by staff is MVP-only (A-15) |
| → BOOKING_PENDING_CHECK | loan operations | pre-booking checklist: approved, accepted, signed; idempotency key created and stored | BKG-001, BKG-004 | In scope |
| → BOOKED | loan operations supervisor | checker id ≠ maker id in the transaction; AML re-screen (Deferred); core creates account and schedule with the stored key; figures equal the offer | WF-005, BKG-002, BKG-004, CMP-005 | In scope except the re-screen (G-3) |
| → BOOKING_FAILED | system | cause stored: unavailable (retry is safe) or rejected (retry will not help) | BKG-005 | In scope (cap. 6) |
| BOOKING_FAILED → BOOKED | loan operations | cause is unavailable; same key and same request; the earlier check stands because the request is unchanged | BKG-004, BKG-005 | In scope (G-11) |
| BOOKED → DISBURSED | system, under the supervisor's booking check | disbursement key; one per account; amount net or gross (G-4) | BKG-003, WF-005 | In scope (G-5) |
| → WITHDRAWN | loan officer | reason; only before booking | WF-012 | Deferred: not required by the mechanics |
| offer rejection, offer expiry | borrower, system | — | WF-009, WF-012 | Deferred: no borrower channel; expiry needs a clock |

Refusals: a move not in the table → 409 `INVALID_STATUS_TRANSITION`; a wrong actor → 403 `ROLE_NOT_ALLOWED`; a stale version → 409 `CONCURRENT_UPDATE`. A refusal writes no history.

One checker approval covers booking and disbursement: the supervisor checks one request that books the account and pays it out. That satisfies the PRD's rule that a supervisor checks bookings and disbursements (section 4, WF-005) without a second check on a payment whose amount the checked booking already fixes.

**MVP scope:** personal loan only, so collateral, committee and documentation stages are Deferred; the PRD's configurable stages per product (WF-001) become one fixed machine (P1 partly deferred).

---

## 7. Decision pipeline

**Answers:** PRD §7.1 pipeline, LND-DEC-002, DEC-005, DEC-006, DEC-007, LND-AIS-001, AIS-003, AIS-004, LND-NFR-005, NFR-011; mechanics cap. 3, std. 3.

**Design:** gather data, then deterministic knockouts that nothing overrides, then a score, then bands and referral triggers. The engine is pure (no I/O), so the live decision and the replay run the same code. A missing input can refer a case, or decline it on the knockouts it can still evaluate; it never approves it.

```mermaid
flowchart LR
  IN["Application inputs<br/>amount, tenor, incomes, age"]
  SV["Service results<br/>bureau, KYC/AML, Simulated"]
  KO{"Knockouts<br/>age, sanctions, existing default"}
  SC["Scorecard version<br/>points, grade"]
  BD{"Bands and triggers<br/>score band, above auto limit,<br/>thin file, DTI, income mismatch,<br/>service unavailable, identity not verified"}
  AA["AUTO_APPROVED<br/>with recommended terms"]
  RF["REFERRED<br/>with reason codes"]
  AD["AUTO_DECLINED<br/>with reason codes"]
  DR[("Decision record<br/>inputs, results, versions, outcome")]

  IN --> KO
  SV --> KO
  KO -->|"any fails"| AD
  KO -->|"all pass or not evaluable"| SC
  SC -->|"below refer band"| AD
  SC --> BD
  SV -->|"bureau unavailable: no score"| BD
  BD -->|"no trigger"| AA
  BD -->|"any trigger"| RF
  AA --> DR
  RF --> DR
  AD --> DR
```

| Element | Design | MVP |
|---|---|---|
| Model | Cold-start scorecard plus rules (AIS-004) | Scorecard v1, our own points (A-25); no trained model (mechanics) |
| Outputs | Score, grade, reasons, recommended terms (AIS-001) | No probability of default |
| Reason codes | Staff wording, plus borrower-safe wording for declines (DEC-007) | Staff wording only; borrower wording Deferred (no borrower channel) |
| Recommended terms | Lower of the request and the income-supported amount (A-27) | In scope; what an auto-approved offer carries when they differ is G-12 |
| Reproducibility | Stored inputs, service results, rule set, scorecard and engine versions; replay | In scope (NFR-011) |
| Kill switch, shadow mode, model registry, test harness | PRD 7.5, AIS-007/008, DEC-004 | Deferred (mechanics: no production ML model, not the whole platform) |

---

## 8. Sequence flows

**Answers:** PRD flows F1 and F2, LND-BKG-002–005, LND-NFR-005, LND-IH-003, P2; mechanics cap. 3–6, deliverable 4 (F1, F2, one failure or retry).

Participants marked "Simulated" stand in for external systems. Calls pass through the staff console's server, left out to keep the diagrams short.

### 8a. F1: Maria Santos, auto-approved

```mermaid
sequenceDiagram
  autonumber
  actor LO as Loan officer
  actor OPS as Loan operations
  actor SUP as Supervisor
  participant API as Lending API
  participant KYC as KYC/AML, Simulated
  participant CB as Credit bureau, Simulated
  participant ES as E-signature, Simulated
  participant CORE as Core banking, Simulated
  participant DIS as Disbursement, Simulated
  participant DB as Lending database

  LO->>API: Submit Maria Santos, 150000.00 over 24 months, three consents, key K
  par Outside any transaction, each with a deadline
    API->>KYC: screen
    KYC-->>API: identity verified, no sanctions match
  and
    API->>CB: get report
    CB-->>API: full file
  end
  API->>API: Knockouts pass, score 742 grade A, no trigger
  API->>DB: One transaction: application, consents, decision record, AUTO_APPROVED, history
  API->>CORE: quote 150000.00, 24 months, grade A rate, fee rate
  CORE-->>API: instalments, total of payments, fee
  API-->>LO: Auto-approved, offer with quoted figures
  LO->>API: Record acceptance and signature, after a confirmation
  API->>ES: sign
  ES-->>API: signature reference
  API->>DB: OFFER_ACCEPTED with offer figures, history
  OPS->>API: Submit booking, after a confirmation
  API->>DB: BOOKING_PENDING_CHECK, maker and key B stored
  SUP->>API: Check booking, after a confirmation
  API->>API: Checker is not the maker
  API->>CORE: create loan account with key B
  CORE-->>API: account number and schedule, equal to the quote
  API->>DB: BOOKED, account reference, history
  API->>DIS: disburse with key D
  DIS-->>API: disbursement reference
  API->>DB: DISBURSED, history
```

### 8b. F2: Joel Reyes, referred, counter-offer, approved, booked

```mermaid
sequenceDiagram
  autonumber
  actor LO as Loan officer Paolo Tan
  actor AP as Approver Rina Aquino
  actor OPS as Loan operations Marco Bautista
  actor SUP as Supervisor Ella Reyes
  participant API as Lending API
  participant DB as Lending database
  participant CORE as Core banking, Simulated
  participant DIS as Disbursement, Simulated

  LO->>API: Submit Joel Reyes, 200000.00 over 24 months
  API->>DB: REFERRED: score 612 grade C, REF_THIN_FILE, REF_SCORE_BAND, recommended 160000.00 over 24
  opt Deferred in the MVP
    LO->>API: Request three months of bank statements
  end
  LO->>API: Recommend counter-offer 120000.00 over 36, reason code and note
  API->>DB: RECOMMENDED, recommender id, history
  AP->>API: Approve, after a confirmation showing the quoted instalment
  API->>API: Approver is not the recommender, 120000.00 and grade C within 1000000.00 for A to C
  API->>DB: APPROVED, authority applied stored, history
  API->>CORE: quote 120000.00, 36 months, 1.6000 percent, fee 2.0000 percent
  CORE-->>API: 35 x 5253.33 and 1 x 5253.45, interest 69120.00, fee 2400.00
  LO->>API: Record acceptance of the counter-offer and simulated signature
  API->>DB: OFFER_ACCEPTED with the quoted figures, history
  OPS->>API: Submit booking
  API->>DB: BOOKING_PENDING_CHECK, maker, key B
  SUP->>API: Check booking
  API->>API: Checker is not the maker, version matches
  API->>CORE: create loan account with key B, external reference = application
  CORE-->>API: account number, schedule equal to the quote
  API->>DB: BOOKED, history
  API->>DIS: disburse with key D, amount net or gross (G-4)
  DIS-->>API: disbursement reference
  API->>DB: DISBURSED, history
```

### 8c. Booking: the core commits, the answer times out, a safe retry

```mermaid
sequenceDiagram
  autonumber
  actor SUP as Supervisor
  actor OPS as Loan operations
  participant API as Lending API
  participant DB as Lending database
  participant CORE as Core banking, Simulated

  Note over API,CORE: Core fault switch set to timeout after commit
  SUP->>API: Check booking for a case in BOOKING_PENDING_CHECK
  API->>CORE: create loan account with key B and a deadline
  CORE->>CORE: Commit account, schedule and key ledger row in one transaction
  Note over CORE: Then never answers
  API--xCORE: Deadline passes, call aborted
  API->>DB: BOOKING_FAILED, cause unavailable, history
  API-->>SUP: Booking not confirmed by the core. A retry with the same key is safe.
  Note over API,CORE: Fault switch back to normal
  OPS->>API: Retry booking
  API->>CORE: create loan account with the same key B and the same request
  CORE->>CORE: Key found with the same fingerprint, nothing new stored
  CORE-->>API: The same account and schedule
  API->>DB: BOOKED, account reference, history
  opt A request with a new key for the same application
    API->>CORE: create loan account with key B2
    CORE-->>API: ALREADY_BOOKED, existing account number
  end
```

Two independent protections: the core's key ledger replays the first result, and the unique external reference refuses a second account for the same application.

### 8d. Credit bureau outage routes to referral

```mermaid
sequenceDiagram
  autonumber
  actor LO as Loan officer
  participant API as Lending API
  participant KYC as KYC/AML, Simulated
  participant CB as Credit bureau, Simulated
  participant DB as Lending database

  Note over API,CB: Bureau fault switch set to outage
  LO->>API: Submit Maria Santos
  par
    API->>KYC: screen
    KYC-->>API: identity verified, no match
  and
    API->>CB: get report
    CB-->>API: unavailable, outage
  end
  API->>API: No score. Age and sanctions pass, existing default not evaluated
  API->>API: REF_BUREAU_UNAVAILABLE, outcome REFERRED, never approved
  API->>DB: Decision record stores the bureau as unavailable, outage, simulated
  API-->>LO: Referred: credit bureau unavailable, routed to manual review
  alt Applicant on the simulated sanctions list
    API->>DB: AUTO_DECLINED, KO_SANCTIONS, decided on the data available
  else Bureau in timeout mode
    API->>API: Deadline aborts the call, cause timeout, same referral
  end
```

A case is decided once. When the bureau returns, a person reviews the referred case with the outage visible in its record.

---

## 9. Security boundaries

**Answers:** LND-PLT-001, LND-NFR-008, NFR-009, LND-WF-005, LND-CMP-010, CMP-011, P3; mechanics cap. 1, std. 1, std. 5, std. 6; AGENTS.md non-negotiables; ADR-002.

**Design:** four trust zones. The browser holds no readable token. The console server only forwards. The API decides everything. The database refuses what the API should never do, even if the API is wrong.

```mermaid
flowchart LR
  subgraph Z1["Zone 1 - Browser, untrusted"]
    U["Staff user"]
  end
  subgraph Z2["Zone 2 - Console server"]
    S1["httpOnly SameSite=Lax cookie holds the JWT"]
    S2["Server Actions: Origin must match host"]
  end
  subgraph Z3["Zone 3 - API"]
    G1["Authentication: verify JWT, re-read user and role"]
    G2["Access guard: console and role per endpoint, deny by default"]
    G3["Service policy: case views, transition table, guards"]
    G4["Simulated adapters behind ports"]
  end
  subgraph Z4["Zone 4 - Database"]
    D1["CHECKs, unique and partial unique indexes"]
    D2["Append-only and write-guard triggers"]
    D3["API login: no DDL, no DELETE or TRUNCATE"]
  end
  U -->|"form posts, page loads"| S1
  S1 -->|"Authorization: Bearer"| G1
  G1 --> G2
  G2 --> G3
  G3 -->|"port calls with deadline"| G4
  G3 -->|"one transaction per move"| D1
  D1 --- D2
  D2 --- D3
```

| Control | UI | Console server | API guard | Service policy | Database | MVP |
|---|---|---|---|---|---|---|
| Token unreadable by scripts; CSRF | | httpOnly cookie; Origin check on Server Actions | bearer only, no CORS | | | In scope |
| Authentication, expiry, deactivation, role change | messages | | 401 codes; user re-read every request | | | In scope; MFA, SSO Deferred |
| Role and console per endpoint | mirrors only | | 403 `ROLE_NOT_ALLOWED`; start-up audit of every route | | | In scope |
| Case visibility | not-allowed view | | | case views by role and status (A-28, G-25) | | In scope |
| Only listed moves by the named actor | | | | transition table | closed status set; insert only as DRAFT; version steps by one | In scope |
| Concurrent actions on a case | stale-page message | | | version compare → `CONCURRENT_UPDATE` | conditional update | In scope |
| Idempotent submit, approve, book, disburse | button disabled while pending | key made server-side | key required | replay or `IDEMPOTENCY_KEY_REUSED` | unique keys; core key ledger | In scope |
| One open application | form alert | | | pre-check | partial unique index | In scope |
| Override reason | required field | | | guard on recommend | | In scope |
| Authority limit | approve state | | | guard; authority applied stored | authority rows | In scope |
| Maker-checker: recommender ≠ approver; booking maker ≠ checker | | | | user ids compared in the move's transaction | | In scope |
| One account per application; one disbursement per account; amount ≤ principal | | | | core adapter | `core_sim` unique keys and trigger | In scope (Simulated core) |
| Append-only history, consents, decision records, core records | | | | | triggers; INSERT-only grants | In scope |
| Immutable configuration versions | | | | | triggers; SELECT-only grants | In scope |
| Confirmation before approve, decline, book, disburse | dialog | | | | | In scope (UI only by design) |
| Fault switches | admin console | | tenant administrator only | | | In scope (A-19) |
| Secrets and personal data out of logs | | no secrets on consoles | 4xx not logged; request id | | | In scope |
| AML re-screen before disbursement | | | | guard on the booking check | | Deferred (G-3) |
| Audit of sign-ins, configuration and data access | | | | | | Deferred (G-27) |
| Lending cannot read `core_sim` | | | | code boundary | same login today | MVP-only (G-16) |

Known limits: a token lives until it expires (at most 60 minutes); throttle and fault state are in memory, so one API instance; the owner login can still TRUNCATE.

---

## 10. Deployment

**Answers:** LND-NFR-001, NFR-006, NFR-007, NFR-008, NFR-015; PRD §14 hosting decision; mechanics deliverable 1 and "no production-grade infrastructure"; A-21.

**Design, MVP:** one Docker Compose command from a clean clone. Start order: database healthy → `prepare-database` exits 0 → API healthy → consoles. Ports bound to 127.0.0.1. No dev environment is provided, so the video, the judges and Demo Day use this run (A-21, MVP-only). CI runs lint, typecheck, tests and build against a Postgres container, plus a secrets scan.

**PRD target** (Deferred: the mechanics exclude production infrastructure):

```mermaid
flowchart LR
  CH["Bank channels and staff workspace"]
  subgraph DEP["One dedicated deployment per bank, in its required region"]
    EDGE["TLS 1.2+ entry point"]
    SVC["Lending services, containerised, scale out"]
    HUB["Integration hub with a secrets vault"]
    DATA[("Database, encrypted at rest,<br/>RPO 15 min, RTO 4 h")]
    OBS["Central logs, metrics, tracing, alerts"]
  end
  CORE["WhiteBank core and backoffice"]
  PROV["Licensed providers per bank"]
  CH --> EDGE
  EDGE --> SVC
  SVC --> DATA
  SVC --> HUB
  HUB --> PROV
  HUB --> CORE
  SVC -.-> OBS

  classDef deferred fill:#ffffff,stroke:#999999,stroke-dasharray:2 4,color:#666666
  class CH,EDGE,SVC,HUB,DATA,OBS,CORE,PROV deferred
```

Carries over unchanged: the images, the API as the only rule enforcer, tenant ids, ports. Must change before any exposure: TLS and secure cookies, a real `JWT_SECRET` from a vault, shared throttle and fault state before a second API instance, a trusted client address for the sign-in limit, backups.

---

## 11. Non-functional targets

**Answers:** LND-NFR-001…016, LND-AIS-001; mechanics std. 1–9 where they overlap.

| PRD ID | Target (paraphrased) | Verdict | How, or why not |
|---|---|---|---|
| LND-NFR-001 | 99.9% availability | Deferred | One local instance; mechanics exclude production infrastructure. |
| LND-NFR-002 | API p95 under 500 ms | Deferred | Not measured. |
| LND-NFR-003 | Automated decision under 60 s p95 | Scaled down | Synchronous within the submit request; bureau and KYC/AML in parallel, 3 s deadline each (max 10 s). Not load-tested (G-10). |
| LND-NFR-004 | 10,000 applications a day, 500 staff | Deferred | One instance; in-memory throttle and faults. |
| LND-NFR-005 | No lost applications; outages degrade to referral | Met in part | Submit is one transaction; outage or timeout refers; booking retries safely by key. No high availability. |
| LND-NFR-006 | RPO 15 min, RTO 4 h | Deferred | Local volume, no backups. |
| LND-NFR-007 | Tenant id on every record | Met | Every lending and core row. Multi-tenant isolation is phase 2. |
| LND-NFR-008 | Encryption and vault | Deferred | Loopback HTTP; synthetic data only. |
| LND-NFR-009 | RBAC and ABAC; MFA | Met in part | Role per endpoint, case views by status, authority by amount and grade. No branch or product attributes, no MFA. |
| LND-NFR-010 | Pen test, scanning, ASVS | Scaled down | Security review on sensitive changes; secrets scan in CI. |
| LND-NFR-011 | Reproducible decisions | Met | §7: stored inputs and versions, replay. |
| LND-NFR-012 | Logs, metrics, tracing | Scaled down | Request id on every response and in error logs. No metrics or tracing. |
| LND-NFR-013 | WCAG 2.1 AA borrower journeys | Scaled down | No borrower journey; staff screens labelled and usable at 360 px; not audited. |
| LND-NFR-014 | Multi-language and currency | Deferred | PHP, en-PH and Asia/Manila only. |
| LND-NFR-015 | Containerised, cloud-ready | Met in part | Dockerfiles and Compose; no cloud target. |
| LND-NFR-016 | API-first, modular | Met in part | REST with OpenAPI docs outside production; modules and ports; one deployable API. |
| LND-AIS-001 | Scoring outputs in 2 s p95 | Scaled down | In-process scorecard; no probability of default; not timed. |

---

## 12. Integration hub vs ports and simulated adapters

**Answers:** LND-IH-001…009, PRD §9.5; mechanics std. 8, std. 9, and the rule against any real provider, trial or sandbox.

```mermaid
flowchart LR
  subgraph PRDV["PRD target - integration hub"]
    H1["Standard contract per service category"]
    H2["Per-tenant providers, credentials in a vault"]
    H3["Timeouts, retries with backoff, breakers, fallback"]
    H4["Raw call log, masked"]
    H5["Caching and cost tracking"]
    H6["Provider mode: simulated, sandbox, live"]
    H7["Conformance suite per category"]
  end
  subgraph MVPV["MVP - port, simulated adapter, fault switch"]
    M1["Port interface per service"]
    M2["Simulated adapter, deterministic per applicant"]
    M3["Caller deadline; outage refers; retry by same key"]
    M4["Service results stored in the decision record"]
    M5["Fault switch per service"]
    M6["Port type tests and adapter tests"]
  end
  H1 -->|"same idea"| M1
  H6 -->|"simulated only"| M2
  H3 -->|"deadline and fallback, no automatic retry"| M3
  H4 -->|"results, not raw calls"| M4
  H7 -->|"per adapter, not reusable"| M6
  M2 --> M5
```

| PRD ID | MVP design | Mark |
|---|---|---|
| LND-IH-001 | One port per service; lending imports ports, never adapters | In scope |
| LND-IH-002 | No credentials exist | Deferred (mechanics: no third-party accounts) |
| LND-IH-003 | Deadline, fallback to referral, safe manual retry by key; no automatic retry or breaker | Partial |
| LND-IH-004 | Results in the decision record; no raw log | Partial |
| LND-IH-005, IH-006 | none | Deferred (deterministic, free simulations) |
| LND-IH-007 | Deterministic per seeded applicant; outage, timeout, timeout after commit; no malformed replies or delays | Partial |
| LND-IH-008 | Simulated is the only mode; labelled in API, UI and records | Partial |
| LND-IH-009 | Port type tests and adapter tests; not a reusable suite | Partial |

Where the PRD and the mechanics disagree, the mechanics win: PRD §9.5 suggests real screening against public sanctions lists and the WhiteBank core sandbox; both are simulated here.

---

## 13. Delivery view

The only place in this file that names tickets and branches. "Main" is `main` at 5a22ca7. "Branch 2-3" is `feat/AIM-2-3-application-and-decision` (committed, its change archived on the branch, not merged). "Branch 7-8 core" is `feat/AIM-7-8-independent-core` (uncommitted worktree; the migration, adapter e2e tests and final checks are still open in its tasks).

| Component or capability (section) | Item | State |
|---|---|---|
| Compose stack, `prepare-database`, loopback ports, limited DB login (§3, §10) | AIM-1 | Built (main) |
| Staff sign-in, sessions, roles per endpoint, route audit, console landing pages (§9) | AIM-1 | Built (main) |
| Seed: tenant, six staff, authorities, applicants, product v1, rule set v1; immutable versions (§5) | AIM-1 | Built (main) |
| Money helper, problem details, request ids (§5, §9) | AIM-1 | Built (main) |
| CI: lint, typecheck, test, build, secrets scan (§10) | AIM-1 | Built (main) |
| Capture, consents, idempotent submit, duplicate rule, case list and page, case views (§6, §9) | AIM-2 | In progress (branch 2-3) |
| Status set, transition table, version check, append-only history (§6) | AIM-2 | In progress (branch 2-3) |
| Decision engine, scorecard v1, decision record, replay (§7) | AIM-3 | In progress (branch 2-3) |
| `CreditBureauPort`, `KycAmlPort`, simulated adapters, fault switch from config (§4, §12) | AIM-3 | In progress (branch 2-3) |
| Recommendation with override reason (§6) | AIM-4 | Planned |
| Approval within authority, recommender ≠ approver, return, decline (§6) | AIM-5 | Planned |
| Offer acceptance and simulated e-signature; `ESignaturePort` (§4, §6) | AIM-6 | Planned |
| Core quote on `CoreBankingPort` (§4, §8) | none | Not in any item (G-1) |
| Schedule calculation, `CoreBankingPort` create and find, `core_sim`, key ledger, timeout after commit (§4, §5, §8c) | AIM-7 | In progress (branch 7-8 core) |
| `DisbursementPort`, simulated disbursement (§4) | AIM-8 | In progress (branch 7-8 core) |
| Booking maker-checker, keys, BOOKING_FAILED, account reference, records-agree check (§6, §8) | AIM-7, AIM-8 (slice 4b) | Planned |
| Payout under the booking check (§6) | AIM-8 (slice 4b) | Planned; trigger still open (G-5) |
| Admin fault switch, booking exception view, failure demo (§2, §8c, §8d) | AIM-9 | Planned |
| Browser journeys F1, F2, failure (§8) | AIM-10 | Planned |
| Disclosure from the core quote (§6) | AIM-11 (Should) | Planned, not required |
| Audit log view beyond case history (§9) | AIM-12 (Should) | Planned, not required |
| Request information and statement analysis (§6) | AIM-14 (Should) | Planned, not required |
| Withdraw (§6) | AIM-15 (Should) | Planned, not required |
| AML re-screen before disbursement (§6, §9) | AIM-18 (Could) | Planned, not required |

---

## 14. Gaps and open decisions

Kinds:
- **Delivery vs design**: a spec, ticket or open change differs from this design. Fix: change the spec or ticket, or record the deviation.
- **Materials conflict**: the mechanics, PRD, prototype, AGENTS.md or an ADR disagree. Fix: record which wins.
- **Undecided**: no document decides it. Fix: a decision or an ADR.
- **Delivery only**: a housekeeping issue inside delivery; the design is unaffected.

| # | Topic | Kind | What differs or is missing | Recommendation |
|---|---|---|---|---|
| G-1 | Core quote | Delivery vs design | P2 and PRD §9.3 make the core quote the source of offer figures (§4, §8). `CoreBankingPort` on branch 7-8 core has only create and find, and no item adds a quote. | ADR-004 (quotes come from the core); then add `quote` to the 4a spec or to AIM-6's, reusing the schedule function |
| G-2 | Disclosure statement | Delivery vs design | The design puts disclosure before acceptance (CMP-002, SS-002, BKG-001). The backlog keeps it Should and the mechanics don't require it. Depends on G-1. | Decision exists (2026-11-27); state it as a limitation in the design notes |
| G-3 | AML re-screen before disbursement | Delivery vs design | The design puts it in the booking check (CMP-005). Delivery screens at onboarding only; AIM-18 is Could; AIM-3 lists CMP-005 as covered. | Change AIM-3's PRD line to "onboarding only"; AIM-18 keeps the re-screen |
| G-4 | Net or gross disbursement | Undecided | A-2 is open. The core pays any amount up to principal. The figure affects the disclosure and the agreement check. | Decide before slice 4b; record in ADR-003 |
| G-5 | Disbursement trigger and checker | Delivery vs design | The design has the supervisor's one check cover booking and payout, with the system paying out (§6). Delivery leaves the trigger open (A-18). | ADR-003; update AIM-8's story |
| G-6 | ADR-001 R4 edited in place | Materials conflict | Branch 7-8 core rewrites R4 of an accepted ADR (interest rounded half-up before the total). The rule is sound. | Product owner confirms; better as a dated amendment section in ADR-001 |
| G-7 | Shared files across two branches | Delivery only | Both branches add `service-unavailable.error.ts` and the fault-switch files. Checked 2026-11-28: the error file differs by a comment and a wider service list; `simulated-fault.ts` is identical; `simulated-service-faults.ts` is a superset without the source comment its design promises. One fault-switch instance is needed after merge. | The second merge runs the 4a design's D1 checklist; add the missing comment |
| G-8 | Fault-mode spec contradiction | Delivery only | Slice 2's simulated-services spec allows three modes; core banking adds timeout after commit. | MODIFIED delta in the 4a change before it is archived |
| G-9 | Two consoles vs one shell | Materials conflict | PRD 5.1 puts configuration inside the staff shell. AGENTS.md and the Port Kit name a separate admin app. The admin console has no feature until the fault switch lands. | Record that AGENTS.md wins; say so in the design notes |
| G-10 | Synchronous checks | Materials conflict | The PRD implies orchestrated checks with progress, retries and breakers (journey, NFR-003, IH-003). The design decides inside the submit request with deadlines. | Record the trade-off in decisions.md (an ADR if the panel should see it); revisit with real providers |
| G-11 | BOOKING_FAILED meaning and retry actor | Delivery vs design | Design: one BOOKING_FAILED with a stored cause; only an unavailable cause is retried, by loan operations, with the same key (§6). Slice 2's planned table has the supervisor retrying; the 4a design sends rejections to BOOKING_FAILED and unavailability to "an exception"; AIM-9's story has loan operations. | ADR-003; align slice 2's planned table and AIM-9's story |
| G-12 | Offer terms when auto-approved | Undecided | Recommended terms can be lower than the request on an auto-approved case. Nothing says what the offer carries. | Decide in slice 3: refer when they differ (recommended), or offer the recommended terms |
| G-13 | Amount checked against authority | Delivery vs design | Design: the amount being approved (§6). A-16 doesn't say which amount. | Write into AIM-5's spec |
| G-14 | Booking concurrency and deadline | Undecided | The maker creates the key, so two concurrent checks send the same key and the core replays. Version check vs a row lock across the core call is not chosen; the core call needs an explicit deadline (the port's signal is optional). | ADR-003 |
| G-15 | ADR-002 still Proposed | Delivery only | Sign-in is merged and in force. | Mark ADR-002 Accepted |
| G-16 | Core in the same database and login | Materials conflict | P2 treats the core as a separate system. The MVP keeps `core_sim` in the same database and login, and its entities in `apps/api`, a layout AGENTS.md doesn't foresee. | Record as MVP-only; add a lint or review rule that lending modules never import core entities |
| G-17 | Override second approval | Materials conflict | PRD 7.4 and the prototype want a second approver above a threshold; A-17 drops it because the approver already checks every referred case. | Decided (A-17); list as a deferral |
| G-18 | Straight-through booking | Materials conflict | PRD F1 allows booking without staff where the bank allows; the design always maker-checks booking. | Decided; list as a deferral |
| G-19 | Dev environment | Materials conflict | The mechanics expect deployment to a provided dev environment; none was provided. | Decided (A-21); state it plainly in the README and notes |
| G-20 | Assumption numbering | Delivery only | A-numbers overlap across documents; branch 7-8 core uses 4a-1…4a-5. | AIM-21 assigns final numbers |
| G-21 | Records-agree check | Delivery vs design | The design compares the offer figures, the decision record, the core account and schedule, and the disbursement on the case (§5, §8). No item names it. | Add it to AIM-8's Proves line and the 4b spec |
| G-22 | Statuses missing from the closed set | Delivery vs design | The design has WITHDRAWN (WF-012) and INFO_REQUESTED (WF-007). The delivered status set has neither; offer rejection and expiry are deferred. | Add each by migration when AIM-14 or AIM-15 is taken; until then record them as deferred |
| G-23 | Authority applied is not stored | Delivery vs design | Authority rows can change. The design stores the limit and grades used with each approval (§5), so an approval can be explained later. No spec has it. | Add to AIM-5's spec |
| G-24 | Disbursement destination | Delivery vs design | BKG-003 pays to the borrower's account or a third party. The disbursement port pays "against the loan account" with no destination. | Record an assumption (paid to the borrower's account on file, simulated) or add a destination reference to the port |
| G-25 | Case visibility stricter than the PRD | Materials conflict | PRD 4.2 lets approvers view intake and loan operations view case review; delivery shows each role only the stages it acts on (A-28). The mechanics only say users can't view cases outside their role. | Record A-28 as the decision; mention it in the design notes |
| G-26 | Core product and servicing parameters | Materials conflict | P2 and PC-001 keep servicing parameters in the core product catalogue, referenced by lending. The MVP sends rate and fee rate on each call, and the add-on method is fixed in the simulated core. | Record as MVP-only |
| G-27 | Audit beyond case history | Delivery vs design | PLT-004 and CMP-010 cover all user, system, configuration and data-access actions. The MVP keeps per-case history only; sign-ins and reads are not recorded. | Record as a limitation; AIM-12 if time allows |

## 15. Recommended ADRs and backlog changes

| Proposal | Covers | Before |
|---|---|---|
| ADR-003 Booking and disbursement: key created by the maker; one check covers booking and payout; BOOKING_FAILED with a cause and who retries; core deadline; version vs row lock; net or gross | G-4, G-5, G-11, G-14 | Proposing slice 4b |
| ADR-004 Quotes come from the core: `CoreBankingPort.quote` reuses the schedule function; offer figures stored and compared at booking | G-1, G-2, G-21 | Proposing slice 3 |
| ADR-001: move the R4 change into a dated amendment section | G-6 | Merging branch 7-8 core |
| ADR-002: mark Accepted | G-15 | Now |
| decisions.md: synchronous decisioning with deadlines; two consoles over one shell; A-28 visibility; core in one database | G-9, G-10, G-16, G-25, G-26 | Design notes |
| 4a change: MODIFIED delta to `simulated-services`; source comment on the fault-switch copy | G-7, G-8 | Archiving the 4a change |
| AIM-3: PRD line says onboarding screening only | G-3 | Next backlog edit |
| AIM-5 spec: authority checked on the amount being approved; authority applied stored | G-13, G-23 | Proposing slice 3 |
| AIM-6 spec: offer figures from the core quote; what an auto-approved offer carries | G-1, G-12 | Proposing slice 3 |
| AIM-8: payout under the booking check; records-agree check; destination assumption | G-5, G-21, G-24 | Proposing slice 4b |
| AIM-9: retry actor and cause rule as ADR-003 decides | G-11 | Proposing AIM-9 |
