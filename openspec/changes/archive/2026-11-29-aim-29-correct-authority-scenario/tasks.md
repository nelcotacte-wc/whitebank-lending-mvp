# Tasks: AIM-29 Correct the approver in "Grades inside sentences stay text"

## 1. Spec correction

- [x] 1.1 Change the scenario's approver to Ben Castro in the `console-ux` delta, with the requirement block otherwise copied whole. Verify that `pnpm exec openspec validate aim-29-correct-authority-scenario --strict` passes, and that `apps/backoffice/app/(console)/cases/[id]/grade-badge.scenarios.test.tsx` still asserts "Your authority: up to ₱250,000.00 for grades A, B, C" for this scenario (no code or test change needed).
