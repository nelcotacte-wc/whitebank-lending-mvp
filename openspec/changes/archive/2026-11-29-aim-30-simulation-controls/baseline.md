# Baseline before AIM-30 code (task 1.3)

Tree: `main` at 97107a3 (AIM-9 merged as PR #15), unchanged, on branch `feat/AIM-30-simulation-controls`.
Postgres from the main checkout's Compose (`localhost:5433`). Base and API run one after the other.

| Suite | Result |
|---|---|
| build, typecheck, lint | pass |
| base (`TEST_DB_NAME=whitebank_test_base_aim30`) | 1,494 passed, 72 suites |
| api (`TEST_DB_NAME=whitebank_test_aim30`) | 2,683 tests, 67 suites (see note) |
| admin | 287 passed |
| backoffice | 1,047 passed |
| ui | 296 passed |
| core | 467 passed |
| contracts | 70 passed |
| web | 6 passed |

Note: in the full API run, 4 tests in `test/simulated-service-modes.e2e-spec.ts` failed. The
restart test "Restart with nothing to reset: a second restart after a reset records nothing more"
boots three API instances and hit Jest's 30 s test timeout. The tests after it then got 401,
because the interrupted restart left sessions the next tests could not use. Re-run alone, the file
passed 80/80 (158 s). This is a pre-existing flaky test on main from AIM-9, not caused by AIM-30,
and it is out of AIM-30's scope; it is reported to the human as a follow-up (raise that test's
timeout and stop one failure cascading). Later runs re-run that file alone if it times out again.

## After AIM-30 (task 4.4, final run after the review fixes)

| Suite | Result | Against baseline |
|---|---|---|
| build, typecheck, lint | pass | — |
| base | 1,494 passed, 72 suites | equal |
| api | 2,744 passed, 69 suites | +61: the AIM-30 config unit spec and scenario e2e tests (the duplicate `simulation-controls-off.e2e-spec.ts` was folded in and removed) |
| admin | 296 passed | +9: the off-state and on-state scenario tests |
| backoffice | 1,047 passed | equal |
| ui | 296 passed | equal |
| core | 467 passed | equal |
| contracts | 70 passed | equal |
| web | 6 passed | equal |

The flaky AIM-9 restart test did not time out in this run.
