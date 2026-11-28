import { randomUUID } from 'node:crypto';
import {
  ApplicationStatus,
  DomainError,
  PROBLEMS,
  type ProblemCode,
  ProblemCode as Problem,
  Role,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { DataSource } from 'typeorm';
import { Application, ApplicationsRepository, type NewApplication } from '../applications';
import { buildDataSourceOptions } from '../database/database-config';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, testAppDatabaseConfig, truncateAll } from '../testing/test-database';
import {
  APPLICATION_TRANSITIONS,
  ApplicationLifecycle,
  CaseEvent,
  CaseEventsRepository,
  findTransition,
  type LifecycleActor,
} from './index';

// Scenarios of openspec/changes/aim-2-3-capture-and-decide/specs/application-lifecycle/spec.md, with the transition
// table as openspec/changes/aim-4-5-6-recommend-approve-accept/specs/application-lifecycle/spec.md modifies it.
// The lifecycle runs on the API's limited database login, like production; set-up and reads use the owner login.

const DEMO_PASSWORD = 'WhiteBank-Demo-2026';
const ALL_STATUSES: readonly ApplicationStatus[] = Object.values(ApplicationStatus);
const ALL_ROLES: readonly Role[] = Object.values(Role);

const paolo: LifecycleActor = { type: 'staff', userId: SEED_IDS.staff.paoloTan, role: Role.LoanOfficer };
const rina: LifecycleActor = { type: 'staff', userId: SEED_IDS.staff.rinaAquino, role: Role.Approver };
const system: LifecycleActor = { type: 'system' };

function staff(role: Role): LifecycleActor {
  return { type: 'staff', userId: SEED_IDS.staff.paoloTan, role };
}

/** The first row of a query result; fails the test if the query returned none. */
function firstRow<T>(rows: readonly T[]): T {
  const [first] = rows;
  if (first === undefined) {
    throw new Error('Expected the query to return a row');
  }
  return first;
}

/** Resolves with what the promise rejected with; fails if it resolved. */
async function rejection(action: Promise<unknown>): Promise<unknown> {
  const outcome = await action.then(
    () => ({ rejected: false as const }),
    (error: unknown) => ({ rejected: true as const, error }),
  );
  if (!outcome.rejected) {
    throw new Error('Expected the move to be refused, but it was applied');
  }
  return outcome.error;
}

function expectProblem(error: unknown, code: ProblemCode, httpStatus: number): void {
  expect(error).toBeInstanceOf(DomainError);
  expect(error).toMatchObject({ code });
  expect(PROBLEMS[code].status).toBe(httpStatus);
}

/** Lets `parties` concurrent callers all reach the gate before any of them goes on. */
function gate(parties: number): () => Promise<void> {
  let arrived = 0;
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return () => {
    arrived += 1;
    if (arrived === parties) {
      open();
    }
    return opened;
  };
}

