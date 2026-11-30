# Architecture: Components, ports and integrations

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 4. Components and ports

**Answers:** LND-IH-001, IH-007, LND-NFR-016, P2; mechanics std. 9 (each simulated service behind its own interface, with an outage and timeout trigger), std. 1.

**Design:** lending modules depend on port interfaces only. Adapters implement ports; a real provider would replace an adapter without touching workflow or decision code.

```mermaid
flowchart TB
  subgraph APP["apps/api"]
    CTRL["Controllers: sign-in, cases, decision replay,<br/>recommend, approve, accept, book, faults,<br/>admin reads"]
    ADS["Adapters: credit bureau, KYC/AML, e-signature,<br/>core banking with schedule, disbursement<br/>all Simulated"]
    FS["Fault switch per service<br/>normal, outage, timeout, timeout after commit"]
  end
  subgraph BASE["packages/base - lending modules"]
    M1["Identity and access: staff, sessions, tenancy"]
    M2["Applications: capture, consents, duplicates,<br/>case views, case list a page at a time"]
    M3["Lifecycle: transition table, guards, case history"]
    M4["Decisioning: pure engine, service caller, decision records, replay"]
    M5["Review and approval: recommendation, override reason, authority"]
    M6["Offer: core quote, acceptance, e-signature, disclosure"]
    M7["Booking and disbursement: maker-checker, keys, retries, agreement check"]
    CFG["Configuration versions: product, rule set, scorecard, authorities"]
    M8["Admin reads: staff list and credit policy in force,<br/>read only, whitelisted fields"]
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
  M8 -->|"read"| M1
  M8 -->|"read newest versions"| CFG
  ADS -.->|"implement"| PORTS
  ADS --> FS
  BASE --> CORE

  classDef sim fill:#e8eefc,stroke:#435289,stroke-dasharray:5 3,color:#1e1e29
  class ADS,FS sim
```

Two module notes:
- **M2 case views.** The case list is read a page at a time: a keyset on `created_at DESC, id DESC`, where the cursor is the id of the last case on the page, checked against the caller's tenant and compared inside SQL. The next page goes in a `Link` header; the body stays the same array of summaries. With no `limit` or `cursor` the list returns up to 200, as before. Booking exceptions are filtered after the read, so they are scanned in batches and paged by the `Link`, not by the page length. The case page itself is one read; its tabs choose what to show (§7).
- **M8 admin reads.** The tenant administrator's read-only view of the staff list (with each approver's authority) and the product, rule set and scorecard in force (the newest versions, which a new decision would use). It selects named columns only and maps through whitelists, so no password hash or tenant id can leave it (§9). It writes nothing; editing users or policy is Deferred.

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
