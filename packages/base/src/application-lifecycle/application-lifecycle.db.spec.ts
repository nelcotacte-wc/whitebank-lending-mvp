import {
  ApplicationStatus,
  ConcurrentUpdateError,
  InvalidStatusTransitionError,
  Role,
  RoleNotAllowedError,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import type { DataSource, EntityManager } from 'typeorm';
import { Application } from '../applications/application.entity';
import { ApplicationsRepository, type NewApplication } from '../applications/applications.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApplicationLifecycle, type MoveApplication } from './application-lifecycle';
import { CaseEvent } from './case-event.entity';
import { CaseEventsRepository } from './case-events.repository';
import type { LifecycleActor } from './transitions';

const paolo: LifecycleActor = { type: 'staff', userId: SEED_IDS.staff.paoloTan, role: Role.LoanOfficer };
const rina: LifecycleActor = { type: 'staff', userId: SEED_IDS.staff.rinaAquino, role: Role.Approver };
const system: LifecycleActor = { type: 'system' };

describe('ApplicationLifecycle (application-lifecycle spec, database)', () => {
  let dataSource: DataSource;
  let lifecycle: ApplicationLifecycle;
  let events: CaseEventsRepository;
  let keySeed = 0;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    events = new CaseEventsRepository(dataSource.getRepository(CaseEvent));
    lifecycle = new ApplicationLifecycle(new ApplicationsRepository(dataSource.getRepository(Application)), events);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  function newApplication(applicantId: string = SEED_IDS.applicants.mariaSantos): NewApplication {
    keySeed += 1;
    return {
      tenantId: SEED_IDS.tenant,
      applicantId,
      loanProductId: SEED_IDS.personalLoanV1,
      productCode: 'PL',
      ruleSetId: SEED_IDS.ruleSetV1,
      scorecardId: SEED_IDS.scorecardV1,
      amount: toDecimal('250000.00'),
      tenorMonths: 24,
      declaredMonthlyIncome: toDecimal('65000.00'),
      verifiedMonthlyIncome: toDecimal('65000.00'),
      submissionKey: `00000000-0000-4000-8000-${String(keySeed).padStart(12, '0')}`,
      submissionFingerprint: 'f'.repeat(64),
      createdBy: SEED_IDS.staff.paoloTan,
    };
  }

  const inTransaction = <T>(work: (manager: EntityManager) => Promise<T>): Promise<T> =>
    dataSource.transaction(work);

  async function createDraft(): Promise<{ id: string; version: number }> {
    const created = await inTransaction((manager) =>
      lifecycle.create(manager, { application: newApplication(), actor: paolo, reason: 'Application captured.' }),
    );
    return { id: created.application.id, version: created.version };
  }

  async function createSubmitted(): Promise<{ id: string; version: number }> {
    const { id, version } = await createDraft();
    const moved = await inTransaction((manager) =>
      lifecycle.move(manager, move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, version)),
    );
    return { id, version: moved.version };
  }

  function move(
    applicationId: string,
    from: ApplicationStatus,
    to: ApplicationStatus,
    actor: LifecycleActor,
    expectedVersion: number,
    extra: Partial<MoveApplication> = {},
  ): MoveApplication {
    return {
      applicationId,
      tenantId: SEED_IDS.tenant,
      from,
      to,
      actor,
      expectedVersion,
      reason: `Moved to ${to}.`,
      ...extra,
    };
  }

  async function stored(id: string): Promise<{ status: string; version: number }> {
    const [row]: { status: string; version: number }[] = await dataSource.query(
      'SELECT status, version FROM applications WHERE id = $1',
      [id],
    );
    return row as { status: string; version: number };
  }

  describe('create', () => {
    it('inserts at DRAFT, version 1, and appends history entry 1 by the staff actor', async () => {
      const created = await inTransaction((manager) =>
        lifecycle.create(manager, {
          application: newApplication(),
          actor: paolo,
          reason: 'Application captured.',
          changes: { amount: { before: null, after: '250000.00' } },
        }),
      );

      expect(created.version).toBe(1);
      expect(created.sequence).toBe(1);
      expect(created.application).toMatchObject({ status: 'DRAFT', version: 1, reference: 'APP-1001' });

      const history = await events.listForApplication(created.application.id);
      expect(history).toHaveLength(1);
      expect(history[0]).toMatchObject({
        sequence: 1,
        actorType: 'staff',
        actorUserId: SEED_IDS.staff.paoloTan,
        actorRole: 'loan_officer',
        fromStatus: null,
        toStatus: 'DRAFT',
        reason: 'Application captured.',
        changes: { amount: { before: null, after: '250000.00' } },
      });
    });

    it('refuses a staff role the table does not name, and writes no application or history', async () => {
      await expect(
        inTransaction((manager) =>
          lifecycle.create(manager, { application: newApplication(), actor: rina, reason: 'Application captured.' }),
        ),
      ).rejects.toBeInstanceOf(RoleNotAllowedError);

      expect(await dataSource.query('SELECT 1 FROM applications')).toHaveLength(0);
      expect(await dataSource.query('SELECT 1 FROM case_events')).toHaveLength(0);
    });

    it('refuses the system for a creation reserved for staff', async () => {
      await expect(
        inTransaction((manager) =>
          lifecycle.create(manager, { application: newApplication(), actor: system, reason: 'Application captured.' }),
        ),
      ).rejects.toThrow('reserved for staff');

      expect(await dataSource.query('SELECT 1 FROM applications')).toHaveLength(0);
    });
  });

  describe('move', () => {
    it('applies a listed move, bumps the version and appends the next history entry with before and after', async () => {
      const { id, version } = await createDraft();

      const moved = await inTransaction((manager) =>
        lifecycle.move(
          manager,
          move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, version, {
            reason: 'Submitted for the automated decision.',
            changes: { status: { before: 'DRAFT', after: 'SUBMITTED' } },
          }),
        ),
      );

      expect(moved).toEqual({ version: 2, sequence: 2 });
      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
      const history = await events.listForApplication(id);
      expect(history.map((e) => [e.sequence, e.fromStatus, e.toStatus])).toEqual([
        [1, null, 'DRAFT'],
        [2, 'DRAFT', 'SUBMITTED'],
      ]);
      expect(history[1]).toMatchObject({
        actorType: 'staff',
        actorRole: 'loan_officer',
        reason: 'Submitted for the automated decision.',
        changes: { status: { before: 'DRAFT', after: 'SUBMITTED' } },
      });
    });

    it('records a system move without a user or role, and sets updated_at', async () => {
      const { id, version } = await createSubmitted();
      const [{ updated_at: before }] = await dataSource.query('SELECT updated_at FROM applications WHERE id = $1', [id]);
      await new Promise((resolve) => setTimeout(resolve, 20));

      const moved = await inTransaction((manager) =>
        lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, version)),
      );

      expect(moved).toEqual({ version: 3, sequence: 3 });
      const history = await events.listForApplication(id);
      expect(history[2]).toMatchObject({ actorType: 'system', actorUserId: null, actorRole: null, changes: {} });
      const [{ updated_at: after }] = await dataSource.query('SELECT updated_at FROM applications WHERE id = $1', [id]);
      expect(new Date(after).getTime()).toBeGreaterThan(new Date(before).getTime());
    });

    it('refuses a move that is not in the table (skips the lifecycle) and leaves status, version and history', async () => {
      const { id, version } = await createSubmitted();
      await inTransaction((manager) =>
        lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, version)),
      );

      await expect(
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.AutoApproved, ApplicationStatus.Booked, system, 3)),
        ),
      ).rejects.toBeInstanceOf(InvalidStatusTransitionError);

      expect(await stored(id)).toEqual({ status: 'AUTO_APPROVED', version: 3 });
      expect(await events.listForApplication(id)).toHaveLength(3);
    });

    it('refuses a staff user making a system move with 403 and leaves the application SUBMITTED', async () => {
      const { id, version } = await createSubmitted();

      await expect(
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, paolo, version)),
        ),
      ).rejects.toBeInstanceOf(RoleNotAllowedError);

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
      expect(await events.listForApplication(id)).toHaveLength(2);
    });

    it('refuses the wrong staff role on a staff move', async () => {
      const { id, version } = await createDraft();

      await expect(
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, rina, version)),
        ),
      ).rejects.toBeInstanceOf(RoleNotAllowedError);

      expect(await stored(id)).toEqual({ status: 'DRAFT', version: 1 });
    });

    it('refuses a move from a stale version with CONCURRENT_UPDATE and a reload hint, changing nothing', async () => {
      const { id } = await createSubmitted();

      const attempt = inTransaction((manager) =>
        lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 1)),
      );

      await expect(attempt).rejects.toBeInstanceOf(ConcurrentUpdateError);
      await expect(attempt).rejects.toThrow(/Reload the case/);
      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
      expect(await events.listForApplication(id)).toHaveLength(2);
    });

    it('refuses a move whose from does not match the stored status at the caller\'s version', async () => {
      const { id, version } = await createDraft();

      await expect(
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.Referred, system, version)),
        ),
      ).rejects.toBeInstanceOf(InvalidStatusTransitionError);

      expect(await stored(id)).toEqual({ status: 'DRAFT', version: 1 });
      expect(await events.listForApplication(id)).toHaveLength(1);
    });

    it('applies exactly one of two concurrent moves from the same version; the other gets CONCURRENT_UPDATE', async () => {
      const { id, version } = await createSubmitted();

      const results = await Promise.allSettled([
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, version)),
        ),
        inTransaction((manager) =>
          lifecycle.move(manager, move(id, ApplicationStatus.Submitted, ApplicationStatus.Referred, system, version)),
        ),
      ]);

      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(rejected).toHaveLength(1);
      expect(rejected[0]?.reason).toBeInstanceOf(ConcurrentUpdateError);
      expect((await stored(id)).version).toBe(3);
      const history = await events.listForApplication(id);
      expect(history.filter((e) => e.fromStatus === 'SUBMITTED')).toHaveLength(1);
    });

    it('rolls the move back when the history entry cannot be written', async () => {
      const { id, version } = await createSubmitted();
      const failing = new CaseEventsRepository(dataSource.getRepository(CaseEvent));
      jest.spyOn(failing, 'append').mockRejectedValueOnce(new Error('history write failed'));
      const lifecycleWithFailingHistory = new ApplicationLifecycle(
        new ApplicationsRepository(dataSource.getRepository(Application)),
        failing,
      );

      await expect(
        inTransaction((manager) =>
          lifecycleWithFailingHistory.move(
            manager,
            move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, version),
          ),
        ),
      ).rejects.toThrow('history write failed');

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
      expect(await events.listForApplication(id)).toHaveLength(2);
    });

    it('does not open a transaction of its own: a rollback by the caller undoes the move and its history', async () => {
      const { id, version } = await createSubmitted();
      const rollback = new Error('caller rolls back');

      await expect(
        inTransaction(async (manager) => {
          await lifecycle.move(
            manager,
            move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoDeclined, system, version),
          );
          throw rollback;
        }),
      ).rejects.toBe(rollback);

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
      expect(await events.listForApplication(id)).toHaveLength(2);
    });

    it('does not move an application of another tenant', async () => {
      const { id, version } = await createSubmitted();

      await expect(
        inTransaction((manager) =>
          lifecycle.move(manager, {
            ...move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, version),
            tenantId: '00000000-0000-4000-8000-0000000000ff',
          }),
        ),
      ).rejects.toThrow('does not exist in this tenant');

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: 2 });
    });
  });

  describe('raiseVersion (AIM-27: a re-check raises the version and writes no history entry)', () => {
    const bump = (id: string, expectedVersion: number, status: ApplicationStatus = ApplicationStatus.Submitted) =>
      inTransaction((manager) =>
        lifecycle.raiseVersion(manager, { applicationId: id, tenantId: SEED_IDS.tenant, status, expectedVersion }),
      );

    it('raises the version by one, keeps the status and writes no history entry', async () => {
      const { id, version } = await createSubmitted();
      const entries = await events.listForApplication(id);

      await expect(bump(id, version)).resolves.toBeUndefined();

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: version + 1 });
      expect(await events.listForApplication(id)).toHaveLength(entries.length);
    });

    it('refuses a stale version with ConcurrentUpdateError and changes nothing', async () => {
      const { id, version } = await createSubmitted();

      await expect(bump(id, version - 1)).rejects.toBeInstanceOf(ConcurrentUpdateError);

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version });
    });

    it('refuses a case that is in another status than the caller read', async () => {
      const { id, version } = await createSubmitted();

      await expect(bump(id, version, ApplicationStatus.Referred)).rejects.toBeInstanceOf(ConcurrentUpdateError);

      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version });
    });

    it('lets exactly one of two bumps from the same version win', async () => {
      const { id, version } = await createSubmitted();

      const results = await Promise.allSettled([bump(id, version), bump(id, version)]);

      expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect(await stored(id)).toEqual({ status: 'SUBMITTED', version: version + 1 });
    });
  });
});
