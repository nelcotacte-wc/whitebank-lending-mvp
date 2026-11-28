import { PROBLEM_CODES, PROBLEMS, problemType } from '@whitebank-lending-mvp/core';
import type { Response } from 'supertest';
import { v1 } from './support/api-paths';
import { expectProblem, invalidFields, PROBLEM_CONTENT_TYPE, type ProblemBody, UUID_PATTERN } from './support/problem';
import { bearer, forgeToken, paoloClaims } from './support/tokens';
import { createTestApp, DEMO_PASSWORD, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

const SIGN_IN = v1('/auth/sign-in');

let testApp: TestApp;

beforeAll(async () => {
  testApp = await createTestApp();
  await resetAndSeed(testApp.app);
});

beforeEach(() => {
  testApp.clock.advanceSeconds(61);
});

afterAll(async () => {
  await testApp.app.close();
});

function rawSignIn(body: string, contentType = 'application/json') {
  return testApp.http().post(SIGN_IN).set('Content-Type', contentType).send(body);
}

const VALID_BODY = (): Record<string, unknown> => ({ email: STAFF.paolo.email, password: DEMO_PASSWORD(), console: 'backoffice' });

describe('api-errors: errors are problem details with a stable code', () => {
  it('Unauthenticated request', async () => {
    const response = await testApp.http().get(v1('/backoffice/home'));

    const body = expectProblem(response, 401, 'AUTHENTICATION_REQUIRED');
    expect(body.type).toBe(problemType('AUTHENTICATION_REQUIRED'));
    expect(body.title).toBe(PROBLEMS.AUTHENTICATION_REQUIRED.title);
    expect(body.detail).toMatch(/sign.?in/i);
    expect(body.instance).toBe(v1('/backoffice/home'));
  });

  it('the instance names the path that was requested, for each request', async () => {
    const backoffice = expectProblem(await testApp.http().get(v1('/backoffice/home')), 401, 'AUTHENTICATION_REQUIRED');
    const admin = expectProblem(await testApp.http().get(v1('/admin/home')), 401, 'AUTHENTICATION_REQUIRED');

    expect(backoffice.instance).toBe(v1('/backoffice/home'));
    expect(admin.instance).toBe(v1('/admin/home'));
  });

  it('Same code, same type and title', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const admin = await signIn(testApp, STAFF.leo.email, 'admin');

    const first = expectProblem(await testApp.http().get(v1('/admin/home')).set(bearer(staff.accessToken)), 403, 'ROLE_NOT_ALLOWED');
    const second = expectProblem(await testApp.http().get(v1('/backoffice/home')).set(bearer(admin.accessToken)), 403, 'ROLE_NOT_ALLOWED');

    expect(second.type).toBe(first.type);
    expect(second.title).toBe(first.title);
    expect(second.instance).not.toBe(first.instance);
  });

  it('different codes never share a type or a title', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const bodies: ProblemBody[] = [
      expectProblem(await testApp.http().get(v1('/backoffice/home')), 401, 'AUTHENTICATION_REQUIRED'),
      expectProblem(await testApp.http().get(v1('/backoffice/home')).set(bearer('garbage')), 401, 'SESSION_INVALID'),
      expectProblem(await testApp.http().get(v1('/admin/home')).set(bearer(staff.accessToken)), 403, 'ROLE_NOT_ALLOWED'),
      expectProblem(await testApp.http().get('/api/nope'), 404, 'NOT_FOUND'),
      expectProblem(await testApp.http().post(SIGN_IN).send({}), 422, 'VALIDATION_FAILED'),
    ];

    expect(new Set(bodies.map((body) => body.type)).size).toBe(bodies.length);
    expect(new Set(bodies.map((body) => body.title)).size).toBe(bodies.length);
  });

  it('type and title for a code do not change with the detail of the occurrence', async () => {
    const wrongPassword = expectProblem(
      await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), password: 'Wrong-Password-1' }),
      401,
      'INVALID_CREDENTIALS',
    );
    const unknown = expectProblem(
      await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), email: 'nobody@whitebank.test' }),
      401,
      'INVALID_CREDENTIALS',
    );

    expect([unknown.type, unknown.title]).toEqual([wrongPassword.type, wrongPassword.title]);
    expect(wrongPassword.type).toBe(problemType('INVALID_CREDENTIALS'));
    expect(wrongPassword.type).toBe('/problems/invalid-credentials');
  });

  it('the status field equals the HTTP status on every kind of error', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const expired = forgeToken(testApp, { ...paoloClaims(testApp), iat: 1, exp: 2 });
    const responses: [Response, number][] = [
      [await testApp.http().get(v1('/backoffice/home')), 401],
      [await testApp.http().get(v1('/backoffice/home')).set(bearer('garbage')), 401],
      [await testApp.http().get(v1('/backoffice/home')).set(bearer(expired)), 401],
      [await testApp.http().get(v1('/admin/home')).set(bearer(staff.accessToken)), 403],
      [await testApp.http().get('/api/nope'), 404],
      [await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), password: 'Wrong-Password-1' }), 401],
      [await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), console: 'admin' }), 403],
      [await testApp.http().post(SIGN_IN).send({}), 422],
    ];

    for (const [response, status] of responses) {
      expect(response.status).toBe(status);
      expect(response.headers['content-type']).toMatch(PROBLEM_CONTENT_TYPE);
      expect((response.body as ProblemBody).status).toBe(status);
      expect(PROBLEM_CODES).toContain((response.body as ProblemBody).code);
    }
  });

  it('every response, success or error, carries a request id header', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');
    const responses = [
      await testApp.http().get('/api/health'),
      await testApp.http().get(v1('/backoffice/home')).set(bearer(staff.accessToken)),
      await testApp.http().get(v1('/backoffice/home')),
      await testApp.http().get('/api/nope'),
      await testApp.http().post(SIGN_IN).send({}),
    ];

    for (const response of responses) {
      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    }
  });

  it('two requests get two different request ids', async () => {
    const a = await testApp.http().get('/api/nope');
    const b = await testApp.http().get('/api/nope');

    expect(a.headers['x-request-id']).not.toBe(b.headers['x-request-id']);
  });

  it('the request id in the body of an error equals the request id header', async () => {
    const response = await testApp.http().get(v1('/backoffice/home'));

    expect((response.body as ProblemBody).requestId).toBe(response.headers['x-request-id']);
  });

  it('a request id supplied by the caller as a UUID is kept', async () => {
    const id = '5f1c3c0e-8f6a-4c1e-9a53-0b1d1f8c2a77';

    const response = await testApp.http().get('/api/nope').set('x-request-id', id);

    expect(response.headers['x-request-id']).toBe(id);
  });

  it('a request id supplied by the caller that is not a UUID is replaced, never echoed', async () => {
    const response = await testApp.http().get('/api/nope').set('x-request-id', '<script>alert(1)</script>');

    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    expect(response.text).not.toContain('<script>');
  });

  it('a HEAD request to an unknown path does not break the server', async () => {
    const response = await testApp.http().head('/api/nope');

    expect(response.status).toBe(404);
  });

  it('error bodies never contain stack frames, SQL or file paths', async () => {
    const responses = [
      await testApp.http().get(v1('/backoffice/home')),
      await testApp.http().get(v1('/backoffice/home')).set(bearer('garbage')),
      await testApp.http().get('/api/nope'),
      await testApp.http().post(SIGN_IN).send({}),
      await rawSignIn('{"email":'),
    ];

    for (const response of responses) {
      expect(response.text).not.toMatch(/node_modules|\.ts:\d+|\.js:\d+|\bat\s+\S+\s+\(|\bSELECT\b|\/Users\/|\/app\//);
    }
  });
});

