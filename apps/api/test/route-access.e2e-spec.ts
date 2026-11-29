import { Controller, Get, type INestApplication, Post } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Access, CLOCK, Console, Public, Role } from '@whitebank-lending-mvp/core';
import { loadExampleEnv } from '@whitebank-lending-mvp/base/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { auditRouteAccess } from '../src/access/route-access-audit';
import { configureApp } from '../src/bootstrap';
import { loadAppConfig } from '../src/config/app-config';
import { v1 } from './support/api-paths';
import { expectProblem } from './support/problem';
import { bearer } from './support/tokens';
import { createTestApp, FakeClock, resetAndSeed, signIn, STAFF, type TestApp } from './support/test-app';

@Controller('qa-undecorated')
class UndecoratedController {
  @Get()
  list(): string[] {
    return ['secret rows'];
  }
}

@Controller({ path: 'qa-undecorated-v2', version: '2' })
class UndecoratedVersionedController {
  @Get()
  list(): string[] {
    return ['secret rows v2'];
  }
}

@Controller('qa-half-decorated')
class HalfDecoratedController {
  @Public()
  @Get('open')
  open(): string {
    return 'open';
  }

  @Post('forgot')
  forgot(): string {
    return 'no rule';
  }
}

@Controller('qa-wrong-roles')
@Access({ console: Console.Admin, roles: [Role.LoanOfficer] })
class WrongRolesController {
  @Get()
  list(): string {
    return 'roles outside the console';
  }
}

@Controller('qa-empty-roles')
@Access({ console: Console.Backoffice, roles: [] })
class EmptyRolesController {
  @Get()
  list(): string {
    return 'nobody';
  }
}

@Controller('qa-good')
class GoodController {
  @Public()
  @Get('public')
  open(): string {
    return 'public';
  }

  @Access({ console: Console.Backoffice, roles: [Role.Approver] })
  @Get('approvers')
  approvers(): string {
    return 'approvers';
  }
}

async function appWith(controllers: (new () => object)[]): Promise<{ app: INestApplication; clock: FakeClock }> {
  loadExampleEnv();
  const config = loadAppConfig({ ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test', SIM_CONTROLS_ENABLED: '' });
  const clock = new FakeClock();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)], controllers })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  return { app, clock };
}

describe('role-access: No endpoint is left without an access rule', () => {
  let testApp: TestApp;

  beforeAll(async () => {
    testApp = await createTestApp();
  });

  afterAll(async () => {
    await testApp.app.close();
  });

  it('every endpoint the API exposes is public or names its roles: the audit finds nothing', () => {
    expect(auditRouteAccess(testApp.app)).toEqual([]);
  });

  it('an undecorated controller added to a test module is reported', async () => {
    const { app } = await appWith([UndecoratedController]);
    try {
      await app.init();

      const problems = auditRouteAccess(app);

      expect(problems).toHaveLength(1);
      expect(problems[0]?.route).toBe('UndecoratedController.list');
      expect(problems[0]?.problem).toMatch(/neither/i);
    } finally {
      await app.close();
    }
  });

  it('an undecorated handler is reported even when another handler in the same controller is public', async () => {
    const { app } = await appWith([HalfDecoratedController]);
    try {
      await app.init();

      const routes = auditRouteAccess(app).map((problem) => problem.route);

      expect(routes).toEqual(['HalfDecoratedController.forgot']);
    } finally {
      await app.close();
    }
  });

  it('roles outside the named console are reported', async () => {
    const { app } = await appWith([WrongRolesController]);
    try {
      await app.init();

      expect(auditRouteAccess(app).map((problem) => problem.route)).toEqual(['WrongRolesController.list']);
    } finally {
      await app.close();
    }
  });

  it('an access rule that allows no role is reported', async () => {
    const { app } = await appWith([EmptyRolesController]);
    try {
      await app.init();

      expect(auditRouteAccess(app).map((problem) => problem.route)).toEqual(['EmptyRolesController.list']);
    } finally {
      await app.close();
    }
  });

  it('correctly declared extra routes are not reported', async () => {
    const { app } = await appWith([GoodController]);
    try {
      await app.init();

      expect(auditRouteAccess(app)).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('start-up refuses to continue when a route has no access rule', async () => {
    const { app } = await appWith([UndecoratedController]);
    try {
      await app.init();
      const config = loadAppConfig({ ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test', SIM_CONTROLS_ENABLED: '' });

      expect(() => configureApp(app, config)).toThrow(/UndecoratedController\.list/);
    } finally {
      await app.close();
    }
  });

  it('start-up refuses to continue when a versioned route has no access rule', async () => {
    const { app } = await appWith([UndecoratedVersionedController]);
    try {
      await app.init();
      const config = loadAppConfig({ ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test', SIM_CONTROLS_ENABLED: '' });

      expect(() => configureApp(app, config)).toThrow(/UndecoratedVersionedController\.list/);
    } finally {
      await app.close();
    }
  });

  it('a route that slipped through without a rule fails closed: 401 without a session, 403 with one', async () => {
    const { app } = await appWith([UndecoratedController]);
    try {
      await app.init();
      const server = app.getHttpServer();
      await resetAndSeed(app);
      const clock = app.get<FakeClock>(CLOCK);
      const signInResponse = await request(server)
        .post('/auth/sign-in')
        .send({ email: STAFF.paolo.email, password: process.env.SEED_DEMO_PASSWORD, console: 'backoffice' });
      expect(signInResponse.status).toBe(200);
      clock.advanceSeconds(1);

      const anonymous = await request(server).get('/qa-undecorated');
      const signedIn = await request(server)
        .get('/qa-undecorated')
        .set(bearer(signInResponse.body.accessToken as string));

      expectProblem(anonymous, 401, 'AUTHENTICATION_REQUIRED');
      expectProblem(signedIn, 403, 'ROLE_NOT_ALLOWED');
      expect(signedIn.text).not.toContain('secret rows');
    } finally {
      await app.close();
    }
  });

  it('the real app serves no route that the audit could not see: unknown paths stay 404', async () => {
    await resetAndSeed(testApp.app);
    const staff = await signIn(testApp, STAFF.paolo.email, 'backoffice');

    const response = await testApp.http().get(v1('/qa-undecorated')).set(bearer(staff.accessToken));

    expectProblem(response, 404, 'NOT_FOUND');
  });
});
