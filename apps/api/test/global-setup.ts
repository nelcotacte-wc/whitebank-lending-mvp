import { prepareTestDatabase } from '@whitebank-lending-mvp/base/testing';

/** Jest globalSetup: create and migrate the test database once per run. */
export default async function globalSetup(): Promise<void> {
  await prepareTestDatabase();
}
