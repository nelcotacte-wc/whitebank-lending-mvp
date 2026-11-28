import { test } from '@playwright/test';
import { assertLoopback, stackUrls, stackWaitMs, waitForStack } from '../harness/preflight';
import { assertDemoPasswordAvailable } from '../helpers/sign-in';

// This step opens no page, so there is nothing to trace. Trace stays off, as in every setup step.
test.use({ trace: 'off' });

test('the stack is local, answering, and the demo password is available', async () => {
  const urls = stackUrls();
  assertLoopback(urls);
  await waitForStack(urls, stackWaitMs());
  assertDemoPasswordAvailable();
});
