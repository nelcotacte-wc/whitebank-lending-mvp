# Architecture: Data ownership and entities

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 5. Data ownership and main entities

**Answers:** PRD §10 data model and its ownership rule, P2, LND-NFR-007, LND-NFR-011, LND-WF-011, LND-CMP-010; mechanics cap. 5 (records agree), std. 2 (exact money), std. 3, std. 4.

**Design:** the application is the central entity. Lending owns origination records; the core owns accounts, schedules and payments, and lending keeps only references to them. Every row carries a tenant id. Decision records and history are append-only.

A case has one automated decision record, made at submit, and then at most one re-check record per service the automated decision found unavailable, in one line: each re-check supersedes the newest record before it. The **current decision** is the newest record. Every reader, in the API and in the database guards, takes the score, grade, reasons, recommended terms and approvability from it; the automated record stays as it was.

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
  Application ||--o{ DecisionRecord : "one automated, then re-checks; newest is current"
  DecisionRecord |o--o| DecisionRecord : "re-check supersedes"
  Application ||--o{ Recommendation : "loan officer"
  Application ||--o{ ApprovalDecision : "approver"
  Application ||--o| Offer : "terms quoted by core"
  Application ||--o| BookingRequest : "maker and checker"
  BookingRequest ||--o| LoanReference : "core account number"
  BookingRequest ||--o| DisbursementReference : "core payment reference"
  Application ||--|{ CaseEvent : "append-only history"

  DecisionRecord {
    text kind "automated or recheck"
    int sequence "1 for automated, then +1"
    uuid supersedes_id "re-check only, unique"
    text rechecked_service "credit_bureau or kyc_aml"
    uuid requested_by "loan officer, with role"
    uuid idempotency_key "re-check only"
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
| DecisionRecord | Lending | In scope | `decision_records`: one automated record per application (partial unique index), then re-check records with kind, sequence, `supersedes_id`, `rechecked_service`, requester and role, and an idempotency key; unique `(application_id, sequence)` and `supersedes_id`; an insert guard ties a re-check to the record it supersedes (§9). No case history entry for a re-check (G-34) |
| Recommendation, ApprovalDecision, Offer | Lending | In scope | `recommendations`, `approval_decisions`, `offers`, plus `offer_acceptances` for the acceptance (§13; the entity is missing above, G-36) |
| BookingRequest | Lending | In scope | not delivered yet (§13) |
| LoanReference, DisbursementReference | Lending, pointing at the core | In scope | not delivered yet |
| CaseEvent | Lending | In scope (WF-011) | `case_events` |
| LoanAccount, ScheduleLine, Disbursement, ProcessedKey | Core | Simulated | `core_sim.*` |
| AuditEvent beyond case history, Document, Task, Collateral, CollectionCase, ModelVersion | Lending | Deferred (G-27; mechanics scope) | none |
| Core product catalogue, customer, settlement accounts | Core | Deferred: lending passes rate and fee rate per call (G-26) | none |

Money (ADR-001): `numeric(15,2)` amounts and `numeric(7,4)` percent rates; decimal strings in JSON; arithmetic through one decimal.js helper. Add-on interest rounded half-up to the centavo (ADR-001 amendment, 2026-11-28, R4); instalments half-up with the remainder on the last; the schedule must reconcile before it is stored.

**MVP scope:** both schemas share one database and one login (MVP-only, G-16); no foreign key crosses them, and the application id travels to the core as an opaque external reference.
