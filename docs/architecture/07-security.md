# Architecture: Security boundaries

Part of the [solution architecture](README.md). Section numbers (§n) are the same in every file; the README maps each to its file.

## 9. Security boundaries

**Answers:** LND-PLT-001, LND-NFR-008, NFR-009, LND-WF-005, LND-CMP-010, CMP-011, P3; mechanics cap. 1, std. 1, std. 5, std. 6; AGENTS.md non-negotiables; ADR-002; ADR-005 R5, R6 and its amendment; ADR-006 R1, R3, R5 and its amendments.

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
| Authentication, expiry, deactivation, role change | messages; a rate-limited sign-in shows the wait the API sends in `Retry-After`; the wrong-console message links to the other console's configured address | | 401 codes; user re-read every request | | | In scope; MFA, SSO Deferred |
| Role and console per endpoint | mirrors only | | 403 `ROLE_NOT_ALLOWED`; start-up audit of every route at every version served, refusing to start if one lacks a rule | | | In scope |
| Public endpoints | | | only sign-in (`/api/v1/auth/sign-in`), `/api/health`, and `/api/docs` outside production; health and docs carry no version | | | In scope (ADR-002 R5, ADR-005 R2) |
| Unversioned or unknown-version path | | | 404 `NOT_FOUND` problem detail, no fallback to v1; `instance` carries the path the caller used | | | In scope (ADR-005 R5, R6) |
| Path letter case | | | routing is case-sensitive and strict: a path differing only in letter case or a trailing slash is a 404 `NOT_FOUND` problem detail, no 401, 403 or 429, no sign-in allowance used (one exception: `/api/docs/` outside production); start-up refuses a router that isn't exact | | | In scope (ADR-005 amendment 2026-11-29). Edge, proxy or log rules match the exact path, but the parsed one: a fragment or absolute-form target still routes, and logs and `instance` record the raw target (G-48) |
| Case visibility | not-allowed view with "Back to cases"; an unknown case shows "Case not found" | | | case views by role and status (A-28, G-25) | | In scope |
| Only listed moves by the named actor | | | | transition table | closed status set; insert only as DRAFT; version steps by one | In scope |
| Concurrent actions on a case | stale-page message | | | version compare → `CONCURRENT_UPDATE` | conditional update | In scope |
| Idempotent submit, approve, book, disburse, re-check | button disabled while pending | key made server-side | key required | replay or `IDEMPOTENCY_KEY_REUSED` | unique keys; core key ledger | In scope |
| One open application | form alert | | | pre-check | partial unique index | In scope |
| Override reason | required field; a missing reason or note named on its own field | | | guard on recommend | | In scope |
| Authority limit | approve state; the API's own reason when the approver's authority doesn't cover the case, then a next-step sentence; the console compares no amount or grade | | | guard; authority applied stored | authority rows | In scope |
| Maker-checker: recommender ≠ approver; booking maker ≠ checker | | | | user ids compared in the move's transaction | | In scope |
| One account per application; one disbursement per account; amount ≤ principal | | | | core adapter | `core_sim` unique keys and trigger | In scope (Simulated core) |
| Append-only history, consents, decision records, core records | | | | | triggers; INSERT-only grants | In scope |
| Re-check after an outage | "Re-check <service>" shown only when the API lists it in the case's actions; confirmation first; a status notice after | | loan officer only (403 `ROLE_NOT_ALLOWED`); idempotency key required | REFERRED, current decision had the service unavailable, version check (409 `RECHECK_NOT_AVAILABLE`, `CONCURRENT_UPDATE`); service called with no lock held, then lock and check again; a re-check that found a decline is decline-only | re-check guard trigger: next in line after the newest record, same inputs, versions and other service's result, the service was unavailable and now answers, case REFERRED, requester an active loan officer of the tenant; one automated record per application; unique key; the approval and offer guards read the newest record | In scope. No rate limit on the route, like the other case actions (G-51); the database does not tie outcome, score or grade to the inputs, replay shows a mismatch (G-52); a role change during the service call gives 500, not 403 (G-53) |
| Immutable configuration versions | | | | | triggers; SELECT-only grants | In scope |
| Confirmation before approve, decline, book, disburse | dialog with Cancel first; refusing actions styled destructive; a status notice after success | | | | | In scope (UI only by design) |
| Fault switches | admin console; confirmation before a mode that makes calls fail | | tenant administrator only (403 `ROLE_NOT_ALLOWED` for staff); 10 changes per administrator per 60 s, then 429 `TOO_MANY_MODE_CHANGES`, nothing changed or recorded | allowed modes per service (422); no second approver, a simulator control and not tenant configuration (ADR-006 R1) | append-only, tenant-scoped mode-change record: trigger, INSERT-only grant, administrator tied to the entry's tenant | In scope (A-19, ADR-006). Modes are global to the deployment in phase 1 (R5). Served only while `SIM_CONTROLS_ENABLED` is on; while off the routes are not registered and answer 404 `NOT_FOUND` for every role. It cannot be on in production: the API refuses to start (ADR-006, second 2026-11-29 amendment). A production host must set `NODE_ENV=production`, because an unset `NODE_ENV` counts as development |
| Secrets and personal data out of logs | | no secrets on consoles | 4xx not logged; request id | | | In scope |
| AML re-screen before disbursement | | | | guard on the booking check | | Deferred (G-3) |
| Audit of sign-ins, configuration and data access | | | | | | Deferred (G-27); simulated service mode changes are recorded (row above) |
| Lending cannot read `core_sim` | | | | code boundary | same login today | MVP-only (G-16) |

The UI column only reflects the API. Every rule it shows is enforced in the columns to its right; the confirmations are the one UI-only control, by design. The consoles take whether an approver may act from the API's answer rather than working it out again (`console-ux`, `credit-approval`).

Known limits: a token lives until it expires (at most 60 minutes); throttle and fault state are in memory, so one API instance, and a restart returns every service to its start-up mode (ADR-006 R2); the production guard on the fault switch keys on `NODE_ENV`, so a production host that leaves it unset gets the switch (ADR-006, second 2026-11-29 amendment); both throttles count fixed 60-second windows, so up to twice the limit can fall in a 60-second span that straddles two windows (G-43); a fault mode applies to every tenant, while each tenant's record shows only its own administrator's changes and the start-up resets (ADR-006 R5); the owner login can still TRUNCATE; the sign-in throttle keeps a budget per handler, so before a second API version serves sign-in it must key on email and address only, or the versions double the attempts allowed (ADR-005 amendment, G-40); case action routes, the re-check included, have no rate limit (G-51); no database check ties a decision record's outcome, score or grade to its inputs, so replay is the control that detects a wrong one (G-52).
