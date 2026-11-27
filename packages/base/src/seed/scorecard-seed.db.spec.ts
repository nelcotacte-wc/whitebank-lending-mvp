import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from '../database/database-config';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import { runSeed } from './run-seed';
import { SEED_IDS } from './seed-ids';

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const PERMISSION = /permission denied|must be owner|insufficient privilege/i;

describe('scorecard v1 in the seed (seed-data spec)', () => {
  let owner: DataSource;
  let appLogin: DataSource;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
  });

  afterAll(async () => {
    await appLogin.destroy();
    await owner.destroy();
  });

  async function scorecardRows(): Promise<unknown[]> {
    return owner.query('SELECT to_jsonb(s) AS row FROM scorecards s ORDER BY id');
  }

  it('Scorecard v1 content: exactly one scorecard, version v1, for personal loan version 1', async () => {
    const rows: { id: string; loan_product_id: string; version: string }[] = await owner.query(
      'SELECT id, loan_product_id, version FROM scorecards',
    );

    expect(rows).toEqual([{ id: SEED_IDS.scorecardV1, loan_product_id: SEED_IDS.personalLoanV1, version: 'v1' }]);
  });

  it('Scorecard v1 content: exact points, bands, income multiple and rounding step', async () => {
    const rows: { definition: unknown }[] = await owner.query('SELECT definition FROM scorecards WHERE id = $1', [
      SEED_IDS.scorecardV1,
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]?.definition).toEqual({
      basePoints: 552,
      creditHistory: { pointsPerYear: 10, maxYears: 8 },
      fileDepth: { full: 45, thin: 5, none: -10 },
      debtToIncome: [
        { below: '0.25', points: 45 },
        { below: '0.35', points: 25 },
        { below: '0.45', points: 0 },
        { below: null, points: -35 },
      ],
      employment: { employed: 30, self_employed: 0 },
      recentMissedPayment: { yes: -40, no: 0 },
      recommendedAmount: { incomeMultiple: '4', roundDownTo: '10000.00' },
    });
  });

  it('Scorecard v1 content: ratio boundaries, income multiple and rounding step are stored as decimal strings, not numbers', async () => {
    const rows: { below_types: string[]; multiple_type: string; step_type: string }[] = await owner.query(
      `SELECT ARRAY(SELECT jsonb_typeof(band->'below') FROM jsonb_array_elements(definition->'debtToIncome') band) AS below_types,
              jsonb_typeof(definition->'recommendedAmount'->'incomeMultiple') AS multiple_type,
              jsonb_typeof(definition->'recommendedAmount'->'roundDownTo') AS step_type
         FROM scorecards WHERE id = $1`,
      [SEED_IDS.scorecardV1],
    );

    expect(rows[0]).toEqual({
      below_types: ['string', 'string', 'string', 'null'],
      multiple_type: 'string',
      step_type: 'string',
    });
  });

  it('Tenant id on every record: the scorecard carries the WhiteBank tenant id', async () => {
    const rows: { tenant_id: string }[] = await owner.query('SELECT DISTINCT tenant_id FROM scorecards');

    expect(rows.map((row) => row.tenant_id)).toEqual([SEED_IDS.tenant]);
  });

  it('Tenant id on every record: a scorecard without a tenant id is refused', async () => {
    await expect(
      owner.query(
        `INSERT INTO scorecards (loan_product_id, version, definition)
         VALUES ($1, 'v2', '{}'::jsonb)`,
        [SEED_IDS.personalLoanV1],
      ),
    ).rejects.toThrow(/null value in column "tenant_id"/);
    expect(await owner.query('SELECT 1 FROM scorecards')).toHaveLength(1);
  });

  it('refuses a second scorecard with the same version for the same product version', async () => {
    await expect(
      owner.query(
        `INSERT INTO scorecards (tenant_id, loan_product_id, version, definition)
         VALUES ($1, $2, 'v1', '{}'::jsonb)`,
        [SEED_IDS.tenant, SEED_IDS.personalLoanV1],
      ),
    ).rejects.toThrow(/duplicate key value/);
  });

  it('Editing scorecard v1 is refused: an update of its content', async () => {
    const before = await scorecardRows();

    await expect(
      owner.query(`UPDATE scorecards SET definition = '{}'::jsonb WHERE id = $1`, [SEED_IDS.scorecardV1]),
    ).rejects.toThrow(/immutable/);

    expect(await scorecardRows()).toEqual(before);
  });

  it('Editing scorecard v1 is refused: an update of its version label', async () => {
    const before = await scorecardRows();

    await expect(owner.query(`UPDATE scorecards SET version = 'v9' WHERE id = $1`, [SEED_IDS.scorecardV1])).rejects.toThrow(
      /immutable/,
    );

    expect(await scorecardRows()).toEqual(before);
  });

  it('Editing scorecard v1 is refused: a delete', async () => {
    const before = await scorecardRows();

    await expect(owner.query('DELETE FROM scorecards WHERE id = $1', [SEED_IDS.scorecardV1])).rejects.toThrow(/immutable/);

    expect(await scorecardRows()).toEqual(before);
  });

  it("The API's database login cannot change published versions: update of a scorecard is refused with a permission error", async () => {
    const before = await scorecardRows();

    await expect(appLogin.query(`UPDATE scorecards SET definition = '{}'::jsonb`)).rejects.toThrow(PERMISSION);

    expect(await scorecardRows()).toEqual(before);
  });

  it("The API's database login cannot change published versions: delete of a scorecard is refused with a permission error", async () => {
    const before = await scorecardRows();

    await expect(appLogin.query('DELETE FROM scorecards')).rejects.toThrow(PERMISSION);

    expect(await scorecardRows()).toEqual(before);
  });

  it("The API's database login cannot change published versions: truncate of scorecards is refused with a permission error", async () => {
    const before = await scorecardRows();

    await expect(appLogin.query('TRUNCATE scorecards')).rejects.toThrow(PERMISSION);
    await expect(appLogin.query('TRUNCATE scorecards CASCADE')).rejects.toThrow(PERMISSION);

    expect(await scorecardRows()).toEqual(before);
  });

  it("The API's database login cannot change published versions: it cannot insert a scorecard either", async () => {
    await expect(
      appLogin.query(
        `INSERT INTO scorecards (tenant_id, loan_product_id, version, definition) VALUES ($1, $2, 'v2', '{}'::jsonb)`,
        [SEED_IDS.tenant, SEED_IDS.personalLoanV1],
      ),
    ).rejects.toThrow(PERMISSION);
  });

  it('the API login can still read scorecard v1', async () => {
    const rows: { version: string }[] = await appLogin.query('SELECT version FROM scorecards');

    expect(rows).toEqual([{ version: 'v1' }]);
  });

  it('Second run is a no-op: the scorecard row is identical after seeding again', async () => {
    const before = await scorecardRows();

    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });

    expect(await scorecardRows()).toEqual(before);
    expect(before).toHaveLength(1);
  });

  it('Second run is a no-op: seeding on a fresh database twice leaves one scorecard with unchanged content', async () => {
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
    const first = await scorecardRows();
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });

    expect(await scorecardRows()).toEqual(first);
    expect(first).toHaveLength(1);
  });
});
