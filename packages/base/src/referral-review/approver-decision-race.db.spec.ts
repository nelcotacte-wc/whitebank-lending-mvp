import { ApplicationStatus, ApproverDecisionKind, ConcurrentUpdateError, type Principal, Role } from '@whitebank-lending-mvp/core';
import type { DataSource } from 'typeorm';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import { CaseEvent } from '../application-lifecycle/case-event.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { runSeed } from '../seed/run-seed';
import { SEED_IDS } from '../seed/seed-ids';
import { connectTestDatabase, truncateAll } from '../testing/test-database';
import { ApprovalDecision } from './approval-decision.entity';
import { ApprovalDecisionsRepository } from './approval-decisions.repository';
import { ApproverDecisionService } from './approver-decision.service';

const approver = (userId: string, displayName: string): Principal => ({
  userId,
  tenantId: SEED_IDS.tenant,
  displayName,
  role: Role.Approver,
  console: 'backoffice',
});

const rina = approver(SEED_IDS.staff.rinaAquino, 'Rina Aquino');
const ben = approver(SEED_IDS.staff.benCastro, 'Ben Castro');

describe('two approvers deciding one RECOMMENDED case at once (credit-approval: Concurrent decisions on one case)', () => {
  let dataSource: DataSource;
  let lifecycle: ApplicationLifecycle;
  let approvals: ApprovalDecisionsRepository;
  let service: ApproverDecisionService;

  beforeAll(async () => {
    dataSource = await connectTestDatabase();
    const applications = new ApplicationsRepository(dataSource.getRepository(Application));
    lifecycle = new ApplicationLifecycle(applications, new CaseEventsRepository(dataSource.getRepository(CaseEvent)));
    approvals = new ApprovalDecisionsRepository(dataSource.getRepository(ApprovalDecision));
    service = new ApproverDecisionService(dataSource, applications, lifecycle, approvals);
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  beforeEach(async () => {
    await truncateAll(dataSource);
    await runSeed(dataSource, { demoPassword: 'WhiteBank-Demo-2026', environment: 'development' });
  });

  /** A RECOMMENDED case (version 3) with its decision record and Paolo Tan's recommendation. */
  async function recommendedCase(): Promise<string> {
    const applications: { id: string }[] = await dataSource.query(
      `INSERT INTO applications (tenant_id, applicant_id, loan_product_id, product_code, rule_set_id, scorecard_id,
                                 amount, tenor_months, declared_monthly_income, verified_monthly_income, status, version,
                                 submission_key, submission_fingerprint, created_by)
       VALUES ($1, $2, $3, 'PL', $4, $5, 150000.00, 36, 85000.00, 85000.00, 'RECOMMENDED', 3,
               gen_random_uuid(), 'f', $6)
       RETURNING id`,
      [
        SEED_IDS.tenant,
        SEED_IDS.applicants.joelReyes,
        SEED_IDS.personalLoanV1,
        SEED_IDS.ruleSetV1,
        SEED_IDS.scorecardV1,
        SEED_IDS.staff.paoloTan,
      ],
    );
    const id = applications[0]?.id ?? '';
    await dataSource.query(
      `INSERT INTO decision_records (tenant_id, application_id, outcome, grade, reason_codes, loan_product_id, rule_set_id,
                                     scorecard_id, engine_version, inputs, service_results, evaluation)
       VALUES ($1, $2, 'REFERRED', 'C', ARRAY['REF_DTI'], $3, $4, $5, 'test-engine-1', '{}', '{}', '{}')`,
      [SEED_IDS.tenant, id, SEED_IDS.personalLoanV1, SEED_IDS.ruleSetV1, SEED_IDS.scorecardV1],
    );
    await dataSource.query(
      `INSERT INTO recommendations (tenant_id, application_id, sequence, recommender_id, decision, amount, tenor_months,
                                    matches_automated, reason_code, note, idempotency_key, request_fingerprint)
       VALUES ($1, $2, 1, $3, 'counter_offer', 120000.00, 36, false, 'RVW_AFFORDABILITY', 'Synthetic note.', gen_random_uuid(), 'f')`,
      [SEED_IDS.tenant, id, SEED_IDS.staff.paoloTan],
    );
    return id;
  }

  it("refuses the loser with CONCURRENT_UPDATE, not a plain error, when the other approver's decision committed first", async () => {
    const applicationId = await recommendedCase();
    const loserTransaction = dataSource.transaction(async (manager) => {
      // The loser has read version 3 and stored its return, but has not moved the case yet.
      const stored = await approvals.record(manager, {
        tenantId: SEED_IDS.tenant,
        applicationId,
        recommendationId: (
          await manager.query<{ id: string }[]>('SELECT id FROM recommendations WHERE application_id = $1', [applicationId])
        )[0]?.id ?? '',
        approverId: ben.userId,
        decision: ApproverDecisionKind.Return,
        amount: null,
        tenorMonths: null,
        grade: null,
        authorityId: null,
        authorityMaxAmount: null,
        authorityGrades: null,
        reasonCode: null,
        note: 'Check whether 24 months works.',
        idempotencyKey: '00000000-0000-4000-8000-0000000000b1',
        requestFingerprint: 'synthetic-fingerprint',
      });

      // The winner decides and commits in full while the loser's transaction is still open.
      const winner = await service.decide(
        rina,
        applicationId,
        { version: 3, decision: ApproverDecisionKind.Decline, reasonCode: 'RVW_AFFORDABILITY', note: 'The debt burden is too heavy.' },
        '00000000-0000-4000-8000-0000000000a1',
      );
      expect(winner).toMatchObject({ decision: 'decline', replayed: false });

      await lifecycle.move(manager, {
        applicationId,
        tenantId: SEED_IDS.tenant,
        from: ApplicationStatus.Recommended,
        to: ApplicationStatus.Referred,
        actor: { type: 'staff', userId: ben.userId, role: Role.Approver },
        expectedVersion: 3,
        reason: 'Returned for review.',
        changes: { after: { status: ApplicationStatus.Referred, approvalDecisionId: stored.id } },
      });
    });

    await expect(loserTransaction).rejects.toBeInstanceOf(ConcurrentUpdateError);

    const decisions: { approver_id: string; decision: string }[] = await dataSource.query(
      'SELECT approver_id, decision FROM approval_decisions WHERE application_id = $1',
      [applicationId],
    );
    expect(decisions).toEqual([{ approver_id: rina.userId, decision: 'decline' }]);
    const [row]: { status: string }[] = await dataSource.query('SELECT status FROM applications WHERE id = $1', [applicationId]);
    expect(row?.status).toBe('DECLINED');
  });
});
