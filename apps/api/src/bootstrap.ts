import { type INestApplication, type NestApplicationOptions, VersioningType } from '@nestjs/common';
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import {
  API_DEFAULT_VERSION,
  API_DOCS_PATH,
  API_PREFIX,
  Environment,
  createValidationPipe,
  requestIdMiddleware,
} from '@whitebank-lending-mvp/core';
import { auditRouteAccess } from './access/route-access-audit';
import type { AppConfig } from './config/app-config';
import { createRequestLogger } from './logging/request-logger';

/**
 * Options for creating the app. Nest's default parsers (JSON, form, ...) are off;
 * configureApp registers the JSON parser only, so bodies are JSON only (design D6).
 */
export const APP_CREATE_OPTIONS = { bodyParser: false } as const satisfies NestApplicationOptions;

/** The two fields of Express's application router that decide how paths match (router 2.x). */
interface ExactRoutingRouter {
  caseSensitive: boolean;
  strict: boolean;
}

/**
 * The Express adapter every entry point gives Nest: paths match only with their
 * exact letter case, and a trailing slash is a different path (AIM-26, ADR-005).
 *
 * The adapter's constructor already builds the Express router (its own
 * `instance.use`), so the Express settings alone come too late: the router has
 * read its defaults. The router's `caseSensitive` and `strict` are what router 2.x
 * reads for each route it registers and what Nest's `getRouteMatchingOptions`
 * reports, so they are set here, before Nest registers anything. The Express
 * settings are set as well so the app's settings agree with its router.
 * configureApp refuses to start if these ever stop holding. Pass the result to
 * NestFactory.create or createNestApplication.
 *
 * Giving the adapter an `express()` instance set up front is cleaner, but needs
 * `express` as a direct dependency of this app.
 */
export function createHttpAdapter(): ExpressAdapter {
  const adapter = new ExpressAdapter();
  const router = adapter.getInstance<{ router: ExactRoutingRouter }>().router;
  router.caseSensitive = true;
  router.strict = true;
  adapter.set('case sensitive routing', true);
  adapter.set('strict routing', true);
  return adapter;
}

/**
 * Everything main.ts and the tests apply to the Nest app. Refuses to continue if
 * any route lacks an access rule (design D3) or if routing is not exact (AIM-26).
 */
export function configureApp(nestApp: INestApplication, config: AppConfig): void {
  const app = nestApp as NestExpressApplication;
  const problems = auditRouteAccess(nestApp);
  if (problems.length > 0) {
    throw new Error(`Routes without a valid access rule: ${problems.map((p) => `${p.route} ${p.problem}`).join('; ')}`);
  }
  assertExactRouting(app);
  // Do not tell callers which framework answers.
  app.disable('x-powered-by');
  app.setGlobalPrefix(API_PREFIX);
  // Every business route is v1 unless its controller says otherwise; health is version-neutral (ADR-005).
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: API_DEFAULT_VERSION });
  app.use(requestIdMiddleware);
  app.use(createRequestLogger());
  // After the request-id middleware, so a body error carries a request id. Default 100 kB limit.
  app.useBodyParser('json');
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();
  if (config.environment !== Environment.Production) {
    setUpApiDocs(app);
  }
}

/**
 * Refuses to run looser than designed: paths must match case-sensitively and a
 * trailing slash must be a different path. Runs after the access audit so the
 * route-access tests, which build apps with Nest's default adapter, keep failing
 * for the audit's reason (design D3).
 */
function assertExactRouting(app: NestExpressApplication): void {
  // The method is optional on Nest's adapter type; an adapter that can't report its options can't prove it.
  const matching = app.getHttpAdapter().getRouteMatchingOptions?.();
  if (!matching?.caseSensitive || matching.ignoreTrailingSlash) {
    throw new Error(
      'Routing is not exact: the HTTP adapter must have "case sensitive routing" and "strict routing" on. ' +
        'Create the app with createHttpAdapter() from bootstrap.ts.',
    );
  }
}

/** Public outside production only: the one stated public exception (design D3). */
function setUpApiDocs(app: NestExpressApplication): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('WhiteBank Lending API')
      .setDescription('Staff lending API. Simulated services and synthetic data only.')
      .addBearerAuth()
      .build(),
  );
  // SwaggerModule.setup takes the mount path without its leading slash.
  SwaggerModule.setup(API_DOCS_PATH.replace(/^\//, ''), app, document);
}
