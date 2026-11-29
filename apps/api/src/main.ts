import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { APP_CREATE_OPTIONS, configureApp, createHttpAdapter } from './bootstrap';
import { ConfigError, loadAppConfig } from './config/app-config';
import { createAppLogger, describeError } from './logging/app-logger';

async function bootstrap(): Promise<void> {
  const config = loadAppConfig(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), createHttpAdapter(), {
    ...APP_CREATE_OPTIONS,
    logger: createAppLogger(),
  });
  configureApp(app, config);
  const logger = new Logger('Bootstrap');
  if (config.jwtSecretGenerated) {
    // The key itself is never logged.
    logger.warn('JWT_SECRET is not set, so this process uses a random signing key. Sessions end when the API restarts.');
  }
  await app.listen(config.port);
  logger.log(`API listening on port ${config.port} (${config.environment})`);
}

bootstrap().catch((error: unknown) => {
  // Before the app exists the default logger is all there is; use the same JSON format.
  Logger.overrideLogger(createAppLogger());
  const logger = new Logger('Bootstrap');
  if (error instanceof ConfigError) {
    logger.error(error.message);
  } else {
    const { errorName, errorMessage } = describeError(error);
    logger.error(`API failed to start. ${errorName}: ${errorMessage}`);
  }
  process.exit(1);
});
