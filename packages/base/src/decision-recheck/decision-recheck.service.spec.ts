import { ApplicationStatus, Role, type Principal } from '@whitebank-lending-mvp/core';
import type { DataSource, EntityManager, Repository } from 'typeorm';
import type { Applicant } from '../applicants/applicant.entity';
import type { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { ApplicationsRepository } from '../applications/applications.repository';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import type { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { decide, ENGINE_VERSION } from '../decisioning/engine';
import type { ServiceCaller } from '../decisioning/service-caller';
import type { ProductsRepository } from '../products/products.repository';
import type { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import type { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { DecisionRecheckService } from './decision-recheck.service';

// The service's unit test stubs the engine, so a second engine version can be shown not to leak into the stored record.
jest.mock('../decisioning/engine', () => ({
  ...jest.requireActual<Record<string, unknown>>('../decisioning/engine'),
  decide: jest.fn(),
}));

const TENANT = 'tenant-1';
const APPLICATION_ID = 'application-1';
const principal: Principal = { userId: 'paolo', tenantId: TENANT, role: Role.LoanOfficer } as Principal;
const DOWN = { status: 'unavailable', cause: 'outage', simulated: true, provider: 'Simulated Credit Bureau', at: '2026-11-28T01:00:00.000Z' };
const UP_KYC = { status: 'available', result: { simulated: true } };

const current = {
  id: 'record-1',
  sequence: 1,
  engineVersion: ENGINE_VERSION,
  loanProductId: 'product-1',
  ruleSetId: 'rule-set-1',
  scorecardId: 'scorecard-1',
  inputs: { amount: '150000.00' },
  serviceResults: { creditBureau: DOWN, kycAml: UP_KYC },
} as unknown as DecisionRecord;

describe('DecisionRecheckService (decision-recheck: "The database keeps re-check records in one line per case")', () => {
  it("stores the engine version of the record it re-checks, not the one the engine reports", async () => {
    (decide as jest.Mock).mockReturnValue({
      engineVersion: 'engine-v-other',
      outcome: 'AUTO_APPROVED',
      score: 742,
      grade: 'A',
      reasonCodes: [],
      derived: {},
      rules: [],
      scoreBreakdown: null,
      reasons: [],
      recommendedTerms: null,
    });
    const application = { id: APPLICATION_ID, tenantId: TENANT, applicantId: 'applicant-1', status: ApplicationStatus.Referred, version: 3 };
    const insertRecheck = jest.fn().mockResolvedValue({});
    const manager = { findOne: jest.fn().mockResolvedValue(application) } as unknown as EntityManager;
    const dataSource = { transaction: (work: (m: EntityManager) => Promise<unknown>) => work(manager) } as unknown as DataSource;
    const service = new DecisionRecheckService(
      dataSource,
      { findByIdInTenant: jest.fn().mockResolvedValue(application) } as unknown as ApplicationsRepository,
      { raiseVersion: jest.fn().mockResolvedValue(undefined) } as unknown as ApplicationLifecycle,
      {
        findByIdempotencyKey: jest.fn().mockResolvedValue(null),
        findCurrentByApplicationId: jest.fn().mockResolvedValue(current),
        insertRecheck,
      } as unknown as DecisionRecordsRepository,
      { getById: jest.fn().mockResolvedValue({ minAmount: '20000.00', autoApprovalLimit: '200000.00' }) } as unknown as ProductsRepository,
      { getById: jest.fn().mockResolvedValue({ definition: {} }) } as unknown as RuleSetsRepository,
      { getById: jest.fn().mockResolvedValue({ definition: {} }) } as unknown as ScorecardsRepository,
      {
        callOne: jest.fn().mockResolvedValue({ status: 'available', result: { simulated: true } }),
      } as unknown as ServiceCaller,
      { findOneByOrFail: jest.fn().mockResolvedValue({ id: 'applicant-1', customerRef: 'SYN-0001' }) } as unknown as Repository<Applicant>,
    );

    const result = await service.recheck(principal, APPLICATION_ID, { service: 'credit_bureau', version: 3 }, 'key-1');

    expect(result).toEqual({ applicationId: APPLICATION_ID, replayed: false });
    expect(insertRecheck).toHaveBeenCalledWith(
      manager,
      expect.objectContaining({ engineVersion: ENGINE_VERSION, supersedesId: 'record-1', sequence: 2, recheckedService: 'credit_bureau' }),
    );
  });
});
