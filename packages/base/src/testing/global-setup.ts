import { prepareTestDatabase } from './test-database';

/** Jest globalSetup: migrate the test database once per run. */
export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase();
}