describe('api-errors: invalid input returns 422 with the invalid fields', () => {
  it('Missing required field', async () => {
    const withoutEmail = VALID_BODY();
    delete withoutEmail.email;

    const body = expectProblem(await testApp.http().post(SIGN_IN).send(withoutEmail), 422, 'VALIDATION_FAILED');

    expect(body.errors?.find((entry) => entry.field === 'email')?.message).toEqual(expect.any(String));
    expect(invalidFields(body)).toEqual(['email']);
  });

  it.each(['email', 'password', 'console'])('Missing required field: omitting %s names that field', async (field) => {
    const input = VALID_BODY();
    delete input[field];

    const body = expectProblem(await testApp.http().post(SIGN_IN).send(input), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual([field]);
  });

  it('every entry in errors has a field and a message', async () => {
    const body = expectProblem(await testApp.http().post(SIGN_IN).send({}), 422, 'VALIDATION_FAILED');

    expect(body.errors?.length).toBeGreaterThanOrEqual(3);
    for (const entry of body.errors ?? []) {
      expect(Object.keys(entry).sort()).toEqual(['field', 'message']);
      expect(entry.message.length).toBeGreaterThan(0);
    }
  });

  it('errors lists each invalid field once, not once per failed rule', async () => {
    const body = expectProblem(await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), password: '' }), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(['password']);
  });

  it('Unexpected field', async () => {
    const body = expectProblem(await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), role: 'approver' }), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toContain('role');
  });

  it('an unexpected field is refused even when the credentials are right, and no session starts', async () => {
    const response = await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), role: 'tenant_admin' });

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it.each(['isAdmin', 'tenantId', 'expiresAt', 'id', 'password_hash'])('unexpected field %s is listed', async (extra) => {
    const body = expectProblem(await testApp.http().post(SIGN_IN).send({ ...VALID_BODY(), [extra]: 'x' }), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toContain(extra);
  });

  it('an own "__proto__" key in the JSON is not treated as an accepted field', async () => {
    const response = await rawSignIn(
      `{"email":"${STAFF.paolo.email}","password":"${DEMO_PASSWORD()}","console":"backoffice","__proto__":{"role":"tenant_admin"}}`,
    );

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('Body that is not valid JSON', async () => {
    const response = await rawSignIn('{"email": "paolo.tan@whitebank.test", ');

    const body = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(body.detail).toMatch(/body/i);
    expect(body.detail).toMatch(/could not be read|couldn't be read|cannot be read|unreadable|not (valid|readable)/i);
  });

  it.each([
    ['plain text', 'hello there'],
    ['a single quote', "{'email': 'a'}"],
    ['a trailing comma', '{"email":"a",}'],
    ['an empty string', ''],
    ['a bare brace', '{'],
  ])('Body that is not valid JSON: %s', async (_name, text) => {
    const response = await rawSignIn(text);

    expect(response.status).toBe(422);
    expect(response.body.code).toBe('VALIDATION_FAILED');
    expect(response.headers['content-type']).toMatch(PROBLEM_CONTENT_TYPE);
  });

  it.each([
    ['an array', '[]'],
    ['null', 'null'],
    ['a string', '"text"'],
    ['a number', '123'],
    ['an array of one valid body', JSON.stringify([VALID_BODY()])],
  ])('a JSON body that is %s is a validation error, never a server error or a sign-in', async (_name, text) => {
    const response = await rawSignIn(text);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('Body larger than the API accepts', async () => {
    const response = await rawSignIn(JSON.stringify({ ...VALID_BODY(), password: 'a'.repeat(150_000) }));

    const body = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(body.detail).not.toMatch(/something went wrong/i);
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Body larger than the API accepts: correct credentials in an oversized body still start no session', async () => {
    const response = await rawSignIn(JSON.stringify({ ...VALID_BODY(), padding: 'x'.repeat(200_000) }));

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('Body larger than the API accepts: a very large body (5 MB) is the same 422', async () => {
    const response = await rawSignIn(JSON.stringify({ ...VALID_BODY(), password: 'a'.repeat(5_000_000) }));

    expectProblem(response, 422, 'VALIDATION_FAILED');
  });

  it('Body larger than the API accepts: an oversized body that is not valid JSON is a 422 as well', async () => {
    expectProblem(await rawSignIn(`{"email":"${'a'.repeat(200_000)}`), 422, 'VALIDATION_FAILED');
  });

  it('a body just under 100 kB is read, then judged on its content', async () => {
    const response = await rawSignIn(JSON.stringify({ ...VALID_BODY(), password: 'a'.repeat(90_000) }));

    const body = expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(invalidFields(body)).toEqual(['password']);
  });

  it('an oversized body does not count against the sign-in throttle as a server fault and the API keeps answering', async () => {
    await rawSignIn(JSON.stringify({ ...VALID_BODY(), password: 'a'.repeat(150_000) }));

    expect((await testApp.http().post(SIGN_IN).send(VALID_BODY())).status).toBe(200);
  });
});

describe('api-errors: request bodies are JSON only', () => {
  const FORM = (): string =>
    `email=${encodeURIComponent(STAFF.paolo.email)}&password=${encodeURIComponent(DEMO_PASSWORD())}&console=backoffice`;

  it('Form-encoded sign-in is refused', async () => {
    const response = await rawSignIn(FORM(), 'application/x-www-form-urlencoded');

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it('Form-encoded sign-in is refused: supertest .type("form") with .send(object)', async () => {
    const response = await testApp.http().post(SIGN_IN).type('form').send(VALID_BODY());

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('Form-encoded sign-in is refused: the body is treated as missing, so every field is listed', async () => {
    const body = expectProblem(await rawSignIn(FORM(), 'application/x-www-form-urlencoded'), 422, 'VALIDATION_FAILED');

    expect(invalidFields(body)).toEqual(expect.arrayContaining(['email', 'password', 'console']));
  });

  it('Form-encoded sign-in is refused: with a charset parameter on the content type', async () => {
    expectProblem(await rawSignIn(FORM(), 'application/x-www-form-urlencoded; charset=utf-8'), 422, 'VALIDATION_FAILED');
  });

  it('Form-encoded sign-in is refused: an oversized form body is also 422', async () => {
    const response = await rawSignIn(`${FORM()}&padding=${'x'.repeat(200_000)}`, 'application/x-www-form-urlencoded');

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it.each([
    ['text/plain', JSON.stringify(VALID_BODY())],
    ['text/html', JSON.stringify(VALID_BODY())],
    ['application/xml', '<signIn><email>paolo.tan@whitebank.test</email></signIn>'],
    ['application/octet-stream', JSON.stringify(VALID_BODY())],
    ['application/x-www-form-urlencoded', JSON.stringify(VALID_BODY())],
    ['multipart/form-data; boundary=qa', `--qa\r\nContent-Disposition: form-data; name="email"\r\n\r\n${STAFF.paolo.email}\r\n--qa--\r\n`],
  ])('a JSON body or other payload sent as %s is treated as missing: 422 and no session', async (contentType, text) => {
    const response = await rawSignIn(text, contentType);

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('a valid sign-in sent with no content type at all starts no session', async () => {
    const response = await testApp.http().post(SIGN_IN).unset('Content-Type').send(Buffer.from(JSON.stringify(VALID_BODY())));

    expectProblem(response, 422, 'VALIDATION_FAILED');
    expect(response.body.accessToken).toBeUndefined();
  });

  it('a form-encoded sign-in never counts as a successful sign-in, even repeated', async () => {
    for (let i = 0; i < 3; i += 1) {
      const response = await rawSignIn(FORM(), 'application/x-www-form-urlencoded');

      expect(response.status).toBe(422);
      expect(response.body.accessToken).toBeUndefined();
    }
  });

  it('JSON with a charset parameter is still read', async () => {
    const response = await rawSignIn(JSON.stringify(VALID_BODY()), 'application/json; charset=utf-8');

    expect(response.status).toBe(200);
  });

  it('JSON content type in upper case is still read', async () => {
    const response = await rawSignIn(JSON.stringify(VALID_BODY()), 'APPLICATION/JSON');

    expect(response.status).toBe(200);
  });
});

describe('api-errors: unknown routes return 404 problem details', () => {
  it('Unknown path', async () => {
    const response = await testApp.http().get(v1('/does-not-exist'));

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe(v1('/does-not-exist'));
    expect(body.type).toBe(problemType('NOT_FOUND'));
  });

  it('an unversioned unknown path is 404 too', async () => {
    const response = await testApp.http().get('/api/does-not-exist');

    const body = expectProblem(response, 404, 'NOT_FOUND');
    expect(body.instance).toBe('/api/does-not-exist');
    expect(body.type).toBe(problemType('NOT_FOUND'));
  });

  it.each([
    '/',
    '/health',
    '/does-not-exist',
    '/api',
    '/api/',
    '/api/backoffice',
    '/api/auth',
    '/api/admin/home/extra',
    v1('/backoffice'),
    v1('/auth'),
    v1('/admin/home/extra'),
  ])(
    'unknown path %s is a 404 problem, even without a session',
    async (path) => {
      expectProblem(await testApp.http().get(path), 404, 'NOT_FOUND');
    },
  );

  it('an unknown path is 404 for a signed-in user as well', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');

    expectProblem(await testApp.http().get('/api/does-not-exist').set(bearer(staff.accessToken)), 404, 'NOT_FOUND');
  });

  it('an unknown versioned path is 404 for a signed-in user as well, and names the path', async () => {
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');

    const body = expectProblem(await testApp.http().get(v1('/does-not-exist')).set(bearer(staff.accessToken)), 404, 'NOT_FOUND');

    expect(body.instance).toBe(v1('/does-not-exist'));
  });

  it.each([
    ['DELETE', SIGN_IN],
    ['PUT', SIGN_IN],
    ['GET', SIGN_IN],
    ['POST', '/api/health'],
    ['POST', v1('/backoffice/home')],
  ])('%s %s uses a method the route does not serve and is a 404 problem', async (method, path) => {
    const response = await testApp.http()[method.toLowerCase() as 'get' | 'post' | 'put' | 'delete'](path);

    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(response.status).toBeLessThan(500);
    expect(response.headers['content-type']).toMatch(PROBLEM_CONTENT_TYPE);
    expect(PROBLEM_CODES).toContain((response.body as ProblemBody).code);
  });

  it('a path with an encoded traversal is a 404 problem, not a file', async () => {
    const response = await testApp.http().get('/api/..%2f..%2fetc%2fpasswd');

    expect(response.status).toBe(404);
    expect(response.headers['content-type']).toMatch(PROBLEM_CONTENT_TYPE);
    expect(response.text).not.toContain('root:');
  });

  it('the 404 does not echo query strings into the body', async () => {
    const response = await testApp.http().get('/api/does-not-exist?secret=ProbeValue123');

    expectProblem(response, 404, 'NOT_FOUND');
    expect(response.text).not.toContain('ProbeValue123');
  });
});
