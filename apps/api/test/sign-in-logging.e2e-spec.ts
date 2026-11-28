import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { v1 } from './support/api-paths';
import { bearer, setUserActive } from './support/tokens';
import { CapturingLogger, createTestApp, DEMO_PASSWORD, resetAndSeed, STAFF, type TestApp } from './support/test-app';

const SIGN_IN = v1('/auth/sign-in');
const PROBE_PASSWORD = 'Probe-Secret-Pw-4821!';

let logger: CapturingLogger;
let testApp: TestApp;

function attempt(body: Record<string, unknown>) {
  return testApp.http().post(SIGN_IN).send(body);
}

beforeAll(async () => {
  logger = new CapturingLogger();
  testApp = await createTestApp({ logger });
  await resetAndSeed(testApp.app);
});

beforeEach(() => {
  testApp.clock.advanceSeconds(61);
  logger.lines.length = 0;
});

afterAll(async () => {
  await testApp.app.close();
});

function expectNoSecretsLogged(): void {
  expect(logger.lines.length).toBeGreaterThan(0);
  const text = logger.text();
  expect(text).not.toContain(PROBE_PASSWORD);
  expect(text).not.toContain(DEMO_PASSWORD());
  expect(text).not.toMatch(/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\./); // any JWT-shaped string
  expect(text).not.toMatch(/\$2[abxy]?\$\d\d\$/); // any bcrypt hash
  expect(text).not.toMatch(/bearer\s+\S+/i);
}

describe('staff-sign-in: Sign-in failure is logged without secrets', () => {
  it('wrong password', async () => {
    await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice' });

    expectNoSecretsLogged();
  });

  it('unknown email', async () => {
    await attempt({ email: 'nobody@whitebank.test', password: PROBE_PASSWORD, console: 'backoffice' });

    expectNoSecretsLogged();
  });

  it('inactive user', async () => {
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice' });
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }

    expectNoSecretsLogged();
  });

  it('console not allowed, with the correct password', async () => {
    const response = await attempt({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'admin' });

    expect(response.status).toBe(403);
    expectNoSecretsLogged();
  });

  it('validation failure with a 73-byte password', async () => {
    const tooLong = `${PROBE_PASSWORD}${'x'.repeat(73)}`;

    await attempt({ email: STAFF.paolo.email, password: tooLong, console: 'backoffice' });

    expectNoSecretsLogged();
    expect(logger.text()).not.toContain(tooLong);
  });

  it('validation failure with a wrong field type', async () => {
    await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice', extra: PROBE_PASSWORD });

    expectNoSecretsLogged();
  });

  it('malformed JSON body that contains the password', async () => {
    await testApp
      .http()
      .post(SIGN_IN)
      .set('Content-Type', 'application/json')
      .send(`{"email":"${STAFF.paolo.email}","password":"${PROBE_PASSWORD}",`);

    expectNoSecretsLogged();
  });

  it('too many attempts', async () => {
    for (let i = 0; i < 5; i += 1) {
      await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice' });
    }
    const response = await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice' });

    expect(response.status).toBe(429);
    expectNoSecretsLogged();
  });

  it('a failed sign-in leaves a log entry that mentions the failure status', async () => {
    await attempt({ email: STAFF.paolo.email, password: PROBE_PASSWORD, console: 'backoffice' });

    expect(logger.text()).toContain('401');
  });
});

describe('credentials and session tokens are never exposed: logs after success', () => {
  it('a successful sign-in and an authenticated request log neither the password nor the token', async () => {
    const response = await attempt({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });
    const token = response.body.accessToken as string;
    await testApp.http().get(v1('/backoffice/home')).set(bearer(token));
    await testApp.http().get(v1('/admin/home')).set(bearer(token));

    expectNoSecretsLogged();
    expect(logger.text()).not.toContain(token);
    expect(logger.text()).not.toContain(token.split('.')[2] ?? 'no-signature');
  });

  it('a request with a rejected token does not log the token', async () => {
    const response = await attempt({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });
    const token = response.body.accessToken as string;
    const tampered = `${token.slice(0, -4)}AAAA`;
    logger.lines.length = 0;

    await testApp.http().get(v1('/backoffice/home')).set(bearer(tampered));

    expect(logger.text()).not.toContain(tampered);
    expect(logger.text()).not.toContain(token);
  });
});
