import { ApplicationStatus, Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApplicationLifecycle } from './application-lifecycle';
import { CaseEvent } from './case-event.entity';
import { CaseEventsRepository } from './case-events.repository';
import type * as TransitionsModule from './transitions';
import type { ApplicationTransition, TransitionGuard } from './transitions';

const guard = jest.fn<ReturnType<TransitionGuard>, Parameters<TransitionGuard>>();

// Adds one guarded row to the real table, to prove the hook is called. This release ships no guards.
jest.mock('./transitions', () => {
  const actual = jest.requireActual<typeof TransitionsModule>('./transitions');
  const table: readonly ApplicationTransition[] = [
    ...actual.APPLICATION_TRANSITIONS,
    {
      from: ApplicationStatus.Referred,
      to: ApplicationStatus.Declined,
      actor: [Role.Approver],
      guard: (context) => guard(context),
    },
  ];
  return { ...actual, findTransition: (from: ApplicationStatus | null, to: ApplicationStatus) => actual.findTransition(from, to, table) };
});

describe('ApplicationLifecycle guards', () => {
  let dataSource: DataSource;
  let lifecycle: ApplicationLifecycle;
  let applicationId: string;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    lifecycle = new ApplicationLifecycle(
      new ApplicationsRepository(dataSource.getRepository(Application)),
      new CaseEventsRepository(dataSource.getRepository(CaseEvent)),
    );
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    guard.mockReset();
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
    const [row]: { id: string }[] = await dataSource.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
         amount, tenor_months, declared_monthly_income, verified_monthly_income, status, submission_key,
         submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, $6, 24, 65000, 65000, 'REFERRED', gen_random_uuid(), 'f', $7)
       RETURNING id`,
      [
        SEED_IDS.tenant,
        SEED_IDS.applicants.mariaSantos,
        SEED_IDS.personalLoanV1,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        toDecimal('250000.00').toFixed(2),
        SEED_IDS.staff.paoloTan,
      ],
    );
    applicationId = (row as { id: string }).id;
  });

  const approver = { type: 'staff', userId: SEED_IDS.staff.rinaAquino, role: Role.Approver } as const;
  const request = (actor: typeof approver | { type: 'system' }) => ({
    applicationId,
    tenantId: SEED_IDS.tenant,
    from: ApplicationStatus.Referred,
    to: ApplicationStatus.Declined,
    actor,
    expectedVersion: 1,
    reason: 'Declined by the approver.',
  });

  it('runs after the actor check with the stored application and the caller\'s transaction, then applies the move', async () => {
    guard.mockResolvedValue(undefined);

    const moved = await dataSource.transaction((manager) => lifecycle.move(manager, request(approver)));

    expect(moved.version).toBe(2);
    expect(guard).toHaveBeenCalledTimes(1);
    const context = guard.mock.calls[0]?.[0];
    expect(context?.application).toMatchObject({ id: applicationId, status: 'REFERRED', version: 1 });
    expect(context?.actor).toEqual(approver);
    expect(context?.to).toBe('DECLINED');
  });

  it('refuses the move and writes nothing when the guard throws', async () => {
    guard.mockRejectedValue(new Error('guard refused'));

    await expect(dataSource.transaction((manager) => lifecycle.move(manager, request(approver)))).rejects.toThrow(
      'guard refused',
    );

    const [row]: { status: string; version: number }[] = await dataSource.query(
      'SELECT status, version FROM applications WHERE id = $1',
      [applicationId],
    );
    expect(row).toEqual({ status: 'REFERRED', version: 1 });
    expect(await dataSource.query('SELECT 1 FROM case_events')).toHaveLength(0);
  });

  it('does not run the guard for the wrong actor', async () => {
    await expect(
      dataSource.transaction((manager) => lifecycle.move(manager, request({ type: 'system' }))),
    ).rejects.toThrow();

    expect(guard).not.toHaveBeenCalled();
  });
});
