import { Logger } from '@nestjs/common';
import { buildDataSourceOptions, ensureAppRole, runSeed } from '@whitebank-lending-mvp/base';
import { DataSource } from 'typeorm';
import { ConfigError, type DatabaseCommandConfig, loadDatabaseCommandConfig } from '../config/app-config';
import { createAppLogger, describeError } from '../logging/app-logger';

export const DatabaseStep = { AppRole: 'app-role', Migrate: 'migrate', Seed: 'seed' } as const;
export type DatabaseStep = (typeof DatabaseStep)[keyof typeof DatabaseStep];

/**
 * Runs the given steps in order against one owner connection: the API's login,
 * migrations (each in its own transaction), then the seed. Throws on the first
 * failure.
 */
export async function runDatabaseSteps(
  config: DatabaseCommandConfig,
  steps: readonly DatabaseStep[],
  logger = new Logger('Database'),
): Promise<void> {
  const dataSource = await new DataSource(buildDataSourceOptions(config.database)).initialize();
  try {
    for (const step of steps) {
      await runStep(dataSource, config, step, logger);
    }
  } finally {
    await dataSource.destroy();
  }
}

async function runStep(dataSource: DataSource, config: DatabaseCommandConfig, step: DatabaseStep, logger: Logger): Promise<void> {
  switch (step) {
    case DatabaseStep.AppRole:
      await ensureAppRole(dataSource, config.appRole);
      logger.log(`Database login ${config.appRole.username} is ready`);
      return;
    case DatabaseStep.Migrate: {
      const applied = await dataSource.runMigrations({ transaction: 'each' });
      logger.log(`Applied ${applied.length} migration(s)`);
      return;
    }
    case DatabaseStep.Seed:
      await runSeed(dataSource, { demoPassword: config.seedDemoPassword, environment: config.environment });
      logger.log('Seed loaded (existing rows left unchanged)');
      return;
    default: {
      const unknown: never = step;
      throw new Error(`Unknown step ${String(unknown)}`);
    }
  }
}

/** Entry point shared by the migrate, seed and prepare-database commands. */
export async function runDatabaseCommand(name: string, steps: readonly DatabaseStep[]): Promise<void> {
  Logger.overrideLogger(createAppLogger());
  const logger = new Logger(name);
  try {
    await runDatabaseSteps(loadDatabaseCommandConfig(process.env), steps, logger);
    logger.log('Done');
  } catch (error) {
    if (error instanceof ConfigError) {
      logger.error(error.message);
    } else {
      const { errorName, errorMessage } = describeError(error);
      logger.error(`${name} failed. ${errorName}: ${errorMessage}`);
    }
    process.exitCode = 1;
  }
}
