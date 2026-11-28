# Application lifecycle

One status machine for loan applications. The closed set of 13 statuses is `ApplicationStatus` in `packages/core`. Every status change goes through `ApplicationLifecycle.create` or `.move`, which:

1. look the move up in `APPLICATION_TRANSITIONS` (`transitions.ts`), else `409 INVALID_STATUS_TRANSITION`;
2. check the actor against the row (a listed staff role, or the system), else `403 ROLE_NOT_ALLOWED`;
3. run the row's optional guard;
4. update the status conditionally on the status and version the caller started from;
5. append a `case_events` entry with the next sequence, in the same transaction.

Both use the caller's `EntityManager` and open no transaction of their own. When the conditional update changes nothing, the application is read again: if its version is no longer the one the caller started from, the answer is `409 CONCURRENT_UPDATE` ("reload the case"); if the version matches but the status does not, it is `409 INVALID_STATUS_TRANSITION`.

## In the table now (AIM-2, AIM-3, AIM-4, AIM-5, AIM-6)

| From | To | Actor |
|---|---|---|
| (new) | DRAFT | loan officer |
| DRAFT | SUBMITTED | loan officer |
| SUBMITTED | AUTO_APPROVED | system |
| SUBMITTED | AUTO_DECLINED | system |
| SUBMITTED | REFERRED | system |
| REFERRED | RECOMMENDED | loan officer |
| RECOMMENDED | APPROVED | approver |
| RECOMMENDED | DECLINED | approver |
| RECOMMENDED | REFERRED | approver (return) |
| AUTO_APPROVED | OFFER_ACCEPTED | loan officer |
| APPROVED | OFFER_ACCEPTED | loan officer |

The six rows from REFERRED onward carry a guard hook. REFERRED to RECOMMENDED has its real guard (`referral-review/recommendation-guard.ts`: the case's newest recommendation is the actor's own, and an approval or counter-offer still passes `approvabilityOf`). The three moves out of RECOMMENDED have theirs too (`referral-review/approver-decision-guard.ts`: the actor's own decision is recorded for the newest recommendation, the actor is not its recommender, and for an approval the recommendation is not a decline, the case is approvable and the actor's authority covers the amount and grade). The two OFFER_ACCEPTED rows have theirs too (`offers/offer-acceptance-guard.ts`: the application has an offer, and the acceptance the move names is the actor's own, for that offer).

## Where the guards live

`transitions.ts` imports each row's guard from the feature module that owns the rule: `referral-review` now (`recommendation-guard.ts`, `approver-decision-guard.ts`) and `offers` (`offer-acceptance-guard.ts`). The feature module's guard file imports `TransitionGuard` back from `transitions.ts`. That is a loop, but only of types: the guard files use `import type`, which the compiler erases, so nothing loops at run time and the table can be a plain constant.

Injection was the other option: a provider that registers guards with the lifecycle service at start-up. It was not chosen for this release. The table is the one place that says which rule guards which move, and a reader can see it in one file; injection would spread that over module wiring, and a guard missing from the wiring would let a move through unguarded. Guards are plain functions with no state, so the import is enough. Revisit this if a guard ever needs a service that Nest has to construct.

## Planned lifecycle

The whole lifecycle. A row marked "in the table" is in `APPLICATION_TRANSITIONS`; the others are documentation until their slice adds them, together with the guard in the last column.

| From | To | Actor | Slice | Guard it brings |
|---|---|---|---|---|
| REFERRED | RECOMMENDED | loan officer | AIM-4, in the table | recommendation valid, override reason when it differs from the recommended terms (A-17), case approvable |
| RECOMMENDED | APPROVED | approver | AIM-5, in the table | not the recommender, authority amount and grade (A-16) |
| RECOMMENDED | DECLINED | approver | AIM-5, in the table | not the recommender, reason code and note |
| RECOMMENDED | REFERRED | approver (return) | AIM-5, in the table | not the recommender, note |
| AUTO_APPROVED, APPROVED | OFFER_ACCEPTED | loan officer (A-15) | AIM-6, in the table (one row per status) | offer exists, simulated e-signature recorded |
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | loan operations | AIM-7 | idempotency key |
| BOOKING_PENDING_CHECK | BOOKED | loan operations supervisor | AIM-7 | checker is not the maker, same transaction |
| BOOKING_PENDING_CHECK | BOOKING_FAILED | system | AIM-7/9 | core error recorded |
| BOOKING_FAILED | BOOKED | loan operations supervisor (retry, same key) | AIM-9 | same key, checker is not the maker |
| BOOKED | DISBURSED | open (A-18) | AIM-8 | disbursement key |

## History

`case_events` is append-only (the database refuses UPDATE and DELETE). Staff entries carry the user and role; system entries carry neither. The `sequence` is 1, 2, 3, ... per application.
