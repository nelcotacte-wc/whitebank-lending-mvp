import { v1 } from './support/api-paths';
import { resetApplications, SEED_AND_SIGN_IN_TIMEOUT_MS, signInEveryone, type StaffTokens } from './support/applications';
import { expectProblem, invalidFields } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, resetAndSeed, type TestApp } from './support/test-app';

/**
 * Task 7.2, the boundary part of GET /api/v1/applications?view=...: the view is validated at the boundary
 * (api-errors: query parameters), and the role check still comes first. The rows of the exceptions list are
 * in booking-read.e2e-spec.ts and booking-retry.e2e-spec.ts.
 */
let testApp: TestApp;
let tokens: StaffTokens;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
  await resetApplications(testApp);
  tokens = await signInEveryone(testApp);
}, SEED_AND_SIGN_IN_TIMEOUT_MS);

afterAll(async () => {
  await testApp.app.close();
});

describe('api-errors: the list view is validated at the boundary', () => {
  it.each(['unknown', 'BOOKING-EXCEPTIONS', ''])('the view "%s" is 422 VALIDATION_FAILED naming the field', async (view) => {
    const response = await testApp.http().get(v1('/applications')).query({ view }).set(bearer(tokens.marco));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem)).toEqual(['view']);
  });

  it('a repeated view parameter is 422 VALIDATION_FAILED', async () => {
    const response = await testApp
      .http()
      .get(`${v1('/applications')}?view=booking-exceptions&view=booking-exceptions`)
      .set(bearer(tokens.marco));

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it('a query parameter the list does not accept is 422 VALIDATION_FAILED', async () => {
    const response = await testApp.http().get(v1('/applications')).query({ status: 'BOOKED' }).set(bearer(tokens.marco));

    const problem = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(problem)).toEqual(['status']);
  });

  it('an approver gets 200 with an empty list for booking-exceptions', async () => {
    const response = await testApp.http().get(v1('/applications')).query({ view: 'booking-exceptions' }).set(bearer(tokens.rina));

    expect(response.status).toBe(200);
    expect(response.body).toEqual([]);
  });

  it('the tenant administrator is 403 ROLE_NOT_ALLOWED before the view is read', async () => {
    const response = await testApp.http().get(v1('/applications')).query({ view: 'unknown' }).set(bearer(tokens.leo));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
  });

  it('a request without a session is 401', async () => {
    const response = await testApp.http().get(v1('/applications')).query({ view: 'booking-exceptions' });

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
  });
});
