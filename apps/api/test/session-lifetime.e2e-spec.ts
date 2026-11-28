import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { AUDIENCE, bearer, forgeToken, ISSUER, paoloClaims, signRaw } from './support/tokens';
import { createTestApp, resetAndSeed, type TestApp } from './support/test-app';

const BACKOFFICE_HOME = v1('/backoffice/home');
const HOUR = 3600;

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
});

afterAll(async () => {
  await testApp.app.close();
});

function now(): number {
  return Math.floor(testApp.clock.now().getTime() / 1000);
}

function claims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const iat = now();
  return {
    sub: SEED_IDS.staff.paoloTan,
    tid: SEED_IDS.tenant,
    role: 'loan_officer',
    aud: AUDIENCE.backoffice,
    iss: ISSUER,
    iat,
    exp: iat + 600,
    ...overrides,
  };
}

function withKey(payload: Record<string, unknown>): string {
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) {
      delete payload[key];
    }
  }
  return signRaw(payload, testApp.config.auth.jwtSecret);
}

async function home(token: string) {
  return testApp.http().get(BACKOFFICE_HOME).set(bearer(token));
}

describe('staff-sign-in: Session without a valid lifetime is refused', () => {
  it('Session without a valid lifetime is refused: no expiry time', async () => {
    const response = await home(withKey(claims({ exp: undefined })));

    expectProblem(response, 401, 'SESSION_INVALID');
    expect(response.body.user).toBeUndefined();
  });

  it('Session without a valid lifetime is refused: expiry more than 60 minutes after issue', async () => {
    const iat = now();

    expectProblem(await home(withKey(claims({ iat, exp: iat + HOUR + 1 }))), 401, 'SESSION_INVALID');
  });

  it.each([
    ['a day', 24 * HOUR],
    ['a year', 365 * 24 * HOUR],
    ['61 minutes', 61 * 60],
    ['the year 3000', 32_503_680_000 - 1_795_000_000],
  ])('Session without a valid lifetime is refused: expiry %s after issue', async (_name, seconds) => {
    const iat = now();

    expectProblem(await home(withKey(claims({ iat, exp: iat + seconds }))), 401, 'SESSION_INVALID');
  });

  it('a lifetime of exactly 60 minutes is accepted', async () => {
    const iat = now();

    expect((await home(withKey(claims({ iat, exp: iat + HOUR })))).status).toBe(200);
  });

  it('a lifetime just under 60 minutes is accepted', async () => {
    const iat = now();

    expect((await home(withKey(claims({ iat, exp: iat + HOUR - 1 })))).status).toBe(200);
  });

  it('a lifetime of 30 minutes (the default) is accepted', async () => {
    const iat = now();

    expect((await home(withKey(claims({ iat, exp: iat + 1800 })))).status).toBe(200);
  });

  it.each([
    ['a string', '9999999999'],
    ['a word', 'never'],
    ['null', null],
    ['an object', { sec: 1 }],
    ['an array', [9999999999]],
    ['true', true],
    ['a fractional number far in the future', 9_999_999_999.5],
  ])('expiry that is %s is refused as an invalid session', async (_name, exp) => {
    expectProblem(await home(withKey(claims({ exp }))), 401, 'SESSION_INVALID');
  });

  it('a session with no expiry is refused on the admin endpoint as well', async () => {
    const payload = claims({ sub: SEED_IDS.staff.leoSantiago, role: 'tenant_admin', aud: AUDIENCE.admin, exp: undefined });

    const response = await testApp.http().get(v1('/admin/home')).set(bearer(withKey(payload)));

    expectProblem(response, 401, 'SESSION_INVALID');
  });

  it('a session with no expiry and no issue time is refused', async () => {
    expectProblem(await home(withKey(claims({ exp: undefined, iat: undefined }))), 401, 'SESSION_INVALID');
  });

  it('a session whose expiry is in the far future, signed correctly by the library, is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), exp: paoloClaims(testApp).iat + 10 * HOUR });

    expectProblem(await home(token), 401, 'SESSION_INVALID');
  });

  it('a session with a lifetime over 60 minutes is refused even when the issue time is also in the past', async () => {
    const iat = now() - 2 * HOUR;

    expectProblem(await home(withKey(claims({ iat, exp: iat + HOUR + 60 + 2 * HOUR }))), 401, 'SESSION_INVALID');
  });

  it('a real session issued by the API passes the same check', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: 'paolo.tan@whitebank.test', password: process.env.SEED_DEMO_PASSWORD, console: 'backoffice' });

    expect(response.status).toBe(200);
    expect((await home(response.body.accessToken as string)).status).toBe(200);
  });
});
