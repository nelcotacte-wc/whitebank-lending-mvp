import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DataSource } from 'typeorm';
import { type AppRoleCredentials, ensureAppRole } from '../database/app-role';
import { buildDataSourceOptions, type DatabaseConfig } from '../database/database-config';

const SEEDED_TABLES = [
  'simulated_service_mode_changes',
  'booking_attempts',
  'booking_request_outcomes',
  'booking_checks',
  'bookings',
  'offer_acceptances',
  'offers',
  'approval_decisions',
  'recommendations',
  'decision_records',
  'case_events',
  'application_consents',
  'applications',
  'scorecards',
  'rule_sets',
  'loan_product_grade_rates',
  'loan_products',
  'applicants',
  'approval_authorities',
  'staff_users',
  'tenants',
];

/** Loads .env.example (never .env) so tests run with the documented dev values. */
export function loadExampleEnv(): void {
  let folder = __dirname;
  while (!existsSync(join(folder, 'pnpm-workspace.yaml'))) {
    const parent = dirname(folder);
    if (parent === folder) {
      throw new Error('Could not find the repository root (pnpm-workspace.yaml)');
    }
    folder = parent;
  }
  process.loadEnvFile(join(folder, '.env.example'));
}

/** The owner login (migrations, reset, seed): DB_* from .env.example, database TEST_DB_NAME or whitebank_test. */
export function testDatabaseConfig(): DatabaseConfig {
  loadExampleEnv();
  return {
    host: required('DB_HOST'),
    port: Number(required('DB_PORT')),
    username: required('DB_USER'),
    password: required('DB_PASSWORD'),
    database: process.env.TEST_DB_NAME ?? 'whitebank_test',
  };
}

/** The limited login the API uses: DB_APP_USER and DB_APP_PASSWORD, same host and test database. */
export function testAppRoleCredentials(): AppRoleCredentials {
  loadExampleEnv();
  return { username: required('DB_APP_USER'), password: required('DB_APP_PASSWORD') };
}

/** Connection settings for the API under test: the limited login on the test database. */
export function testAppDatabaseConfig(): DatabaseConfig {
  const { username, password } = testAppRoleCredentials();
  return { ...testDatabaseConfig(), username, password };
}

/** An owner connection, for reset, seed and test set-up the limited login may not do. */
export async function connectTestDatabase(): Promise<DataSource> {
  return new DataSource(buildDataSourceOptions(testDatabaseConfig())).initialize();
}

/** Creates the test database and the API's limited login if missing, then applies every migration. */
export async function prepareTestDatabase(): Promise<void> {
  const config = testDatabaseConfig();
  const admin = await new DataSource({ ...buildDataSourceOptions({ ...config, database: 'postgres' }), entities: [], migrations: [] }).initialize();
  try {
    await ensureAppRole(admin, testAppRoleCredentials());
    const existing: unknown[] = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [config.database]);
    if (existing.length === 0) {
      await admin.query(`CREATE DATABASE "${config.database.replaceAll('"', '')}"`);
    }
  } finally {
    await admin.destroy();
  }
  const dataSource = await connectTestDatabase();
  try {
    await dataSource.runMigrations({ transaction: 'each' });
  } finally {
    await dataSource.destroy();
  }
}

/** Empties every seeded table. TRUNCATE bypasses the immutability row triggers. */
export async function truncateAll(dataSource: DataSource): Promise<void> {
  await dataSource.query(`TRUNCATE ${SEEDED_TABLES.join(', ')} RESTART IDENTITY CASCADE`);
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set; tests read it from .env.example`);
  }
  return value;
}
