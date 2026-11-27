# Application lifecycle

One status machine for loan applications. The closed set of 13 statuses is `ApplicationStatus` in `packages/core`. Every status change goes through `ApplicationLifecycle.create` or `.move`, which:

1. look the move up in `APPLICATION_TRANSITIONS` (`transitions.ts`), else `409 INVALID_STATUS_TRANSITION`;
2. check the actor against the row (a listed staff role, or the system), else `403 ROLE_NOT_ALLOWED`;
3. run the row's optional guard;
4. update the status conditionally on the status and version the caller started from;
5. append a `case_events` entry with the next sequence, in the same transaction.

Both use the caller's `EntityManager` and open no transaction of their own. When the conditional update changes nothing, the application is read again: if its version is no longer the one the caller started from, the answer is `409 CONCURRENT_UPDATE` ("reload the case"); if the version matches but the status does not, it is `409 INVALID_STATUS_TRANSITION`.

## In the table now (AIM-2, AIM-3)

| From | To | Actor |
|---|---|---|
| (new) | DRAFT | loan officer |
| DRAFT | SUBMITTED | loan officer |
| SUBMITTED | AUTO_APPROVED | system |
| SUBMITTED | AUTO_DECLINED | system |
| SUBMITTED | REFERRED | system |

## Planned lifecycle

Documentation for later slices. A row is not in code until its slice adds it to `APPLICATION_TRANSITIONS`, together with the guard in the last column.

| From | To | Actor | Slice | Guard it brings |
|---|---|---|---|---|
| REFERRED | RECOMMENDED | loan officer | AIM-4 | override reason when it differs from the recommended terms (A-17) |
| RECOMMENDED | APPROVED | approver | AIM-5 | authority amount and grade (A-16) |
| RECOMMENDED | DECLINED | approver | AIM-5 | reason code |
| RECOMMENDED | REFERRED | approver (return) | AIM-5 | reason |
| AUTO_APPROVED, APPROVED | OFFER_ACCEPTED | loan officer (A-15) | AIM-6 | simulated e-signature recorded |
| OFFER_ACCEPTED | BOOKING_PENDING_CHECK | loan operations | AIM-7 | idempotency key |
| BOOKING_PENDING_CHECK | BOOKED | loan operations supervisor | AIM-7 | checker is not the maker, same transaction |
| BOOKING_PENDING_CHECK | BOOKING_FAILED | system | AIM-7/9 | core error recorded |
| BOOKING_FAILED | BOOKED | loan operations supervisor (retry, same key) | AIM-9 | same key, checker is not the maker |
| BOOKED | DISBURSED | open (A-18) | AIM-8 | disbursement key |

## History

`case_events` is append-only (the database refuses UPDATE and DELETE). Staff entries carry the user and role; system entries carry neither. The `sequence` is 1, 2, 3, ... per application.
