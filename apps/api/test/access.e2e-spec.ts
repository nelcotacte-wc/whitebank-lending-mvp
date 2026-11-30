import { randomUUID } from 'node:crypto';
import { SEED_IDS } from '@whitebank-lending-mvp/base';
import { ConsentType, Role } from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import {
  AUDIENCE,
  bearer,
  decodePayload,
  forgeToken,
  ISSUER,
  OTHER_KEY,
  paoloClaims,
  setUserActive,
  setUserRole,
  tamperPayload,
} from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

const BACKOFFICE_HOME = v1('/backoffice/home');
const ADMIN_HOME = v1('/admin/home');
const NON_PUBLIC = [BACKOFFICE_HOME, ADMIN_HOME];

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
});

beforeEach(() => {
  // Sessions are minted inside each test; this keeps the sign-in throttle window clear.
  testApp.clock.advanceSeconds(61);
});

afterAll(async () => {
  await testApp.app.close();
});

function get(path: string, token?: string) {
  const request = testApp.http().get(path);
  return token === undefined ? request : request.set(bearer(token));
}

async function sessionFor(user: (typeof STAFF)[keyof typeof STAFF]): Promise<string> {
  return (await signIn(testApp, user.email, user.console)).accessToken;
}

describe('role-access: every endpoint requires a valid session unless declared public', () => {
  it.each(NON_PUBLIC)('Request without a session: %s', async (path) => {
    const response = await get(path);

    expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    expect(response.body.user).toBeUndefined();
  });

  it.each([
    ['a Basic credential', 'Basic cGFvbG86c2VjcmV0'],
    ['an empty Bearer', 'Bearer '],
    ['a bare Bearer word', 'Bearer'],
    ['a value that is not a token', 'not-a-token'],
    ['a lower-case scheme with a non-token', 'bearer nonsense'],
    ['a Digest credential', 'Digest username="paolo"'],
    ['two tokens', 'Bearer a.b.c d.e.f'],
    ['a token-looking value without a scheme', 'eyJhbGciOiJIUzI1NiJ9.e30.abc'],
  ])('Unusable Authorization header: %s is 401 SESSION_INVALID', async (_name, header) => {
    const response = await testApp.http().get(BACKOFFICE_HOME).set('Authorization', header);

    expectProblem(response, 401, 'SESSION_INVALID');
    expect(response.body.user).toBeUndefined();
  });

  it('Unusable Authorization header: the admin endpoint answers the same way', async () => {
    expectProblem(await testApp.http().get(ADMIN_HOME).set('Authorization', 'Basic cGFvbG86c2VjcmV0'), 401, 'SESSION_INVALID');
  });

  it('Unusable Authorization header: a valid session sent without the Bearer scheme is not accepted', async () => {
    const token = await sessionFor(STAFF.paolo);

    expectProblem(await testApp.http().get(BACKOFFICE_HOME).set('Authorization', token), 401, 'SESSION_INVALID');
  });

  it('Unusable Authorization header: a request with no Authorization header at all still gets AUTHENTICATION_REQUIRED', async () => {
    expectProblem(await testApp.http().get(BACKOFFICE_HOME), 401, 'AUTHENTICATION_REQUIRED');
    expectProblem(await testApp.http().get(ADMIN_HOME), 401, 'AUTHENTICATION_REQUIRED');
  });

  it.each(['garbage', 'a.b.c', 'eyJhbGciOiJIUzI1NiJ9.e30.', 'x'.repeat(5000)])(
    'a malformed bearer token %.20s is SESSION_INVALID',
    async (token) => {
      expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
    },
  );

  it('the session is taken from the Authorization header only, not from a query string or cookie', async () => {
    const token = await sessionFor(STAFF.paolo);

    const viaQuery = await testApp.http().get(`${BACKOFFICE_HOME}?access_token=${token}`);
    const viaCookie = await testApp.http().get(BACKOFFICE_HOME).set('Cookie', `wb_backoffice_session=${token}; access_token=${token}`);

    expectProblem(viaQuery, 401, 'AUTHENTICATION_REQUIRED');
    expectProblem(viaCookie, 401, 'AUTHENTICATION_REQUIRED');
  });

  it('Tampered session', async () => {
    const token = await sessionFor(STAFF.paolo);

    const tampered = tamperPayload(token, { role: 'approver' });

    expectProblem(await get(BACKOFFICE_HOME, tampered), 401, 'SESSION_INVALID');
  });

  it('a tampered session that tries to turn a loan officer into a tenant administrator is refused', async () => {
    const token = await sessionFor(STAFF.paolo);

    const tampered = tamperPayload(token, { role: 'tenant_admin', aud: AUDIENCE.admin });

    expectProblem(await get(ADMIN_HOME, tampered), 401, 'SESSION_INVALID');
  });

  it('a tampered session that moves the expiry forward is refused', async () => {
    const token = await sessionFor(STAFF.paolo);
    const exp = Number(decodePayload(token).exp);

    const tampered = tamperPayload(token, { exp: exp + 86_400 });

    expectProblem(await get(BACKOFFICE_HOME, tampered), 401, 'SESSION_INVALID');
  });

  it('a tampered session that names another user is refused', async () => {
    const token = await sessionFor(STAFF.paolo);

    const tampered = tamperPayload(token, { sub: SEED_IDS.staff.rinaAquino, role: 'approver' });

    expectProblem(await get(BACKOFFICE_HOME, tampered), 401, 'SESSION_INVALID');
  });

  it('a token whose signature is cut off is refused', async () => {
    const token = await sessionFor(STAFF.paolo);

    expectProblem(await get(BACKOFFICE_HOME, token.split('.').slice(0, 2).join('.')), 401, 'SESSION_INVALID');
    expectProblem(await get(BACKOFFICE_HOME, `${token.split('.').slice(0, 2).join('.')}.`), 401, 'SESSION_INVALID');
  });

  it('a token with alg "none" and the right claims is refused', async () => {
    const claims = paoloClaims(testApp);
    const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode(claims)}.`;

    expectProblem(await get(BACKOFFICE_HOME, unsigned), 401, 'SESSION_INVALID');
  });

  it('a token signed with a different HMAC algorithm (HS512) using the right key is refused', async () => {
    const token = forgeToken(testApp, paoloClaims(testApp), { algorithm: 'HS512' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it.each(NON_PUBLIC)('Session signed with another key: %s', async (path) => {
    const token = forgeToken(testApp, paoloClaims(testApp), { secret: OTHER_KEY });

    expectProblem(await get(path, token), 401, 'SESSION_INVALID');
  });

  it('a session signed with the key but for the wrong issuer is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), iss: 'someone-else' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a session with no issuer is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), iss: undefined });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it.each(['whitebank-superuser', 'whitebank-web', ''])('a session for the unknown console audience %j is refused', async (aud) => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), aud });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a session with no audience is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), aud: undefined });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a session for a user that does not exist is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), sub: '00000000-0000-4000-8000-000000000999' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a session for the right user under another tenant is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), tid: '00000000-0000-4000-8000-000000000999' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a correctly signed session whose role claim does not match the stored role is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), role: 'approver' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a correctly signed session with an unknown role is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), role: 'superuser' });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
  });

  it('a correctly signed session whose role may not use its audience console is refused as invalid, not served', async () => {
    const token = forgeToken(testApp, {
      ...paoloClaims(testApp),
      sub: SEED_IDS.staff.leoSantiago,
      role: 'tenant_admin',
      aud: AUDIENCE.backoffice,
    });

    const response = await get(BACKOFFICE_HOME, token);

    expectProblem(response, 401, 'SESSION_INVALID');
    expect(response.body.user).toBeUndefined();
  });

  it('a staff user holding a token with the admin audience is refused', async () => {
    const token = forgeToken(testApp, { ...paoloClaims(testApp), aud: AUDIENCE.admin });

    const response = await get(ADMIN_HOME, token);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('SESSION_INVALID');
    expect(response.body.user).toBeUndefined();
  });

  it('a well-formed forged session with a lifetime already over is expired, not invalid', async () => {
    const claims = paoloClaims(testApp);
    const token = forgeToken(testApp, { ...claims, iat: claims.iat - 7200, exp: claims.iat - 3600 });

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_EXPIRED');
  });
});

describe('role-access: public endpoints', () => {
  it('Public endpoints need no session: health', async () => {
    const response = await testApp.http().get('/api/health');

    expect(response.status).toBe(200);
  });

  it('Public endpoints need no session: sign-in', async () => {
    const response = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });

    expect(response.status).toBe(200);
  });

  it('sign-in with no session and an empty body is a validation error, not an authentication error', async () => {
    const response = await testApp.http().post(v1('/auth/sign-in')).send({});

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it('a stale or garbage session header does not stop the public endpoints from answering', async () => {
    const health = await testApp.http().get('/api/health').set(bearer('garbage'));
    const signInResponse = await testApp
      .http()
      .post(v1('/auth/sign-in'))
      .set(bearer('garbage'))
      .send({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });

    expect(health.status).toBe(200);
    expect(signInResponse.status).toBe(200);
  });
});

describe('role-access: roles are checked on the server for every endpoint', () => {
  const STAFF_CONSOLE_USERS = [STAFF.paolo, STAFF.rina, STAFF.ben, STAFF.marco, STAFF.ella];

  it.each(STAFF_CONSOLE_USERS)('Each staff role reaches the staff console\'s landing data: $name', async (user) => {
    const response = await get(BACKOFFICE_HOME, await sessionFor(user));

    expect(response.status).toBe(200);
    expect(response.body.user.displayName).toBe(user.name);
    expect(response.body.user.role).toBe(user.role);
    expect(response.body.console).toBe('backoffice');
  });

  it('the staff landing data lists no built feature as upcoming: referral review, approvals and booking are gone', async () => {
    const response = await get(BACKOFFICE_HOME, await sessionFor(STAFF.paolo));

    expect(Array.isArray(response.body.upcoming)).toBe(true);
    const upcoming = response.body.upcoming as { key: string }[];
    const keys = upcoming.map((feature) => feature.key);
    expect(keys).not.toContain('referral-review');
    expect(keys).not.toContain('approvals');
    expect(keys).not.toContain('booking');
  });

  it('the admin landing data lists nothing as upcoming and names no AIM-9 item, as the simulated service controls are built', async () => {
    const response = await get(ADMIN_HOME, await sessionFor(STAFF.leo));

    expect(response.status).toBe(200);
    expect(response.body.upcoming).toEqual([]);
    expect(JSON.stringify(response.body.upcoming)).not.toMatch(/AIM-9|simulated-services/);
  });

  it('the loan officer gets "Case list" and "New application" as available links, and "Case list" is no longer upcoming', async () => {
    const response = await get(BACKOFFICE_HOME, await sessionFor(STAFF.paolo));

    expect(response.body.available).toEqual([
      { key: 'case-list', label: 'Case list', href: '/cases' },
      { key: 'new-application', label: 'New application', href: '/applications/new' },
    ]);
    const upcoming = response.body.upcoming as { key: string }[];
    expect(upcoming.map((feature) => feature.key)).not.toContain('case-list');
  });

  it.each([STAFF.rina, STAFF.ben, STAFF.marco, STAFF.ella])(
    'the other staff roles get only "Case list" as an available link: $name',
    async (user) => {
      const response = await get(BACKOFFICE_HOME, await sessionFor(user));

      expect(response.body.available).toEqual([{ key: 'case-list', label: 'Case list', href: '/cases' }]);
    },
  );

  it('the tenant administrator gets no available links', async () => {
    const response = await get(ADMIN_HOME, await sessionFor(STAFF.leo));

    expect(response.body.available).toEqual([]);
  });

  it('Tenant administrator reaches the admin console\'s landing data with their own name and role', async () => {
    const response = await get(ADMIN_HOME, await sessionFor(STAFF.leo));

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({ id: SEED_IDS.staff.leoSantiago, displayName: 'Leo Santiago', role: 'tenant_admin' });
    expect(response.body.console).toBe('admin');
  });

  it('Staff role is refused the admin console\'s data', async () => {
    const response = await get(ADMIN_HOME, await sessionFor(STAFF.paolo));

    const body = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(Object.keys(body).sort()).not.toEqual(expect.arrayContaining(['upcoming']));
    expect(response.body.user).toBeUndefined();
    expect(response.body.console).toBeUndefined();
    expect(response.body.upcoming).toBeUndefined();
    expect(response.text).not.toMatch(
      /Simulated service controls|Leo Santiago|"role":"tenant_admin"|"console":"admin"|allowedModes|startUpMode|"services"/,
    );
  });

  it('Tenant administrator is refused the staff console\'s data', async () => {
    const response = await get(BACKOFFICE_HOME, await sessionFor(STAFF.leo));

    expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    expect(response.body.user).toBeUndefined();
    expect(response.body.upcoming).toBeUndefined();
    expect(response.text).not.toMatch(/Case list|Paolo Tan/);
  });

  const TABLE = [
    { endpoint: BACKOFFICE_HOME, allowed: ['loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor'] },
    { endpoint: ADMIN_HOME, allowed: ['tenant_admin'] },
  ] as const;

  describe('Every role against every endpoint', () => {
    const cases = TABLE.flatMap(({ endpoint, allowed }) =>
      Object.values(STAFF).map((user) => ({
        endpoint,
        user,
        expected: (allowed as readonly string[]).includes(user.role) ? 200 : 403,
      })),
    );

    it.each(cases)('$user.name ($user.role) calling GET $endpoint gets $expected', async ({ endpoint, user, expected }) => {
      const response = await get(endpoint, await sessionFor(user));

      expect(response.status).toBe(expected);
      if (expected === 200) {
        expect(response.body.user.id).toBeDefined();
        expect(response.body.user.role).toBe(user.role);
      } else {
        expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
        expect(response.body.user).toBeUndefined();
      }
    });

    it('covers all six seeded users against both non-public endpoints', () => {
      expect(cases).toHaveLength(12);
    });
  });

  describe('Every role against the simulated service endpoints (AIM-9)', () => {
    const SERVICES = v1('/admin/simulated-services');
    const SIMULATED_ROUTES = [
      { name: 'GET list', send: (token?: string) => get(SERVICES, token) },
      { name: 'GET mode-changes', send: (token?: string) => get(`${SERVICES}/mode-changes`, token) },
      // "normal" is the mode every service starts in, so the allowed call changes nothing.
      {
        name: 'PUT credit_bureau mode',
        send: (token?: string) => {
          const request = testApp.http().put(`${SERVICES}/credit_bureau/mode`);
          return (token === undefined ? request : request.set(bearer(token))).send({ mode: 'normal' });
        },
      },
    ] as const;
    const cases = SIMULATED_ROUTES.flatMap(({ name, send }) =>
      Object.values(STAFF).map((user) => ({ name, send, user, expected: user.role === 'tenant_admin' ? 200 : 403 })),
    );

    it.each(cases)('$user.name ($user.role) calling $name gets $expected', async ({ send, user, expected }) => {
      const response = await send(await sessionFor(user));

      expect(response.status).toBe(expected);
      if (expected === 403) {
        expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
        expect(response.text).not.toMatch(/Simulated Credit Bureau|Simulated core banking|allowedModes|startUpMode|"services"/);
      }
    });

    it('covers all six seeded users against the three routes', () => {
      expect(cases).toHaveLength(18);
    });

    it.each(SIMULATED_ROUTES)('$name without a session is 401', async ({ send }) => {
      expectProblem(await send(), 401, 'AUTHENTICATION_REQUIRED');
    });
  });

  describe('Every role against the application endpoints', () => {
    const ENDPOINT_REFUSAL = /cannot use this/;
    const RECORD_REFUSAL = /can't open this case at its current stage/;
    const ALL_STAFF = [STAFF.paolo, STAFF.rina, STAFF.ben, STAFF.marco, STAFF.ella];
    const CONSENTS = [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions];

    /** A new application for Maria Santos (seed applicant), valid for the loan officer. */
    const mariaBody = (): object => ({
      applicantId: SEED_IDS.applicants.mariaSantos,
      amount: '150000.00',
      tenorMonths: 24,
      declaredMonthlyIncome: '85000.00',
      verifiedMonthlyIncome: '85000.00',
      consents: CONSENTS,
    });

    let caseId: string;
    let caseVersion: number;

    beforeAll(async () => {
      // Joel Reyes' application is REFERRED: only the loan officer's view holds it.
      const paolo = await sessionFor(STAFF.paolo);
      const created = await testApp
        .http()
        .post(v1('/applications'))
        .set(bearer(paolo))
        .set('Idempotency-Key', randomUUID())
        .send({
          applicantId: SEED_IDS.applicants.joelReyes,
          amount: '200000.00',
          tenorMonths: 24,
          declaredMonthlyIncome: '40000.00',
          verifiedMonthlyIncome: '40000.00',
          consents: CONSENTS,
        });
      if (created.status !== 201 || created.body.status !== 'REFERRED') {
        throw new Error(`Set-up case was not created as REFERRED: ${created.status} ${JSON.stringify(created.body).slice(0, 200)}`);
      }
      caseId = created.body.id as string;
      caseVersion = created.body.version as number;
    });

    function call(endpoint: string, token: string) {
      switch (endpoint) {
        case `GET ${v1('/applications/form-options')}`:
          return get(v1('/applications/form-options'), token);
        case `POST ${v1('/applications')}`:
          return testApp.http().post(v1('/applications')).set(bearer(token)).set('Idempotency-Key', randomUUID()).send(mariaBody());
        case `GET ${v1('/applications')}`:
          return get(v1('/applications'), token);
        case `GET ${v1('/applications/:id')}`:
          return get(v1(`/applications/${caseId}`), token);
        case `GET ${v1('/applications/:id/decision-record/replay')}`:
          return get(v1(`/applications/${caseId}/decision-record/replay`), token);
        case `POST ${v1('/applications/:id/recommendation')}`:
          // An invalid decision: a loan officer passes the role check and is stopped by validation (422),
          // so the shared REFERRED case is never moved. Every other role is refused before validation.
          return testApp
            .http()
            .post(v1(`/applications/${caseId}/recommendation`))
            .set(bearer(token))
            .set('Idempotency-Key', randomUUID())
            .send({ version: 1, decision: 'not-a-decision' });
        case `POST ${v1('/applications/:id/recheck')}`:
          // The shared case was referred with both services answering and is at its current version, so a loan
          // officer passes the role check and is stopped by the record (409 RECHECK_NOT_AVAILABLE) before any
          // service is called and nothing is stored. Every other role is refused first.
          return testApp
            .http()
            .post(v1(`/applications/${caseId}/recheck`))
            .set(bearer(token))
            .set('Idempotency-Key', randomUUID())
            .send({ service: 'credit_bureau', version: caseVersion });
        case `POST ${v1('/applications/:id/approval-decision')}`:
          // The shared case is REFERRED, outside the approver's view: an approver passes the role check and is
          // stopped by the record-level refusal, so no decision is ever stored. Every other role is refused first.
          return testApp
            .http()
            .post(v1(`/applications/${caseId}/approval-decision`))
            .set(bearer(token))
            .set('Idempotency-Key', randomUUID())
            .send({ version: 1, decision: 'approve' });
        case `POST ${v1('/applications/:id/offer')}`:
          // The shared case is REFERRED, so a loan officer passes the role check and is stopped by the status
          // (409 OFFER_NOT_AVAILABLE) before the core is asked and nothing is stored. Every other role is refused first.
          return testApp.http().post(v1(`/applications/${caseId}/offer`)).set(bearer(token));
        case `POST ${v1('/applications/:id/offer-acceptance')}`:
          // The borrower's confirmation is left out, so a loan officer passes the role check and is stopped by
          // validation (422) before the e-signature service is asked. Every other role is refused first.
          return testApp
            .http()
            .post(v1(`/applications/${caseId}/offer-acceptance`))
            .set(bearer(token))
            .set('Idempotency-Key', randomUUID())
            .send({ version: 1, borrowerAccepted: false });
        default:
          throw new Error(`Unknown endpoint ${endpoint}`);
      }
    }

    const LOAN_OFFICER_ONLY = ['loan_officer'];
    const APPROVER_ONLY = ['approver'];
    const ANY_STAFF = ['loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor'];
    /** `answers` is the record-level answer for an allowed role that is not the loan officer, where the case is outside its view. */
    const APPLICATION_TABLE = [
      { endpoint: `GET ${v1('/applications/form-options')}`, allowed: LOAN_OFFICER_ONLY, status: 200, outsideView: false },
      { endpoint: `POST ${v1('/applications')}`, allowed: LOAN_OFFICER_ONLY, status: 201, outsideView: false },
      { endpoint: `GET ${v1('/applications')}`, allowed: ANY_STAFF, status: 200, outsideView: false },
      { endpoint: `GET ${v1('/applications/:id')}`, allowed: ANY_STAFF, status: 200, outsideView: true },
      { endpoint: `GET ${v1('/applications/:id/decision-record/replay')}`, allowed: ANY_STAFF, status: 200, outsideView: true },
      { endpoint: `POST ${v1('/applications/:id/recommendation')}`, allowed: LOAN_OFFICER_ONLY, status: 422, outsideView: false },
      { endpoint: `POST ${v1('/applications/:id/recheck')}`, allowed: LOAN_OFFICER_ONLY, status: 409, outsideView: false },
      { endpoint: `POST ${v1('/applications/:id/approval-decision')}`, allowed: APPROVER_ONLY, status: 200, outsideView: true },
      { endpoint: `POST ${v1('/applications/:id/offer')}`, allowed: LOAN_OFFICER_ONLY, status: 409, outsideView: false },
      { endpoint: `POST ${v1('/applications/:id/offer-acceptance')}`, allowed: LOAN_OFFICER_ONLY, status: 422, outsideView: false },
    ] as const;

    const applicationCases = APPLICATION_TABLE.flatMap((row) =>
      [...ALL_STAFF, STAFF.leo].map((user) => {
        const roleAllowed = (row.allowed as readonly string[]).includes(user.role);
        const refusedByRecord = roleAllowed && row.outsideView && user.role !== 'loan_officer';
        return {
          endpoint: row.endpoint,
          user,
          expected: !roleAllowed || refusedByRecord ? 403 : row.status,
          refusal: !roleAllowed ? ('endpoint' as const) : refusedByRecord ? ('record' as const) : null,
        };
      }),
    );

    it.each(applicationCases)(
      '$user.name ($user.role) calling $endpoint gets $expected',
      async ({ endpoint, user, expected, refusal }) => {
        const response = await call(endpoint, await sessionFor(user));

        if (refusal === null) {
          expect(response.status).toBe(expected);
          return;
        }
        const body = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
        expect(body.detail).toMatch(refusal === 'endpoint' ? ENDPOINT_REFUSAL : RECORD_REFUSAL);
        expect(JSON.stringify(response.body)).not.toMatch(/Joel Reyes|SYN-0002|"score"|"reasons"/);
      },
    );

    it('covers ten endpoints against the five staff users and the tenant administrator', () => {
      expect(applicationCases).toHaveLength(60);
    });

    it.each(ANY_STAFF.map((role) => ALL_STAFF.find((user) => user.role === role)!))(
      'the list call passes the role check and answers 200 with an array: $name',
      async (user) => {
        const response = await get(v1('/applications'), await sessionFor(user));

        expect(response.status).toBe(200);
        expect(Array.isArray(response.body)).toBe(true);
      },
    );

    it('the list holds the REFERRED case for the loan officer and nothing for the other staff roles', async () => {
      const officer = (await get(v1('/applications'), await sessionFor(STAFF.paolo))).body as { id: string }[];
      const approver = (await get(v1('/applications'), await sessionFor(STAFF.rina))).body as { id: string }[];

      expect(officer.map((row) => row.id)).toContain(caseId);
      expect(approver.map((row) => row.id)).not.toContain(caseId);
    });

    it.each([
      ['form-options', () => v1('/applications/form-options')],
      ['the list', () => v1('/applications')],
      ['a case', () => v1(`/applications/${caseId}`)],
      ['the replay', () => v1(`/applications/${caseId}/decision-record/replay`)],
    ])('the tenant administrator is refused %s by the endpoint, not by the record', async (_label, path) => {
      const response = await get(path(), await sessionFor(STAFF.leo));

      const body = expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
      expect(body.detail).toMatch(ENDPOINT_REFUSAL);
    });

    it('an approver refused by POST creates no case: the loan officer\'s list is unchanged', async () => {
      const paolo = await sessionFor(STAFF.paolo);
      const before = (await get(v1('/applications'), paolo)).body as unknown[];

      const refused = await call(`POST ${v1('/applications')}`, await sessionFor(STAFF.rina));
      const after = (await get(v1('/applications'), paolo)).body as unknown[];

      expectProblem(refused, 403, 'ROLE_NOT_ALLOWED');
      expect(after).toHaveLength(before.length);
    });

    it.each(APPLICATION_TABLE.map((row) => row.endpoint))('no session is 401 on %s', async (endpoint) => {
      const [method, path] = endpoint.split(' ') as ['GET' | 'POST', string];
      const url = path.replace(':id', caseId);
      const response = method === 'POST' ? await testApp.http().post(url).send(mariaBody()) : await get(url);

      expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    });
  });

  it('a refused call changes nothing: the user row is untouched after a 403', async () => {
    const dataSourceRows = (): Promise<unknown[]> =>
      testApp.app.get(DataSource).query('SELECT id, role, is_active, updated_at FROM staff_users ORDER BY id');
    const before = await dataSourceRows();

    await get(ADMIN_HOME, await sessionFor(STAFF.paolo));

    expect(await dataSourceRows()).toEqual(before);
  });

  it.each(['post', 'put', 'patch', 'delete'] as const)('%s on a landing endpoint is not served', async (method) => {
    const response = await testApp.http()[method](BACKOFFICE_HOME).set(bearer(await sessionFor(STAFF.paolo)));

    expect([401, 403, 404, 405]).toContain(response.status);
    expect(response.status).not.toBe(200);
  });
});

describe('role-access: the current role and status are checked on every request', () => {
  it('User deactivated during a session', async () => {
    const token = await sessionFor(STAFF.paolo);
    expect((await get(BACKOFFICE_HOME, token)).status).toBe(200);

    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });

  it('a deactivated user is refused as an invalid session on any endpoint, before any role check', async () => {
    const token = await sessionFor(STAFF.paolo);
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      expectProblem(await get(ADMIN_HOME, token), 401, 'SESSION_INVALID');
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });

  it('the same session works again once the account is reactivated, so the check happens on every request', async () => {
    const token = await sessionFor(STAFF.paolo);
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    expect((await get(BACKOFFICE_HOME, token)).status).toBe(401);

    await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);

    expect((await get(BACKOFFICE_HOME, token)).status).toBe(200);
  });

  it('Role changed during a session', async () => {
    const token = await sessionFor(STAFF.ben);
    expect((await get(BACKOFFICE_HOME, token)).body.user.role).toBe('approver');

    await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.LoanOfficer);
    try {
      expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
    } finally {
      await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.Approver);
    }
  });

  it('a role changed to a role of the other console is also an invalid session', async () => {
    const token = await sessionFor(STAFF.ben);
    await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.TenantAdmin);
    try {
      expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_INVALID');
      expectProblem(await get(ADMIN_HOME, token), 401, 'SESSION_INVALID');
    } finally {
      await setUserRole(testApp, SEED_IDS.staff.benCastro, Role.Approver);
    }
  });

  it('a tenant administrator deactivated mid-session is refused', async () => {
    const token = await sessionFor(STAFF.leo);
    await setUserActive(testApp, SEED_IDS.staff.leoSantiago, false);
    try {
      expectProblem(await get(ADMIN_HOME, token), 401, 'SESSION_INVALID');
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.leoSantiago, true);
    }
  });

  it('one user being deactivated does not end other users\' sessions', async () => {
    const paolo = await sessionFor(STAFF.paolo);
    const rina = await sessionFor(STAFF.rina);
    await setUserActive(testApp, SEED_IDS.staff.paoloTan, false);
    try {
      expect((await get(BACKOFFICE_HOME, paolo)).status).toBe(401);
      expect((await get(BACKOFFICE_HOME, rina)).status).toBe(200);
    } finally {
      await setUserActive(testApp, SEED_IDS.staff.paoloTan, true);
    }
  });
});

describe('staff-sign-in: sessions expire', () => {
  const lifetime = (): number => testApp.config.auth.sessionTtlMinutes * 60;

  it('Expired session is refused by the API', async () => {
    const token = await sessionFor(STAFF.paolo);

    testApp.clock.advanceSeconds(lifetime() + 1);

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_EXPIRED');
  });

  it('a session is still accepted one second before it expires', async () => {
    const token = await sessionFor(STAFF.paolo);

    testApp.clock.advanceSeconds(lifetime() - 1);

    expect((await get(BACKOFFICE_HOME, token)).status).toBe(200);
  });

  it('a session is refused as expired a long time after expiry', async () => {
    const token = await sessionFor(STAFF.paolo);

    testApp.clock.advanceSeconds(24 * 3600);

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_EXPIRED');
  });

  it('an expired session is refused as expired on the other console\'s endpoint too, not as a role error', async () => {
    const token = await sessionFor(STAFF.paolo);

    testApp.clock.advanceSeconds(lifetime() + 1);

    expectProblem(await get(ADMIN_HOME, token), 401, 'SESSION_EXPIRED');
  });

  it('an expired admin session is refused as expired', async () => {
    const token = await sessionFor(STAFF.leo);

    testApp.clock.advanceSeconds(lifetime() + 1);

    expectProblem(await get(ADMIN_HOME, token), 401, 'SESSION_EXPIRED');
  });

  it('using a session does not extend it', async () => {
    const token = await sessionFor(STAFF.paolo);

    testApp.clock.advanceSeconds(lifetime() - 60);
    expect((await get(BACKOFFICE_HOME, token)).status).toBe(200);
    testApp.clock.advanceSeconds(61);

    expectProblem(await get(BACKOFFICE_HOME, token), 401, 'SESSION_EXPIRED');
  });

  it('signing in again after expiry gives a working session', async () => {
    const old = await sessionFor(STAFF.paolo);
    testApp.clock.advanceSeconds(lifetime() + 1);
    expect((await get(BACKOFFICE_HOME, old)).status).toBe(401);

    const fresh = await sessionFor(STAFF.paolo);

    expect((await get(BACKOFFICE_HOME, fresh)).status).toBe(200);
  });

  it('an expired session whose payload was also tampered with is invalid, not merely expired', async () => {
    const token = await sessionFor(STAFF.paolo);
    testApp.clock.advanceSeconds(lifetime() + 1);

    const tampered = tamperPayload(token, { role: 'approver' });

    expectProblem(await get(BACKOFFICE_HOME, tampered), 401, 'SESSION_INVALID');
  });

  it('the shortest allowed lifetime (1 minute) expires the session on schedule', async () => {
    const short = await createTestApp({ env: { SESSION_TTL_MINUTES: '1' } });
    try {
      await resetAndSeed(short.app);
      const token = (await signIn(short, STAFF.paolo.email, 'backoffice')).accessToken;

      short.clock.advanceSeconds(59);
      expect((await short.http().get(BACKOFFICE_HOME).set(bearer(token))).status).toBe(200);
      short.clock.advanceSeconds(2);

      expectProblem(await short.http().get(BACKOFFICE_HOME).set(bearer(token)), 401, 'SESSION_EXPIRED');
    } finally {
      await short.app.close();
    }
  });

  it('the issuer constant is the one the API signs with', async () => {
    const token = await sessionFor(STAFF.paolo);

    expect(decodePayload(token)).toMatchObject({ iss: ISSUER, aud: AUDIENCE.backoffice, sub: SEED_IDS.staff.paoloTan });
  });
});

describe('role-access: the admin users and credit policy endpoints are for the tenant administrator only', () => {
  const ADMIN_READ_PATHS = [v1('/admin/users'), v1('/admin/credit-policy')];

  it.each(ADMIN_READ_PATHS)('Tenant administrator reads both: %s answers 200', async (path) => {
    const response = await get(path, await sessionFor(STAFF.leo));

    expect(response.status).toBe(200);
  });

  it.each(ADMIN_READ_PATHS.flatMap((path) => [STAFF.paolo, STAFF.rina, STAFF.marco, STAFF.ella].map((user) => [path, user] as const)))(
    'Staff roles are refused: %s for %j is 403 ROLE_NOT_ALLOWED',
    async (path, user) => {
      const response = await get(path, await sessionFor(user));

      expectProblem(response, 403, 'ROLE_NOT_ALLOWED');
    },
  );

  it.each(ADMIN_READ_PATHS)('No session is refused: %s is 401 AUTHENTICATION_REQUIRED', async (path) => {
    expectProblem(await get(path), 401, 'AUTHENTICATION_REQUIRED');
  });
});
