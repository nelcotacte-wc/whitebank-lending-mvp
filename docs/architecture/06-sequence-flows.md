# Architecture: Sequence flows

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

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

### 8d. Credit bureau outage routes to referral, then a re-check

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
  Note over API,CB: Bureau fault switch back to normal
  LO->>API: Re-check credit bureau, from version 3, idempotency key, after a confirmation
  API->>API: REFERRED, version matches, current decision has the bureau unavailable
  API->>CB: get report, no lock held
  alt Bureau answers
    CB-->>API: report, simulated
    API->>API: Decide again on the stored inputs, KYC/AML result and versions
    API->>DB: Lock case, check again, append re-check record, version 4, no history
    API-->>LO: Still Referred. Re-check result; approvable if the newest record meets S3-1
  else Still down
    CB-->>API: unavailable
    API-->>LO: 503, nothing changed, try again when it is back
  end
```

The automated decision is made once and never changed. When the bureau returns, the loan officer re-checks it: only the bureau is called, and a new decision record of kind re-check is appended and becomes the current decision. The case stays REFERRED and keeps the outage visible in its earlier record. A person then reviews it as any referral: approve or counter-offer only if the newest record has a grade, a verified identity and a completed screening (S3-1), and only a decline if the re-check found one. KYC/AML outages are re-checked the same way; with both down, each is re-checked on its own.
