import { type INestApplication, type NestApplicationOptions, VersioningType } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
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

/**
 * Everything main.ts and the tests apply to the Nest app. Refuses to continue if
 * any route lacks an access rule (design D3).
 */
export function configureApp(nestApp: INestApplication, config: AppConfig): void {
  const app = nestApp as NestExpressApplication;
  const problems = auditRouteAccess(nestApp);
  if (problems.length > 0) {
    throw new Error(`Routes without a valid access rule: ${problems.map((p) => `${p.route} ${p.problem}`).join('; ')}`);
  }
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
