import { Controller, Get } from '@nestjs/common';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { loadExampleEnv } from '@whitebank-lending-mvp/base/testing';
import { Public } from '@whitebank-lending-mvp/core';
import { APP_CREATE_OPTIONS, configureApp, createHttpAdapter } from './bootstrap';
import { type AppConfig, loadAppConfig } from './config/app-config';

@Controller('unit-routing')
class RoutingController {
  @Public()
  @Get('open')
  open(): string {
    return 'open';
  }
}

/** The router fields that decide path matching. Set directly: the router already exists once the adapter is built. */
interface RouterFlags {
  caseSensitive: boolean;
  strict: boolean;
}

const NOT_EXACT = /Routing is not exact.*"case sensitive routing".*"strict routing".*createHttpAdapter\(\)/;

function testConfig(): AppConfig {
  loadExampleEnv();
  return loadAppConfig({ ...process.env, NODE_ENV: 'test', DB_NAME: process.env.TEST_DB_NAME ?? 'whitebank_test' });
}

async function appWith(adapter?: ExpressAdapter): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ controllers: [RoutingController] }).compile();
  const options = { ...APP_CREATE_OPTIONS, logger: false } as const;
  return adapter
    ? moduleRef.createNestApplication<NestExpressApplication>(adapter, options)
    : moduleRef.createNestApplication<NestExpressApplication>(options);
}

describe('createHttpAdapter', () => {
  it('returns an Express adapter that reports case-sensitive, strict routing', () => {
    const adapter = createHttpAdapter();

    expect(adapter).toBeInstanceOf(ExpressAdapter);
    expect(adapter.getRouteMatchingOptions()).toEqual({ caseSensitive: true, ignoreTrailingSlash: false });
  });

  it('builds a new adapter each time', () => {
    expect(createHttpAdapter()).not.toBe(createHttpAdapter());
  });
});

describe('configureApp routing check', () => {
  it('refuses an app built with Nest default adapter, naming both settings and the factory', async () => {
    const app = await appWith();
    try {
      expect(() => configureApp(app, testConfig())).toThrow(NOT_EXACT);
    } finally {
      await app.close();
    }
  });

  it('refuses an adapter that is case-sensitive but ignores a trailing slash', async () => {
    const adapter = new ExpressAdapter();
    adapter.getInstance<{ router: RouterFlags }>().router.caseSensitive = true;
    expect(adapter.getRouteMatchingOptions()).toEqual({ caseSensitive: true, ignoreTrailingSlash: true });
    const app = await appWith(adapter);
    try {
      expect(() => configureApp(app, testConfig())).toThrow(NOT_EXACT);
    } finally {
      await app.close();
    }
  });

  it('refuses an adapter that is strict but ignores letter case', async () => {
    const adapter = new ExpressAdapter();
    adapter.getInstance<{ router: RouterFlags }>().router.strict = true;
    expect(adapter.getRouteMatchingOptions()).toEqual({ caseSensitive: false, ignoreTrailingSlash: false });
    const app = await appWith(adapter);
    try {
      expect(() => configureApp(app, testConfig())).toThrow(NOT_EXACT);
    } finally {
      await app.close();
    }
  });

  it('accepts an app built with the factory adapter', async () => {
    const app = await appWith(createHttpAdapter());
    try {
      expect(() => configureApp(app, testConfig())).not.toThrow();
    } finally {
      await app.close();
    }
  });
});
