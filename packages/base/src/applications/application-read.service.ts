import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type ApplicationDetail,
  type ApplicationFormOptions,
  type ApplicationSummary,
  formatAmount,
  NotFoundError,
  type Principal,
  type ReplayResult,
  RoleNotAllowedError,
} from '@whitebank-lending-mvp/core';
import { In, Repository } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { replay } from '../decisioning/engine/replay';
import { ProductsRepository } from '../products/products.repository';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import {
  productLabel,
  toCaseEventView,
  toConsentView,
  toDecisionView,
  toDetail,
  toStoredDecision,
  toSummary,
  versionsOf,
} from './application-read.mapper';
import { ApplicationConsentsRepository } from './application-consents.repository';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';
import { CASE_LIST_LIMIT, caseOutsideViewDetail, caseViewFor, isInCaseView } from './case-views';

/**
 * The read side of applications: form options, the role's case list, one case
 * and its replay check. Every read is scoped to the caller's tenant, and a case
 * outside the caller's role view is refused for the single case and the replay
 * alike (design D8). Nothing here writes.
 */
@Injectable()
export class ApplicationReadService {
  constructor(
    private readonly applications: ApplicationsRepository,
    private readonly consents: ApplicationConsentsRepository,
    private readonly events: CaseEventsRepository,
    private readonly decisions: DecisionRecordsRepository,
    private readonly staff: StaffUsersRepository,
    private readonly scorecards: ScorecardsRepository,
    private readonly products: ProductsRepository,
    @InjectRepository(Applicant) private readonly applicants: Repository<Applicant>,
    @InjectRepository(RuleSet) private readonly ruleSets: Repository<RuleSet>,
  ) {}

  /** The seeded applicants and the newest personal loan version's limits, for the application form. */
  async formOptions(principal: Principal): Promise<ApplicationFormOptions> {
    const [applicants, product] = await Promise.all([
      this.applicants.find({ where: { tenantId: principal.tenantId }, order: { customerRef: 'ASC' } }),
      this.products.getNewestPersonalLoan(principal.tenantId),
    ]);
    return {
      applicants: applicants.map((applicant) => ({
        id: applicant.id,
        displayName: applicant.fullName,
        customerReference: applicant.customerRef,
      })),
      product: {
        code: product.code,
        name: product.name,
        version: product.version,
        label: productLabel(product),
        minAmount: formatAmount(product.minAmount),
        maxAmount: formatAmount(product.maxAmount),
        minTenorMonths: product.minTenorMonths,
        maxTenorMonths: product.maxTenorMonths,
      },
    };
  }

  /** The cases in the caller's role view, newest first, at most CASE_LIST_LIMIT. */
  async list(principal: Principal): Promise<ApplicationSummary[]> {
    const rows = await this.applications.listInStatuses(principal.tenantId, caseViewFor(principal.role), CASE_LIST_LIMIT);
    if (rows.length === 0) {
      return [];
    }
    const [applicants, decisions] = await Promise.all([
      this.applicants.findBy({ tenantId: principal.tenantId, id: In([...new Set(rows.map((row) => row.applicantId))]) }),
      this.decisions.findByApplicationIds(rows.map((row) => row.id)),
    ]);
    const applicantById = new Map(applicants.map((applicant) => [applicant.id, applicant]));
    const decisionByApplication = new Map(decisions.map((decision) => [decision.applicationId, decision]));
    return rows.map((row) => {
      const applicant = applicantById.get(row.applicantId);
      if (!applicant) {
        throw new Error('An application refers to an applicant that does not exist');
      }
      return toSummary(row, applicant, decisionByApplication.get(row.id));
    });
  }

  /**
   * One case with its decision, consents and history (newest first).
   *
   * @throws NotFoundError (404 NOT_FOUND) when the id is unknown or belongs to another tenant.
   * @throws RoleNotAllowedError (403 ROLE_NOT_ALLOWED) when the status is outside the caller's view.
   */
  async getDetail(principal: Principal, id: string): Promise<ApplicationDetail> {
    const application = await this.loadVisible(principal, id);
    const [decision, applicant, product, events, consents] = await Promise.all([
      this.requireDecision(application),
      this.applicants.findOneByOrFail({ id: application.applicantId, tenantId: application.tenantId }),
      this.products.getById(application.loanProductId),
      this.events.listForApplication(application.id),
      this.consents.listForApplication(application.id),
    ]);
    const [ruleSet, scorecard] = await Promise.all([
      this.ruleSets.findOneByOrFail({ id: decision.ruleSetId }),
      this.scorecards.getById(decision.scorecardId),
    ]);
    const staffNames = await this.staff.displayNamesByIds(application.tenantId, [
      ...events.flatMap((event) => (event.actorUserId ? [event.actorUserId] : [])),
      ...consents.map((consent) => consent.recordedBy),
    ]);
    return toDetail({
      application,
      applicant,
      decision: toDecisionView(decision, product, ruleSet, scorecard),
      consents: consents.map((consent) => toConsentView(consent, staffNames)),
      events: events.map((event) => toCaseEventView(event, staffNames)),
      productLabel: productLabel(product),
    });
  }

  /**
   * Recomputes the stored decision from its stored inputs, service results and
   * the versions it used (loaded by id, never the newest), and compares. Calls
   * no service and writes nothing. Same 404 and 403 rules as getDetail.
   */
  async replay(principal: Principal, id: string): Promise<ReplayResult> {
    const application = await this.loadVisible(principal, id);
    const decision = await this.requireDecision(application);
    const [product, ruleSet, scorecard] = await Promise.all([
      this.products.getById(decision.loanProductId),
      this.ruleSets.findOneByOrFail({ id: decision.ruleSetId }),
      this.scorecards.getById(decision.scorecardId),
    ]);
    const versions = versionsOf(product, ruleSet, scorecard, decision.engineVersion);
    return replay(toStoredDecision(decision, versions), ruleSet.definition, scorecard.definition, product);
  }

  private async loadVisible(principal: Principal, id: string): Promise<Application> {
    const application = await this.applications.findByIdInTenant(id, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    return application;
  }

  private async requireDecision(application: Application): Promise<DecisionRecord> {
    const decision = await this.decisions.findByApplicationId(application.id);
    if (!decision) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    return decision;
  }
}
