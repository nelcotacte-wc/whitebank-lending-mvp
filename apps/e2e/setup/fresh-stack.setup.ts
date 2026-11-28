import { assertFreshStack } from '../harness/fresh-stack';
import { test } from '../fixtures';
import { paolo } from '../helpers/users';

// Uses a saved session, never a password step: no trace.
test.use({ trace: 'off' });

test('the stack holds no applications', async ({ as }) => {
  const { page } = await as(paolo);
  await assertFreshStack(page);
});
