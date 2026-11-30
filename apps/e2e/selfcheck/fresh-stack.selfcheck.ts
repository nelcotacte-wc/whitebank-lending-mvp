import { expect, test } from '@playwright/test';
import { assertFreshStack } from '../harness/fresh-stack';
import { E2E_RESET_COMMAND } from '../harness/preflight';
import { CASE_LIST_NAME, countCases, openCaseList } from '../helpers/cases';
import { authFile } from '../helpers/sign-in';
import { paolo } from '../helpers/users';

// Run after a full `e2e` run, so the stack holds applications. Uses Paolo Tan's saved
// session and never types a password: no trace, and no sign-in attempt is spent (design D4).
test.use({ trace: 'off', storageState: authFile(paolo) });

test('fresh-stack check: a stack that holds applications is refused with the reset command and nothing is created', async ({ page }) => {
  // The case list is a table at this width.
  const table = page.getByRole('table', { name: CASE_LIST_NAME });

  await openCaseList(page);
  await expect(table).toBeVisible();
  const casesBefore = await countCases(page);
  // At least one application: the stack is not fresh.
  expect(casesBefore).toBeGreaterThan(0);

  // One call, awaited twice: it refuses, says why, and names the command that resets the stack.
  const refusal = assertFreshStack(page);
  await expect(refusal).rejects.toThrow('The stack must be freshly seeded');
  await expect(refusal).rejects.toThrow(E2E_RESET_COMMAND);

  await openCaseList(page);
  await expect(table).toBeVisible();
  // Counted across the pages, so a stack with more than one page of cases still counts every case.
  await expect.poll(() => countCases(page)).toBe(casesBefore);
});