describe('application lifecycle scenarios (application-lifecycle spec)', () => {
  let owner: DataSource;
  let appLogin: DataSource;
  let lifecycle: ApplicationLifecycle;

  beforeAll(async () => {
    owner = await connectTestDatabase();
    appLogin = await new DataSource(buildDataSourceOptions(testAppDatabaseConfig())).initialize();
    await truncateAll(owner);
    await runSeed(owner, { demoPassword: DEMO_PASSWORD, environment: 'development' });
    lifecycle = new ApplicationLifecycle(
      new ApplicationsRepository(appLogin.getRepository(Application)),
      new CaseEventsRepository(appLogin.getRepository(CaseEvent)),
    );
  });

  afterAll(async () => {
    await appLogin.destroy();
    await owner.destroy();
  });

  beforeEach(async () => {
    await owner.query('DROP TRIGGER IF EXISTS qa_refuse_case_events ON case_events');
    // TRUNCATE bypasses the immutability triggers; the cascade reaches history, consents and decision records.
    await owner.query('TRUNCATE applications CASCADE');
  });

  afterEach(async () => {
    await owner.query('DROP TRIGGER IF EXISTS qa_refuse_case_events ON case_events');
  });

  async function insertApplication(status: ApplicationStatus, version = 1): Promise<string> {
    const rows: { id: string }[] = await owner.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                 amount, tenor_months, declared_monthly_income, verified_monthly_income, status,
                                 version, submission_key, submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, 150000.00, 24, 85000.00, 85000.00, $6, $7,
               gen_random_uuid(), 'synthetic-fingerprint', $8)
       RETURNING id`,
      [
        SEED_IDS.tenant,
        SEED_IDS.applicants.mariaSantos,
        SEED_IDS.personalLoanV1,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        status,
        version,
        SEED_IDS.staff.paoloTan,
      ],
    );
    return firstRow(rows).id;
  }

  /** History for an application, written by the owner so tests can start from a case that already has entries. */
  async function insertHistory(applicationId: string, sequence: number, from: ApplicationStatus | null, to: ApplicationStatus): Promise<void> {
    await owner.query(
      `INSERT INTO case_events (tenant_id, application_id, sequence, actor_type, actor_user_id, actor_role,
                                from_status, to_status, reason)
       VALUES ($1, $2, $3, 'staff', $4, 'loan_officer', $5, $6, 'Synthetic history')`,
      [SEED_IDS.tenant, applicationId, sequence, SEED_IDS.staff.paoloTan, from, to],
    );
  }

  async function snapshot(applicationId: string): Promise<{ status: string; version: number; history: number }> {
    const rows: { status: string; version: number; history: string }[] = await owner.query(
      `SELECT a.status, a.version, (SELECT count(*) FROM case_events e WHERE e.application_id = a.id) AS history
       FROM applications a WHERE a.id = $1`,
      [applicationId],
    );
    const row = firstRow(rows);
    return { status: row.status, version: row.version, history: Number(row.history) };
  }

  async function countRows(table: 'applications' | 'case_events'): Promise<number> {
    const rows: { n: string }[] = await owner.query(`SELECT count(*) AS n FROM ${table}`);
    return Number(firstRow(rows).n);
  }

  function newApplication(overrides: Partial<NewApplication> = {}): NewApplication {
    return {
      tenantId: SEED_IDS.tenant,
      applicantId: SEED_IDS.applicants.mariaSantos,
      loanProductId: SEED_IDS.personalLoanV1,
      productCode: 'PL',
      ruleSetId: SEED_IDS.ruleSetV1,
      scorecardId: SEED_IDS.scorecardV1,
      amount: toDecimal('150000.00'),
      tenorMonths: 24,
      declaredMonthlyIncome: toDecimal('85000.00'),
      verifiedMonthlyIncome: toDecimal('85000.00'),
      submissionKey: randomUUID(),
      submissionFingerprint: 'synthetic-fingerprint',
      createdBy: SEED_IDS.staff.paoloTan,
      ...overrides,
    };
  }

  function create(actor: LifecycleActor, reason = 'Application created', application = newApplication()) {
    return appLogin.transaction((manager) => lifecycle.create(manager, { application, actor, reason }));
  }

  function move(
    applicationId: string,
    from: ApplicationStatus,
    to: ApplicationStatus,
    actor: LifecycleActor,
    expectedVersion: number,
    reason = 'Synthetic move',
    tenantId: string = SEED_IDS.tenant,
  ) {
    return appLogin.transaction((manager) =>
      lifecycle.move(manager, { applicationId, tenantId, from, to, actor, expectedVersion, reason }),
    );
  }

  /** Asserts the move is refused with the code and status, and that status, version and history are as they were. */
  async function expectRefusedAndUnchanged(
    applicationId: string,
    attempt: Promise<unknown>,
    code: ProblemCode,
    httpStatus: number,
  ): Promise<void> {
    const before = await snapshot(applicationId);
    expectProblem(await rejection(attempt), code, httpStatus);
    expect(await snapshot(applicationId)).toEqual(before);
  }

  describe('The transition table for this release', () => {
    it('lists exactly the sixteen moves of the release with their actors', () => {
      const listed = APPLICATION_TRANSITIONS.map((row) => [row.from, row.to, row.actor]);

      expect(listed).toHaveLength(16);
      expect(listed).toEqual(
        expect.arrayContaining([
          [null, ApplicationStatus.Draft, [Role.LoanOfficer]],
          [ApplicationStatus.Draft, ApplicationStatus.Submitted, [Role.LoanOfficer]],
          [ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, 'system'],
          [ApplicationStatus.Submitted, ApplicationStatus.AutoDeclined, 'system'],
          [ApplicationStatus.Submitted, ApplicationStatus.Referred, 'system'],
          [ApplicationStatus.Referred, ApplicationStatus.Recommended, [Role.LoanOfficer]],
          [ApplicationStatus.Recommended, ApplicationStatus.Approved, [Role.Approver]],
          [ApplicationStatus.Recommended, ApplicationStatus.Declined, [Role.Approver]],
          [ApplicationStatus.Recommended, ApplicationStatus.Referred, [Role.Approver]],
          [ApplicationStatus.AutoApproved, ApplicationStatus.OfferAccepted, [Role.LoanOfficer]],
          [ApplicationStatus.Approved, ApplicationStatus.OfferAccepted, [Role.LoanOfficer]],
          [ApplicationStatus.OfferAccepted, ApplicationStatus.BookingPendingCheck, [Role.LoanOperations]],
          [ApplicationStatus.BookingPendingCheck, ApplicationStatus.Booked, [Role.LoanOperationsSupervisor]],
          [ApplicationStatus.BookingPendingCheck, ApplicationStatus.BookingFailed, [Role.LoanOperationsSupervisor]],
          [ApplicationStatus.BookingFailed, ApplicationStatus.Booked, [Role.LoanOperations]],
          [ApplicationStatus.Booked, ApplicationStatus.Disbursed, [Role.LoanOperationsSupervisor, Role.LoanOperations]],
        ]),
      );
    });

    it('lists no move twice', () => {
      const pairs = APPLICATION_TRANSITIONS.map((row) => `${row.from ?? '(new)'}->${row.to}`);

      expect(new Set(pairs).size).toBe(pairs.length);
    });

    it('finds no other move among all (from, to) pairs of the thirteen statuses', () => {
      const found: string[] = [];
      for (const from of [null, ...ALL_STATUSES]) {
        for (const to of ALL_STATUSES) {
          if (findTransition(from, to)) {
            found.push(`${from ?? '(new)'}->${to}`);
          }
        }
      }

      expect(found.sort()).toEqual(
        [
          '(new)->DRAFT',
          'DRAFT->SUBMITTED',
          'SUBMITTED->AUTO_APPROVED',
          'SUBMITTED->AUTO_DECLINED',
          'SUBMITTED->REFERRED',
          'REFERRED->RECOMMENDED',
          'RECOMMENDED->APPROVED',
          'RECOMMENDED->DECLINED',
          'RECOMMENDED->REFERRED',
          'AUTO_APPROVED->OFFER_ACCEPTED',
          'APPROVED->OFFER_ACCEPTED',
          'OFFER_ACCEPTED->BOOKING_PENDING_CHECK',
          'BOOKING_PENDING_CHECK->BOOKED',
          'BOOKING_PENDING_CHECK->BOOKING_FAILED',
          'BOOKING_FAILED->BOOKED',
          'BOOKED->DISBURSED',
        ].sort(),
      );
    });

    it('applies a listed move: a loan officer submits a draft and the version goes up by one', async () => {
      const id = await insertApplication(ApplicationStatus.Draft, 1);

      const moved = await move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, 1);

      expect(moved).toEqual({ version: 2, sequence: 1 });
      expect(await snapshot(id)).toEqual({ status: 'SUBMITTED', version: 2, history: 1 });
    });

    it('creates a draft at version 1 with history entry 1 by the loan officer', async () => {
      const created = await create(paolo);

      expect(created.version).toBe(1);
      expect(created.sequence).toBe(1);
      expect(created.application.status).toBe('DRAFT');
      const events = await owner.query(
        'SELECT from_status, to_status, actor_type, actor_user_id, actor_role, sequence FROM case_events WHERE application_id = $1',
        [created.application.id],
      );
      expect(events).toEqual([
        {
          from_status: null,
          to_status: 'DRAFT',
          actor_type: 'staff',
          actor_user_id: SEED_IDS.staff.paoloTan,
          actor_role: 'loan_officer',
          sequence: 1,
        },
      ]);
    });

    it('writes three history entries in order for a created, submitted and automatically decided application', async () => {
      const created = await create(paolo);
      const id = created.application.id;
      await move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, 1, 'Submitted for decision');
      await move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2, 'Auto-approved by decision record');

      const events: Record<string, unknown>[] = await owner.query(
        `SELECT sequence, from_status, to_status, actor_type, actor_user_id, actor_role
         FROM case_events WHERE application_id = $1 ORDER BY sequence`,
        [id],
      );
      expect(events).toEqual([
        { sequence: 1, from_status: null, to_status: 'DRAFT', actor_type: 'staff', actor_user_id: SEED_IDS.staff.paoloTan, actor_role: 'loan_officer' },
        { sequence: 2, from_status: 'DRAFT', to_status: 'SUBMITTED', actor_type: 'staff', actor_user_id: SEED_IDS.staff.paoloTan, actor_role: 'loan_officer' },
        { sequence: 3, from_status: 'SUBMITTED', to_status: 'AUTO_APPROVED', actor_type: 'system', actor_user_id: null, actor_role: null },
      ]);
      expect((await snapshot(id)).version).toBe(3);
    });
  });

  describe('Moves outside the table are refused with INVALID_STATUS_TRANSITION', () => {
    it('refuses a move that skips the lifecycle (AUTO_APPROVED to BOOKED) and changes nothing', async () => {
      const id = await insertApplication(ApplicationStatus.AutoApproved, 3);
      await insertHistory(id, 1, null, ApplicationStatus.Draft);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.AutoApproved, ApplicationStatus.Booked, system, 3),
        Problem.InvalidStatusTransition,
        409,
      );

      expect(await snapshot(id)).toEqual({ status: 'AUTO_APPROVED', version: 3, history: 1 });
    });

    it('refuses a move that skips the booking steps (OFFER_ACCEPTED to BOOKED) even for the role that owns the booking', async () => {
      const id = await insertApplication(ApplicationStatus.OfferAccepted, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.OfferAccepted, ApplicationStatus.Booked, staff(Role.LoanOperations), 3),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each([
      [ApplicationStatus.OfferAccepted, ApplicationStatus.Disbursed, Role.LoanOperations],
      [ApplicationStatus.BookingPendingCheck, ApplicationStatus.Disbursed, Role.LoanOperationsSupervisor],
      [ApplicationStatus.BookingFailed, ApplicationStatus.Disbursed, Role.LoanOperations],
    ])('refuses the move %s to %s by a %s, which the table does not list', async (from, to, role) => {
      const id = await insertApplication(from, 2);

      await expectRefusedAndUnchanged(id, move(id, from, to, staff(role), 2), Problem.InvalidStatusTransition, 409);
    });

    it.each([ApplicationStatus.AutoDeclined, ApplicationStatus.AutoApproved, ApplicationStatus.Referred])(
      'refuses deciding a finished application again: %s to REFERRED by the system',
      async (finished) => {
        const id = await insertApplication(finished, 3);

        await expectRefusedAndUnchanged(
          id,
          move(id, finished, ApplicationStatus.Referred, system, 3),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it('refuses approving a declined application (DECLINED to APPROVED) even by an approver', async () => {
      const id = await insertApplication(ApplicationStatus.Declined, 4);
      await insertHistory(id, 1, null, ApplicationStatus.Draft);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Declined, ApplicationStatus.Approved, rina, 4),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each(ALL_ROLES)('refuses approving a declined application when a %s tries it', async (role) => {
      const id = await insertApplication(ApplicationStatus.Declined, 4);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Declined, ApplicationStatus.Approved, staff(role), 4),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each([ApplicationStatus.Recommended, ApplicationStatus.Approved, ApplicationStatus.OfferAccepted])(
      'refuses reopening a declined application: DECLINED to %s',
      async (to) => {
        const id = await insertApplication(ApplicationStatus.Declined, 4);

        await expectRefusedAndUnchanged(
          id,
          move(id, ApplicationStatus.Declined, to, rina, 4),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it.each([ApplicationStatus.Approved, ApplicationStatus.OfferAccepted])(
      'refuses a referred application skipping the approver: REFERRED to %s even by an approver',
      async (to) => {
        const id = await insertApplication(ApplicationStatus.Referred, 3);
        await insertHistory(id, 1, null, ApplicationStatus.Draft);

        await expectRefusedAndUnchanged(
          id,
          move(id, ApplicationStatus.Referred, to, rina, 3),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it.each(ALL_ROLES)('refuses a referred application skipping the approver when a %s moves it to APPROVED', async (role) => {
      const id = await insertApplication(ApplicationStatus.Referred, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Referred, ApplicationStatus.Approved, staff(role), 3),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each(ALL_ROLES)('refuses a referred application being offer-accepted when a %s tries it', async (role) => {
      const id = await insertApplication(ApplicationStatus.Referred, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Referred, ApplicationStatus.OfferAccepted, staff(role), 3),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it('refuses the system moving a referred application to APPROVED or OFFER_ACCEPTED', async () => {
      const id = await insertApplication(ApplicationStatus.Referred, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Referred, ApplicationStatus.Approved, system, 3),
        Problem.InvalidStatusTransition,
        409,
      );
      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Referred, ApplicationStatus.OfferAccepted, system, 3),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it('refuses a finished declined application being decided again (DECLINED to REFERRED by the system)', async () => {
      const id = await insertApplication(ApplicationStatus.Declined, 4);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Declined, ApplicationStatus.Referred, system, 4),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each(ALL_STATUSES.filter((status) => status !== ApplicationStatus.Draft && status !== ApplicationStatus.Referred))(
      'refuses a move to RECOMMENDED out of %s (only REFERRED may be recommended)',
      async (from) => {
        const id = await insertApplication(from, 2);

        await expectRefusedAndUnchanged(
          id,
          move(id, from, ApplicationStatus.Recommended, paolo, 2),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it.each(ALL_STATUSES.filter((status) => status !== ApplicationStatus.AutoApproved && status !== ApplicationStatus.Approved))(
      'refuses a move to OFFER_ACCEPTED out of %s (only AUTO_APPROVED and APPROVED may be accepted)',
      async (from) => {
        const id = await insertApplication(from, 2);

        await expectRefusedAndUnchanged(
          id,
          move(id, from, ApplicationStatus.OfferAccepted, paolo, 2),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it.each(ALL_STATUSES.filter((status) => status !== ApplicationStatus.Recommended))(
      'refuses a move to APPROVED out of %s (only RECOMMENDED may be approved)',
      async (from) => {
        const id = await insertApplication(from, 2);

        await expectRefusedAndUnchanged(
          id,
          move(id, from, ApplicationStatus.Approved, rina, 2),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it.each(ALL_STATUSES)('refuses moving back to DRAFT from %s', async (from) => {
      const id = await insertApplication(from, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, from, ApplicationStatus.Draft, paolo, 2),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it.each(ALL_STATUSES.filter((status) => status !== ApplicationStatus.Submitted))(
      'refuses an automated decision out of %s (only SUBMITTED may be decided)',
      async (from) => {
        const id = await insertApplication(from, 2);

        await expectRefusedAndUnchanged(
          id,
          move(id, from, ApplicationStatus.AutoApproved, system, 2),
          Problem.InvalidStatusTransition,
          409,
        );
      },
    );

    it('refuses a move to the same status', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.Submitted, paolo, 2),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it('reports an unlisted move as INVALID_STATUS_TRANSITION, not ROLE_NOT_ALLOWED, whoever tries it', async () => {
      const id = await insertApplication(ApplicationStatus.AutoApproved, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.AutoApproved, ApplicationStatus.Booked, rina, 3),
        Problem.InvalidStatusTransition,
        409,
      );
    });

    it('refuses an unlisted move whose named "from" is wrong for the stored status, at the caller version', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, 2),
        Problem.InvalidStatusTransition,
        409,
      );
    });
  });

  describe('Only the actor the table names may make a move (ROLE_NOT_ALLOWED)', () => {
    it.each([ApplicationStatus.AutoApproved, ApplicationStatus.AutoDeclined, ApplicationStatus.Referred])(
      'refuses a loan officer making the automated-decision move to %s and leaves the application SUBMITTED',
      async (target) => {
        const id = await insertApplication(ApplicationStatus.Submitted, 2);

        await expectRefusedAndUnchanged(
          id,
          move(id, ApplicationStatus.Submitted, target, paolo, 2),
          Problem.RoleNotAllowed,
          403,
        );

        expect((await snapshot(id)).status).toBe('SUBMITTED');
      },
    );

    it.each(ALL_ROLES)('refuses a %s making the automated-decision move to AUTO_APPROVED', async (role) => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, staff(role), 2),
        Problem.RoleNotAllowed,
        403,
      );
    });

    it.each(ALL_ROLES.filter((role) => role !== Role.LoanOfficer))(
      'refuses a %s submitting a draft',
      async (role) => {
        const id = await insertApplication(ApplicationStatus.Draft, 1);

        await expectRefusedAndUnchanged(
          id,
          move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, staff(role), 1),
          Problem.RoleNotAllowed,
          403,
        );
      },
    );

    it('refuses an approver creating an application and leaves no application and no history', async () => {
      const error = await rejection(create(rina, 'Application created', newApplication({ createdBy: SEED_IDS.staff.rinaAquino })));

      expectProblem(error, Problem.RoleNotAllowed, 403);
      expect(await countRows('applications')).toBe(0);
      expect(await countRows('case_events')).toBe(0);
    });

    it.each(ALL_ROLES.filter((role) => role !== Role.LoanOfficer))(
      'refuses a %s creating an application and leaves none',
      async (role) => {
        const error = await rejection(create(staff(role)));

        expectProblem(error, Problem.RoleNotAllowed, 403);
        expect(await countRows('applications')).toBe(0);
        expect(await countRows('case_events')).toBe(0);
      },
    );

    it('refuses the system creating an application (a staff move) and leaves none', async () => {
      await rejection(create(system));

      expect(await countRows('applications')).toBe(0);
      expect(await countRows('case_events')).toBe(0);
    });

    it('refuses the system submitting a draft (a staff move) and changes nothing', async () => {
      const id = await insertApplication(ApplicationStatus.Draft, 1);
      const before = await snapshot(id);

      await rejection(move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, system, 1));

      expect(await snapshot(id)).toEqual(before);
    });

    it('lets the system make the automated-decision moves', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await move(id, ApplicationStatus.Submitted, ApplicationStatus.Referred, system, 2);

      expect(await snapshot(id)).toEqual({ status: 'REFERRED', version: 3, history: 1 });
    });
  });

  describe('Concurrent moves on one application have one winner', () => {
    it('applies exactly one of two moves out of SUBMITTED at version 2 and refuses the other with CONCURRENT_UPDATE', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      const arrive = gate(2);

      const contest = (to: ApplicationStatus) =>
        appLogin.transaction(async (manager) => {
          await manager.query('SELECT 1');
          await arrive();
          return lifecycle.move(manager, {
            applicationId: id,
            tenantId: SEED_IDS.tenant,
            from: ApplicationStatus.Submitted,
            to,
            actor: system,
            expectedVersion: 2,
            reason: `Synthetic move to ${to}`,
          });
        });

      const results = await Promise.allSettled([
        contest(ApplicationStatus.AutoApproved),
        contest(ApplicationStatus.Referred),
      ]);

      const applied = results.filter((result) => result.status === 'fulfilled');
      const refused = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
      expect(applied).toHaveLength(1);
      expect(refused).toHaveLength(1);
      expectProblem(refused[0], Problem.ConcurrentUpdate, 409);
      expect(refused[0]).toMatchObject({ detail: expect.stringMatching(/reload the case/i) });

      const events: { from_status: string; to_status: string }[] = await owner.query(
        'SELECT from_status, to_status FROM case_events WHERE application_id = $1',
        [id],
      );
      const after = await snapshot(id);
      expect(after.version).toBe(3);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ from_status: 'SUBMITTED' });
      expect(after.status).toBe(events[0]?.to_status);
    });

    it('refuses the second of two identical moves from the same version with CONCURRENT_UPDATE', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      const arrive = gate(2);

      const contest = () =>
        appLogin.transaction(async (manager) => {
          await manager.query('SELECT 1');
          await arrive();
          return lifecycle.move(manager, {
            applicationId: id,
            tenantId: SEED_IDS.tenant,
            from: ApplicationStatus.Submitted,
            to: ApplicationStatus.AutoDeclined,
            actor: system,
            expectedVersion: 2,
            reason: 'Synthetic duplicate move',
          });
        });

      const results = await Promise.allSettled([contest(), contest()]);

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      const rejected = results.find((result) => result.status === 'rejected');
      expectProblem(rejected?.status === 'rejected' ? rejected.reason : undefined, Problem.ConcurrentUpdate, 409);
      expect(await snapshot(id)).toEqual({ status: 'AUTO_DECLINED', version: 3, history: 1 });
    });

    it('applies exactly one of five simultaneous moves and refuses the other four with CONCURRENT_UPDATE', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      const arrive = gate(5);
      const targets = [
        ApplicationStatus.AutoApproved,
        ApplicationStatus.AutoDeclined,
        ApplicationStatus.Referred,
        ApplicationStatus.AutoApproved,
        ApplicationStatus.Referred,
      ];

      const results = await Promise.allSettled(
        targets.map((to) =>
          appLogin.transaction(async (manager) => {
            await manager.query('SELECT 1');
            await arrive();
            return lifecycle.move(manager, {
              applicationId: id,
              tenantId: SEED_IDS.tenant,
              from: ApplicationStatus.Submitted,
              to,
              actor: system,
              expectedVersion: 2,
              reason: 'Synthetic contested move',
            });
          }),
        ),
      );

      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      for (const result of results) {
        if (result.status === 'rejected') {
          expectProblem(result.reason, Problem.ConcurrentUpdate, 409);
        }
      }
      const after = await snapshot(id);
      expect(after.version).toBe(3);
      expect(after.history).toBe(1);
    });

    it('does not let a loser leave history behind: the winner has sequence 1 and the next move gets sequence 2', async () => {
      const id = await insertApplication(ApplicationStatus.Draft, 1);
      const arrive = gate(2);

      const contest = () =>
        appLogin.transaction(async (manager) => {
          await manager.query('SELECT 1');
          await arrive();
          return lifecycle.move(manager, {
            applicationId: id,
            tenantId: SEED_IDS.tenant,
            from: ApplicationStatus.Draft,
            to: ApplicationStatus.Submitted,
            actor: paolo,
            expectedVersion: 1,
            reason: 'Synthetic double click',
          });
        });
      await Promise.allSettled([contest(), contest()]);
      const next = await move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2);

      expect(next.sequence).toBe(2);
      expect(await snapshot(id)).toEqual({ status: 'AUTO_APPROVED', version: 3, history: 2 });
    });
  });

  describe('Stale versions', () => {
    it('refuses a listed move that starts from version 2 when the application is at version 3', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2),
        Problem.ConcurrentUpdate,
        409,
      );
    });

    it('refuses a move that starts from a version ahead of the stored one', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 4),
        Problem.ConcurrentUpdate,
        409,
      );
    });

    it('tells the user to reload the case when the version is stale', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 3);

      const error = await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2));

      expect(error).toMatchObject({ detail: expect.stringMatching(/reload the case/i) });
    });

    it('refuses a stale move even when its named "from" status is wrong too (the version decides)', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Draft, ApplicationStatus.Submitted, paolo, 2),
        Problem.ConcurrentUpdate,
        409,
      );
    });

    it('refuses replaying an applied move from its old version and writes no second entry', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      await move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2),
        Problem.ConcurrentUpdate,
        409,
      );

      expect(await snapshot(id)).toEqual({ status: 'AUTO_APPROVED', version: 3, history: 1 });
    });

    it('checks the table and actor before the version: a stale version does not turn ROLE_NOT_ALLOWED into a conflict', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 3);

      await expectRefusedAndUnchanged(
        id,
        move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, paolo, 2),
        Problem.RoleNotAllowed,
        403,
      );
    });

    it('refuses a move on an application that does not exist and writes no history', async () => {
      await rejection(move(randomUUID(), ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 1));

      expect(await countRows('case_events')).toBe(0);
    });

    it('refuses a move named under another tenant and leaves the application unchanged', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      const before = await snapshot(id);

      await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2, 'Synthetic', randomUUID()));

      expect(await snapshot(id)).toEqual(before);
    });
  });

  describe('Every move and its history entry are kept or lost together', () => {
    async function refuseAllCaseEventInserts(): Promise<void> {
      await owner.query(`
        CREATE OR REPLACE FUNCTION qa_refuse_case_events() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'synthetic history write failure';
        END;
        $$`);
      await owner.query(
        `CREATE TRIGGER qa_refuse_case_events BEFORE INSERT ON case_events
         FOR EACH ROW EXECUTE FUNCTION qa_refuse_case_events()`,
      );
    }

    it('rolls the move back when the history insert fails: status and version are unchanged', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      await refuseAllCaseEventInserts();

      const error = await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2));

      expect(error).toBeInstanceOf(Error);
      expect(String((error as Error).message)).toMatch(/synthetic history write failure/);
      expect(await snapshot(id)).toEqual({ status: 'SUBMITTED', version: 2, history: 0 });
    });

    it('rolls the move back when the history entry violates a database rule (empty reason)', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);

      await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2, ''));

      expect(await snapshot(id)).toEqual({ status: 'SUBMITTED', version: 2, history: 0 });
    });

    it('does not keep the new application when its creation history entry cannot be written', async () => {
      await refuseAllCaseEventInserts();

      await rejection(create(paolo));

      expect(await countRows('applications')).toBe(0);
      expect(await countRows('case_events')).toBe(0);
    });

    it('does not keep a new application created with an empty history reason', async () => {
      await rejection(create(paolo, ''));

      expect(await countRows('applications')).toBe(0);
    });

    it('keeps earlier history and allows the same move once the history write works again', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      await insertHistory(id, 1, null, ApplicationStatus.Draft);
      await insertHistory(id, 2, ApplicationStatus.Draft, ApplicationStatus.Submitted);
      await refuseAllCaseEventInserts();
      await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2));
      expect(await snapshot(id)).toEqual({ status: 'SUBMITTED', version: 2, history: 2 });

      await owner.query('DROP TRIGGER qa_refuse_case_events ON case_events');
      const moved = await move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2);

      expect(moved).toEqual({ version: 3, sequence: 3 });
      expect(await snapshot(id)).toEqual({ status: 'AUTO_APPROVED', version: 3, history: 3 });
    });
  });

  describe('Refused moves leave no history', () => {
    it.each([
      ['INVALID_STATUS_TRANSITION', ApplicationStatus.AutoApproved, ApplicationStatus.Booked, system, 3],
      ['ROLE_NOT_ALLOWED', ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, paolo, 3],
      ['CONCURRENT_UPDATE', ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2],
    ] as const)(
      'adds no history entry when a case with two entries is refused with %s',
      async (_code, from, to, actor, expectedVersion) => {
        const id = await insertApplication(from, 3);
        await insertHistory(id, 1, null, ApplicationStatus.Draft);
        await insertHistory(id, 2, ApplicationStatus.Draft, ApplicationStatus.Submitted);

        await rejection(move(id, from, to, actor, expectedVersion));

        expect(await snapshot(id)).toEqual({ status: from, version: 3, history: 2 });
      },
    );

    it('does not use up a sequence number: the next applied move after a refusal gets the next one', async () => {
      const id = await insertApplication(ApplicationStatus.Submitted, 2);
      await insertHistory(id, 1, null, ApplicationStatus.Draft);
      await insertHistory(id, 2, ApplicationStatus.Draft, ApplicationStatus.Submitted);
      await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, paolo, 2));
      await rejection(move(id, ApplicationStatus.Submitted, ApplicationStatus.Booked, system, 2));

      const moved = await move(id, ApplicationStatus.Submitted, ApplicationStatus.AutoApproved, system, 2);

      expect(moved.sequence).toBe(3);
    });
  });
});
