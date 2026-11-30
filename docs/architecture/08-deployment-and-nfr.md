# Architecture: Deployment and non-functional targets

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 10. Deployment

**Answers:** LND-NFR-001, NFR-006, NFR-007, NFR-008, NFR-015; PRD §14 hosting decision; mechanics deliverable 1 and "no production-grade infrastructure"; A-21.

**Design, MVP:** one Docker Compose command from a clean clone. Start order: database healthy → `prepare-database` exits 0 → API healthy (`/api/health`, which carries no version, ADR-005 R2) → consoles. Ports bound to 127.0.0.1. No dev environment is provided, so the video, the judges and Demo Day use this run (A-21, MVP-only). CI runs lint, typecheck, tests and build against a Postgres container, plus a secrets scan.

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

Carries over unchanged: the images, the API as the only rule enforcer, tenant ids, ports. Must change before any exposure: TLS and secure cookies, a real `JWT_SECRET` from a vault, shared throttle and fault state before a second API instance, a trusted client address for the sign-in limit, backups, and edge, proxy or log rules that match the parsed path (G-48).

---

## 11. Non-functional targets

**Answers:** LND-NFR-001…016, LND-AIS-001; mechanics std. 1–9 where they overlap.

| PRD ID | Target (paraphrased) | Verdict | How, or why not |
|---|---|---|---|
| LND-NFR-001 | 99.9% availability | Deferred | One local instance; mechanics exclude production infrastructure. |
| LND-NFR-002 | API p95 under 500 ms | Deferred | Not measured. |
| LND-NFR-003 | Automated decision under 60 s p95 | Scaled down | Synchronous within the submit request; bureau and KYC/AML in parallel, 3 s deadline each (max 10 s). Not load-tested (G-10). |
| LND-NFR-004 | 10,000 applications a day, 500 staff | Deferred | One instance; in-memory throttle and faults. The case list is read a page at a time with a keyset cursor, so a long queue stays reachable; the covering index for one ordered scan is deferred (G-57). |
| LND-NFR-005 | No lost applications; outages degrade to referral | Met in part | Submit is one transaction; outage or timeout refers; booking retries safely by key. No high availability. |
| LND-NFR-006 | RPO 15 min, RTO 4 h | Deferred | Local volume, no backups. |
| LND-NFR-007 | Tenant id on every record | Met | Every lending and core row. Multi-tenant isolation is phase 2. |
| LND-NFR-008 | Encryption and vault | Deferred | Loopback HTTP; synthetic data only. |
| LND-NFR-009 | RBAC and ABAC; MFA | Met in part | Role per endpoint, case views by status, authority by amount and grade. No branch or product attributes, no MFA. |
| LND-NFR-010 | Pen test, scanning, ASVS | Scaled down | Security review on sensitive changes; secrets scan in CI. |
| LND-NFR-011 | Reproducible decisions | Met | §7: stored inputs and versions, replay. |
| LND-NFR-012 | Logs, metrics, tracing | Scaled down | Request id on every response and in error logs. No metrics or tracing. |
| LND-NFR-013 | WCAG 2.1 AA borrower journeys | Scaled down | No borrower journey. On the staff screens: every text and background token pair reaches AA, checked by a test; form errors are tied to their fields and announced; focus is visible on every link and control at 3:1 or more; colour never carries a state alone; case and "Back to" links are at least 44 px tall at 360 px; screens work at 360 px and 1280 px. Still not a formal accessibility audit, and the PRD's 10-minute application is not measured. |
| LND-NFR-014 | Multi-language and currency | Deferred | PHP, en-PH and Asia/Manila only. Within that locale, one money format and one date format on every console page (LND-PLT-003 in part). |
| LND-NFR-015 | Containerised, cloud-ready | Met in part | Dockerfiles and Compose; no cloud target. |
| LND-NFR-016 | API-first, modular | Met in part | REST with a versioned contract: business endpoints under `/api/v1`, a new version only for a breaking change, the old one kept until both consoles move (ADR-005); OpenAPI docs outside production; modules and ports; one deployable API. |
| LND-AIS-001 | Scoring outputs in 2 s p95 | Scaled down | In-process scorecard; no probability of default; not timed. |
