# Baseline before AIM-9 code (task 1.5)

## Current baseline: main at 2867e20 (after slice 4b, PR #12)

Re-run after the branch moved to main with lane A merged (task 1.1), with group 2's
contracts and types already in the tree. Base and API run one after the other, Postgres on
`localhost:5433`.

| Suite | Result |
|---|---|
| base (`TEST_DB_NAME=whitebank_test_base_aim9`) | 1,419 passed, 68 suites |
| api (`TEST_DB_NAME=whitebank_test_aim9`) | 2,548 passed, 60 suites |
| contracts | 70 passed (includes group 2's new spec) |
| core | 438 passed |

Later runs in this change compare against these counts.

## First baseline: main at b78aec9 (before slice 4b)

Tree: `main` at b78aec9, unchanged, on branch `feat/AIM-9-simulated-service-modes`.
Run: 2026-11-28, Postgres from the main checkout's Compose (`localhost:5433`).

| Suite | Command | Result |
|---|---|---|
| base | `TEST_DB_NAME=whitebank_test_base_aim9 pnpm --filter @whitebank-lending-mvp/base test` | 1,002 tests, 49 suites (see note) |
| api | `TEST_DB_NAME=whitebank_test_aim9 pnpm --filter @whitebank-lending-mvp/api test` | 2,180 tests, 52 suites (see note) |
| admin | turbo `test` | 175 passed, 13 files |
| backoffice | turbo `test` | 715 passed, 29 files |
| ui | turbo `test` | 267 passed, 14 files |
| web | turbo `test` | 6 passed, 2 files |
| core | turbo `test` | 365 passed |
| contracts | turbo `test` | 57 passed |

Note: base and api were first run at the same time on the shared Postgres. Five tests then
hit Jest's 30 s timeout: three in `application-lifecycle.db.spec.ts` (hook timeouts) and two
in `sign-in.e2e-spec.ts`. No assertion failed. Re-run alone, each file passed in full:
`application-lifecycle.db.spec.ts` 14/14, and `sign-in.e2e-spec.ts` 105/105. So the baseline is
all green when the two database suites run one after the other. Later runs in this change
run them sequentially.
