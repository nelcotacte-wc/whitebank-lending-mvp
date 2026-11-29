import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { CORE_BANKING_PORT, type CoreBankingPort } from '@whitebank-lending-mvp/contracts';
import {
  NotFoundError,
  type Principal,
  REVIEW_MESSAGES,
  RoleNotAllowedError,
  SimulatedServiceUnavailableError,
} from '@whitebank-lending-mvp/core';
import { DataSource, Repository } from 'typeorm';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { callWithDeadline } from '../decisioning/port-deadline';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { isUniqueViolationOn } from '../idempotency';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { ProductsRepository } from '../products/products.repository';
import { ApprovalDecisionsRepository } from '../referral-review/approval-decisions.repository';
import { type OfferBasisTerms, offerBasisOf } from './offer-basis';
import { checkQuoteEcho, type OfferTerms, offerFromQuote, quoteRequestFor } from './offer-quote';
import { OFFER_APPLICATION_CONSTRAINT, OffersRepository } from './offers.repository';

/** How staff call the simulated core in a 503 detail. */
const CORE_BANKING_LABEL = 'Core banking';

/** The id only: the read side builds the OfferView from it. */
export interface PrepareOfferResult {
  readonly applicationId: string;
  /** True when this call stored the offer; false when the case already had one (the controller answers 200). */
  readonly created: boolean;
}

/**
 * The loan officer's "Prepare offer" (AIM-6, design D4, ADR-004). It asks the simulated core for a
 * quote on the terms the case was approved or auto-approved on, outside any transaction, and stores
 * what the core returns. Lending computes no figure. One offer per application: the database's unique
 * key is the real guard against two prepares at once. No history entry: an offer is not a status change.
 */
@Injectable()
export class OfferService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly decisions: DecisionRecordsRepository,
    private readonly products: ProductsRepository,
    private readonly approvals: ApprovalDecisionsRepository,
    private readonly offers: OffersRepository,
    @InjectRepository(LoanProductGradeRate) private readonly gradeRates: Repository<LoanProductGradeRate>,
    @Inject(CORE_BANKING_PORT) private readonly core: CoreBankingPort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
  ) {}

  /**
   * Check order (the first failure answers): the case in the caller's tenant and view, an offer that
   * already exists (returned, the core is not asked again), the status and the terms to offer, then the
   * core's quote and its echo of the terms.
   *
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the case is outside the caller's view.
   * @throws OfferNotAvailableError (409) when the case is not AUTO_APPROVED or APPROVED, or has no amount to offer.
   * @throws SimulatedServiceUnavailableError (503) when core banking is in outage or times out; nothing is stored.
   * @throws QuoteMismatchError (500) when the quote does not echo the terms sent; nothing is stored.
   * @throws ServiceRejectedError (500) when the core rejects terms that passed validation here; nothing is stored.
   */
  async prepare(principal: Principal, applicationId: string): Promise<PrepareOfferResult> {
    const application = await this.loadVisible(principal, applicationId);
    if (await this.offers.findByApplicationId(application.id)) {
      return { applicationId: application.id, created: false };
    }

    const record = await this.decisions.findCurrentByApplicationId(application.id);
    if (!record) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    const basis = offerBasisOf(application.status, record, await this.approvals.listForApplication(application.id));
    const terms = await this.termsWithRates(application, basis);

    const request = quoteRequestFor(terms);
    const outcome = await callWithDeadline(this.timeoutMs, (options) => this.core.quote(request, options));
    if (outcome.status === 'unavailable') {
      throw new SimulatedServiceUnavailableError(CORE_BANKING_LABEL, outcome.cause, REVIEW_MESSAGES.noOfferPrepared);
    }
    checkQuoteEcho(request, outcome.result);

    const offer = offerFromQuote(terms, outcome.result, {
      tenantId: principal.tenantId,
      applicationId: application.id,
      preparedBy: principal.userId,
    });
    try {
      await this.dataSource.transaction((manager) => this.offers.insertOffer(manager, offer));
      return { applicationId: application.id, created: true };
    } catch (error) {
      if (isUniqueViolationOn(error, [OFFER_APPLICATION_CONSTRAINT])) {
        // A concurrent prepare stored the offer first: answer with that one.
        return { applicationId: application.id, created: false };
      }
      throw error;
    }
  }

  /** The case, only if it is in the caller's tenant and view. */
  private async loadVisible(principal: Principal, applicationId: string): Promise<Application> {
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    return application;
  }

  /** The grade's monthly add-on rate from the pinned product version, and that product's processing fee rate, as stored. */
  private async termsWithRates(application: Application, basis: OfferBasisTerms): Promise<OfferTerms> {
    const [product, gradeRate] = await Promise.all([
      this.products.getById(application.loanProductId),
      this.gradeRates.findOneByOrFail({ loanProductId: application.loanProductId, grade: basis.grade }),
    ]);
    return { ...basis, monthlyAddOnRate: gradeRate.monthlyAddOnRate, processingFeeRate: product.processingFeeRate };
  }
}
