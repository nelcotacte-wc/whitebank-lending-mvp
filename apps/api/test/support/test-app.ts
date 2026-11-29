import type { INestApplication, LoggerService } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { runSeed } from '@whitebank-lending-mvp/base';
import { connectTestDatabase, loadExampleEnv, truncateAll } from '@whitebank-lending-mvp/base/testing';
import { type Clock, CLOCK, type Console, type SignInResponse } from '@whitebank-lending-mvp/core';
import request from 'supertest';
import { type DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { type ClockThrottlerStorage } from '../../src/auth/clock-throttler.storage';
import { APP_CREATE_OPTIONS, configureApp, createHttpAdapter } from '../../src/bootstrap';
import { type AppConfig, loadAppConfig } from '../../src/config/app-config';
import { v1 } from './api-paths';

export class FakeClock implements Clock {
  private current = new Date('2026-11-27T08:00:00Z');

  now(): Date {
    return new Date(this.current);
  }

  advanceSeconds(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }
}

/** Records every log line so tests can check what is (and is not) logged. */
export class CapturingLogger implements LoggerService {
  readonly lines: string[] = [];

  log(message: unknown, ...rest: unknown[]): void {
    this.record(message, rest);
  }
  error(message: unknown, ...rest: unknown[]): void {
    this.record(message, rest);
  }
  warn(message: unknown, ...rest: unknown[]): void {
    this.record(message, rest);
  }
  debug(message: unknown, ...rest: unknown[]): void {
    this.record(message, rest);
  }
  verbose(message: unknown, ...rest: unknown[]): void {
    this.record(message, rest);
  }

  text(): string {
    return this.lines.join('\n');
  }

  private record(message: unknown, rest: unknown[]): void {
    this.lines.push([message, ...rest].map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' '));
  }
}

export interface TestApp {
  readonly app: INestApplication;
  readonly clock: FakeClock;
  readonly config: AppConfig;
  readonly http: () => ReturnType<typeof request>;
}

export interface TestAppOptions {
  readonly logger?: LoggerService;
  readonly env?: Readonly<Record<string, string>>;
}

/** The API wired exactly as main.ts wires it, on the test database, with a fake clock. */
export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  loadExampleEnv();
  const config = loadAppConfig({
    ...process.env,
    NODE_ENV: 'test',
    DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test',
    // Blank means on outside production, so an exported shell value cannot switch the controls off under a suite.
    SIM_CONTROLS_ENABLED: '',
    ...options.env,
  });
  const clock = new FakeClock();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
    .overrideProvider(CLOCK)
    .useValue(clock)
    .compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>(createHttpAdapter(), {
    ...APP_CREATE_OPTIONS,
    logger: options.logger ?? false,
  });
  configureApp(app, config);
  await app.init();
  return { app, clock, config, http: () => request(app.getHttpServer()) };
}

/**
 * Clears every rate-limit window (sign-in and mode change) without moving the clock, which would also age the
 * sessions a test holds. For suites that send many requests across many tests; a test of the limit itself moves
 * the clock instead.
 */
export function resetThrottles(app: INestApplication): void {
  app.get<ClockThrottlerStorage>(ThrottlerStorage).reset();
}

export const DEMO_PASSWORD = (): string => {
  const password = process.env.SEED_DEMO_PASSWORD;
  if (!password) {
    throw new Error('SEED_DEMO_PASSWORD is not set; tests read it from .env.example');
  }
  return password;
};

const ownerConnections = new WeakMap<INestApplication, Promise<DataSource>>();

/**
 * An owner connection for set-up the API's limited login may not do (truncate,
 * seed, flipping a user's role or status). The app itself always runs as the
 * limited login. The connection closes with the app.
 */
export function ownerConnection(app: INestApplication): Promise<DataSource> {
  const existing = ownerConnections.get(app);
  if (existing) {
    return existing;
  }
  const connection = connectTestDatabase();
  ownerConnections.set(app, connection);
  const close = app.close.bind(app);
  app.close = async () => {
    await (await connection).destroy().catch(() => undefined);
    return close();
  };
  return connection;
}

/** Empties the test database and loads the seed again, as the owner. */
export async function resetAndSeed(app: INestApplication): Promise<void> {
  const owner = await ownerConnection(app);
  await truncateAll(owner);
  await runSeed(owner, { demoPassword: DEMO_PASSWORD(), environment: 'test' });
}

export async function signIn(testApp: TestApp, email: string, console: Console): Promise<SignInResponse> {
  const response = await testApp.http().post(v1('/auth/sign-in')).send({ email, password: DEMO_PASSWORD(), console });
  if (response.status !== 200) {
    throw new Error(`Sign-in for ${email} failed with ${response.status}: ${JSON.stringify(response.body)}`);
  }
  return response.body as SignInResponse;
}

export const STAFF = {
  paolo: { email: 'paolo.tan@whitebank.test', console: 'backoffice', role: 'loan_officer', name: 'Paolo Tan' },
  rina: { email: 'rina.aquino@whitebank.test', console: 'backoffice', role: 'approver', name: 'Rina Aquino' },
  ben: { email: 'ben.castro@whitebank.test', console: 'backoffice', role: 'approver', name: 'Ben Castro' },
  marco: { email: 'marco.bautista@whitebank.test', console: 'backoffice', role: 'loan_operations', name: 'Marco Bautista' },
  ella: { email: 'ella.reyes@whitebank.test', console: 'backoffice', role: 'loan_operations_supervisor', name: 'Ella Reyes' },
  leo: { email: 'leo.santiago@whitebank.test', console: 'admin', role: 'tenant_admin', name: 'Leo Santiago' },
} as const;
