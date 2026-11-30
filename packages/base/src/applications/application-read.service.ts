import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  type ApplicationDetail,
  ApplicationListView,
  type ApplicationFormOptions,
  type ApplicationSummary,
  ApplicationStatus,
  ApproverDecisionKind,
  DecisionRecordKind,
  type BookingExceptionRow,
  type CasePricingView,
  formatAmount,
  NotFoundError,
  PAGINATION_MESSAGES,
  type LoanAccountView,
  type Principal,
  type RecordsAgreeView,
  type ReplayResult,
  Role,
  RoleNotAllowedError,
  ValidationFailedError,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core';
import { In, Repository } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { CaseEventsRepository } from '../application-lifecycle/case-events.repository';
import type { BookingAttempt } from '../booking/booking-attempt.entity';
import { BookingAttemptsRepository } from '../booking/booking-attempts.repository';
import { BookingChecksRepository } from '../booking/booking-checks.repository';
import { toBookingException } from '../booking/booking-read-rules';
import { storedAccountNumber, toBookingView, toDisbursementView } from '../booking/booking-view';
import { BookingsRepository } from '../booking/bookings.repository';
import { LoanAccountReader } from '../booking/loan-account-reader';
import { termsBehindOffer, toRecordsAgreeView } from '../booking/records-agree';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { replay } from '../decisioning/engine/replay';
import { hasTermsToOffer } from '../offers/offer-basis';
import { OfferAcceptancesRepository } from '../offers/offer-acceptances.repository';
import type { Offer } from '../offers/offer.entity';
import { OffersRepository } from '../offers/offers.repository';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import type { LoanProduct } from '../products/loan-product.entity';
import { ProductsRepository } from '../products/products.repository';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import type { Recommendation } from '../referral-review/recommendation.entity';
import { ApprovalDecisionsRepository } from '../referral-review/approval-decisions.repository';
import { RecommendationsRepository } from '../referral-review/recommendations.repository';
import { toViewerAuthority } from '../referral-review/viewer-authority';
import { recommendedTermsOf } from '../referral-review/approvability';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { ApprovalAuthoritiesRepository } from '../staff/approval-authorities.repository';
import { StaffUsersRepository } from '../staff/staff-users.repository';
import {
  productLabel,
  toApproverDecisionView,
  toCaseEventView,
  toConsentView,
  toCurrentDecisionView,
  toDecisionRecordSummaryView,
  toDecisionView,
  toAcceptanceView,
  toCaseActions,
  toDetail,
  toOfferView,
  offerDifference,
  toPricingView,
  toRecommendationView,
  toStoredDecision,
  toSummary,
  versionsOf,
} from './application-read.mapper';
import { ApplicationConsentsRepository } from './application-consents.repository';
import { Application } from './application.entity';
import { ApplicationsRepository } from './applications.repository';
import {
  CASE_LIST_LIMIT,
  caseOutsideViewDetail,
  EXCEPTIONS_SCAN_BATCH,
  EXCEPTIONS_SCAN_BOUND,
  caseViewFor,
  isInCaseView,
} from './case-views';

/** The query of a paged list: every part is optional and already validated by the DTO. */
interface ScanOptions {
  readonly principal: Principal;
  readonly statuses: readonly ApplicationStatus[];
  readonly limit: number;
  readonly cursor: string | undefined;
}

export interface ListPageQuery {
  readonly view?: ApplicationListView | undefined;
  readonly limit?: number | undefined;
  readonly cursor?: string | undefined;
}

/** A page of a list and the id to continue from, or null when there is no next page. */
export interface ListPage<T> {
  readonly items: T[];
  readonly nextCursor: string | null;
}

/** The statuses the booking exceptions list draws from (loan-booking and loan-disbursement specs). */
const EXCEPTION_STATUSES: readonly ApplicationStatus[] = [ApplicationStatus.BookingFailed, ApplicationStatus.Booked];

/** A booking is made from the accepted offer, so a booking without one is a defect, not a user error. */
function noOfferBehind(booking: { readonly id: string }): never {
  throw new Error(`The booking ${booking.id} has no offer`);
}

/**
 * The automated decision (the one record of kind automated) and the current decision (the newest) of a case's
 * records, given newest first. The same record until a re-check.
 */
function splitRecords(records: readonly DecisionRecord[]): { automated: DecisionRecord; current: DecisionRecord } {
  const automated = records.find((record) => record.kind === DecisionRecordKind.Automated);
  if (!automated) {
    // The database holds exactly one automated record per application, so a case without one is a defect.
    throw new Error('The case has no automated decision record');
  }
  return { automated, current: records[0] ?? automated };
}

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
    private readonly recommendations: RecommendationsRepository,
    private readonly approvals: ApprovalDecisionsRepository,
    private readonly authorities: ApprovalAuthoritiesRepository,
    @InjectRepository(LoanProductGradeRate) private readonly gradeRates: Repository<LoanProductGradeRate>,
    private readonly offers: OffersRepository,
    private readonly acceptances: OfferAcceptancesRepository,
    private readonly bookings: BookingsRepository,
    private readonly bookingChecks: BookingChecksRepository,
    private readonly bookingAttempts: BookingAttemptsRepository,
    private readonly loanAccounts: LoanAccountReader,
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

  /**
   * The case list for a `?view=` query value: the booking exceptions for `booking-exceptions`, the plain role
   * view when no view is asked for. The query DTO has already refused any other value.
   */
  listForView(principal: Principal, view: ApplicationListView | undefined): Promise<ApplicationSummary[]> {
    return view === ApplicationListView.BookingExceptions ? this.listBookingExceptions(principal) : this.list(principal);
  }

  /**
   * The list for a `?view=`, `limit` and `cursor` query (AIM-34). With neither `limit` nor `cursor` it is
   * `listForView` and there is no next page. A `limit` pages the list: the page and the id of its last case when
   * older cases may remain, else `nextCursor` is null. A `cursor` without a `limit` reads up to CASE_LIST_LIMIT
   * cases after it, with no next page (design D5).
   * @throws ValidationFailedError (422, field `cursor`) when the cursor is not a case of the caller's tenant (D6).
   */
  async listPageForView(principal: Principal, query: ListPageQuery): Promise<ListPage<ApplicationSummary>> {
    const { view, limit, cursor } = query;
    if (cursor !== undefined) {
      await this.requireCursorCase(principal, cursor);
    }
    if (limit === undefined && cursor === undefined) {
      return { items: await this.listForView(principal, view), nextCursor: null };
    }
    const bookingExceptions = view === ApplicationListView.BookingExceptions;
    const statuses = bookingExceptions ? this.bookingExceptionStatuses(principal) : caseViewFor(principal.role);
    if (limit === undefined) {
      const rows = await this.applications.listPage({ tenantId: principal.tenantId, statuses, limit: CASE_LIST_LIMIT, cursorId: cursor });
      return { items: bookingExceptions ? await this.toExceptionRows(principal, rows) : await this.toSummaries(principal, rows), nextCursor: null };
    }
    if (bookingExceptions) {
      return this.scanBookingExceptions({ principal, statuses, limit, cursor });
    }
    const rows = await this.applications.listPage({ tenantId: principal.tenantId, statuses, limit: limit + 1, cursorId: cursor });
    const page = rows.slice(0, limit);
    return { items: await this.toSummaries(principal, page), nextCursor: rows.length > limit ? (page[page.length - 1]?.id ?? null) : null };
  }

  /** The cases in the caller's role view, newest first, at most CASE_LIST_LIMIT. */
  async list(principal: Principal): Promise<ApplicationSummary[]> {
    const rows = await this.applications.listInStatuses(principal.tenantId, caseViewFor(principal.role), CASE_LIST_LIMIT);
    return this.toSummaries(principal, rows);
  }

  /**
   * The booking exceptions (`?view=booking-exceptions`), newest first, at most CASE_LIST_LIMIT: within the
   * caller's role view, the BOOKING_FAILED cases and the BOOKED cases (a BOOKED case has no successful payout
   * by definition, as the payout moves it to DISBURSED in the same transaction). Each row carries the wording
   * of its case page. A role whose view holds neither status, such as the approver, gets an empty list.
   */
  async listBookingExceptions(principal: Principal): Promise<BookingExceptionRow[]> {
    const rows = await this.applications.listInStatuses(principal.tenantId, this.bookingExceptionStatuses(principal), CASE_LIST_LIMIT);
    return this.toExceptionRows(principal, rows);
  }

  /** Within the role's view, the booking exception statuses. */
  private bookingExceptionStatuses(principal: Principal): readonly ApplicationStatus[] {
    return caseViewFor(principal.role).filter((status) => EXCEPTION_STATUSES.includes(status));
  }

  /** A cursor must name a case of the caller's tenant; unknown and another tenant's id answer the same (D6). */
  private async requireCursorCase(principal: Principal, cursor: string): Promise<void> {
    const found = await this.applications.findByIdInTenant(cursor, principal.tenantId);
    if (found === null) {
      throw new ValidationFailedError([{ field: 'cursor', message: PAGINATION_MESSAGES.cursorUnknown }]);
    }
  }

  /**
   * One page of the booking exceptions (design D3): reads the view's BOOKING_FAILED and BOOKED rows in batches of
   * EXCEPTIONS_SCAN_BATCH with the keyset query and keeps the exceptions. It stops (1) with `limit + 1`
   * exceptions: the page is the first `limit` and the cursor is the last of them; (2) when the rows run out: no
   * next page; (3) after EXCEPTIONS_SCAN_BOUND rows when one more row exists (one lookahead read): the page is
   * what was found, possibly short or empty, and the cursor is the last row scanned.
   */
  private async scanBookingExceptions(options: ScanOptions): Promise<ListPage<BookingExceptionRow>> {
    const { principal, statuses, limit } = options;
    const found: BookingExceptionRow[] = [];
    let scanned = 0;
    let position = options.cursor;
    while (scanned < EXCEPTIONS_SCAN_BOUND) {
      const size = Math.min(EXCEPTIONS_SCAN_BATCH, EXCEPTIONS_SCAN_BOUND - scanned);
      const rows = await this.applications.listPage({ tenantId: principal.tenantId, statuses, limit: size, cursorId: position });
      found.push(...(await this.exceptionsInOrder(principal, rows)));
      if (found.length > limit) {
        const page = found.slice(0, limit);
        return { items: page, nextCursor: page[limit - 1]?.id ?? null };
      }
      if (rows.length < size) {
        return { items: found, nextCursor: null };
      }
      scanned += rows.length;
      position = rows[rows.length - 1]?.id;
    }
    const lookahead = await this.applications.listPage({ tenantId: principal.tenantId, statuses, limit: 1, cursorId: position });
    return { items: found, nextCursor: lookahead.length > 0 ? (position ?? null) : null };
  }

  /** The exception rows among one scanned batch, in the batch's order. */
  private async exceptionsInOrder(principal: Principal, rows: readonly Application[]): Promise<BookingExceptionRow[]> {
    const batch = await this.toExceptionRows(principal, rows);
    const exceptionById = new Map(batch.map((row) => [row.id, row]));
    return rows.flatMap((row) => exceptionById.get(row.id) ?? []);
  }

  /** The summaries of rows read in order; empty rows read as an empty list. */
  private async toSummaries(principal: Principal, rows: readonly Application[]): Promise<ApplicationSummary[]> {
    const summarise = await this.summariser(principal, rows);
    return rows.map((row) => summarise(row));
  }

  /** The exception rows among the given rows, in their order: each with the wording of its case page. */
  private async toExceptionRows(principal: Principal, rows: readonly Application[]): Promise<BookingExceptionRow[]> {
    const attempts = await this.bookingAttempts.listForApplications(
      principal.tenantId,
      rows.map((row) => row.id),
    );
    const attemptsByApplication = new Map<string, BookingAttempt[]>();
    for (const attempt of attempts) {
      attemptsByApplication.set(attempt.applicationId, [...(attemptsByApplication.get(attempt.applicationId) ?? []), attempt]);
    }
    const summarise = await this.summariser(principal, rows);
    return rows.flatMap((row) => {
      const bookingException = toBookingException(row.status, attemptsByApplication.get(row.id) ?? []);
      return bookingException === null ? [] : [{ ...summarise(row), bookingException }];
    });
  }

  /** Loads the applicants and decision records of the rows once and returns the row-to-summary mapping. */
  private async summariser(principal: Principal, rows: readonly Application[]): Promise<(row: Application) => ApplicationSummary> {
    if (rows.length === 0) {
      return () => {
        throw new Error('There is no row to summarise');
      };
    }
    const [applicants, decisions] = await Promise.all([
      this.applicants.findBy({ tenantId: principal.tenantId, id: In([...new Set(rows.map((row) => row.applicantId))]) }),
      this.decisions.findCurrentByApplicationIds(rows.map((row) => row.id)),
    ]);
    const applicantById = new Map(applicants.map((applicant) => [applicant.id, applicant]));
    const decisionByApplication = new Map(decisions.map((decision) => [decision.applicationId, decision]));
    return (row) => {
      const applicant = applicantById.get(row.applicantId);
      if (!applicant) {
        throw new Error('An application refers to an applicant that does not exist');
      }
      return toSummary(row, applicant, decisionByApplication.get(row.id));
    };
  }

  /**
   * One case with its decision, consents and history (newest first).
   *
   * @throws NotFoundError (404 NOT_FOUND) when the id is unknown or belongs to another tenant.
   * @throws RoleNotAllowedError (403 ROLE_NOT_ALLOWED) when the status is outside the caller's view.
   */
  async getDetail(principal: Principal, id: string): Promise<ApplicationDetail> {
    return this.detailOf(principal, await this.loadVisible(principal, id));
  }

  /**
   * The case a return has just moved to REFERRED, for the 200 response of
   * POST .../approval-decision with decision "return" (design D7). REFERRED is
   * outside the approver's case view (A-28), so a return's response skips the
   * view check, but only while that return is still the case's latest move:
   * the case is REFERRED, the application's newest approver decision is
   * `approvalDecisionId`, it is a return by this principal, and no
   * recommendation newer than it exists. Otherwise (for example a replay of the
   * key after the case moved on) this is the normal filtered read, so a saved
   * key never becomes a lasting read past the approver's view. Tenant scope
   * always applies. Use it for nothing else; every GET and every approve or
   * decline response goes through getDetail.
   *
   * @throws NotFoundError (404 NOT_FOUND) when the id is unknown or belongs to another tenant.
   * @throws RoleNotAllowedError (403 ROLE_NOT_ALLOWED) when the return is no longer the latest move and the status is outside the caller's view.
   */
  async getDetailAfterReturn(principal: Principal, id: string, approvalDecisionId: string): Promise<ApplicationDetail> {
    const application = await this.applications.findByIdInTenant(id, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!(await this.isLatestReturnBy(principal, application, approvalDecisionId))) {
      return this.getDetail(principal, id);
    }
    return this.detailOf(principal, application);
  }

  private async isLatestReturnBy(principal: Principal, application: Application, approvalDecisionId: string): Promise<boolean> {
    if (application.status !== ApplicationStatus.Referred) {
      return false;
    }
    const [newestDecision, newestRecommendation] = await Promise.all([
      this.approvals.findNewestForApplication(application.id),
      this.recommendations.findNewestForApplication(application.id),
    ]);
    return (
      newestDecision !== null &&
      newestDecision.id === approvalDecisionId &&
      newestDecision.decision === ApproverDecisionKind.Return &&
      newestDecision.approverId === principal.userId &&
      // A decision always names the newest recommendation at the time it is stored, so a different newest one is a newer recommendation.
      newestRecommendation !== null &&
      newestRecommendation.id === newestDecision.recommendationId
    );
  }

  private async detailOf(principal: Principal, application: Application): Promise<ApplicationDetail> {
    const [records, applicant, product, events, consents, recommendations, approverDecisions, offer, acceptance, booking] = await Promise.all([
      this.requireRecords(application),
      this.applicants.findOneByOrFail({ id: application.applicantId, tenantId: application.tenantId }),
      this.products.getById(application.loanProductId),
      this.events.listForApplication(application.id),
      this.consents.listForApplication(application.id),
      this.recommendations.listNewestFirst(application.id),
      this.approvals.listForApplication(application.id),
      this.offers.findByApplicationId(application.id),
      this.acceptances.findByApplicationId(application.id),
      this.bookings.findByApplicationId(application.id),
    ]);
    const [bookingCheck, bookingAttempts] = booking
      ? await Promise.all([this.bookingChecks.findByBookingId(booking.id), this.bookingAttempts.listForBooking(booking.id)])
      : [null, []];
    // Newest first: the head is the current decision. Every record of a case carries the same product, rule set
    // and scorecard versions (the database refuses a re-check that changes them), so the current one's are read.
    const { automated, current } = splitRecords(records);
    const [ruleSet, scorecard] = await Promise.all([
      this.ruleSets.findOneByOrFail({ id: current.ruleSetId }),
      this.scorecards.getById(current.scorecardId),
    ]);
    const staffNames = await this.staff.displayNamesByIds(application.tenantId, [
      ...events.flatMap((event) => (event.actorUserId ? [event.actorUserId] : [])),
      ...consents.map((consent) => consent.recordedBy),
      ...recommendations.map((recommendation) => recommendation.recommenderId),
      ...approverDecisions.map((approverDecision) => approverDecision.approverId),
      ...(offer ? [offer.preparedBy] : []),
      ...(acceptance ? [acceptance.recordedBy] : []),
      ...records.flatMap((record) => (record.requestedByUserId ? [record.requestedByUserId] : [])),
    ]);
    const bookingStaff = await this.staff.directoryByIds(application.tenantId, [
      ...(booking ? [booking.makerId] : []),
      ...(bookingCheck ? [bookingCheck.checkerId] : []),
      ...bookingAttempts.map((attempt) => attempt.triggeredBy),
    ]);
    const accountNumber = storedAccountNumber(application.status, bookingAttempts);
    // The core is asked last and with a deadline; an outage or a timeout is an answer, so the case still loads (design D9).
    const loanAccount = accountNumber === null ? null : await this.loanAccounts.read(application.tenantId, accountNumber);
    // The same account read feeds the page and the comparison: the core is not asked twice.
    const recordsAgree =
      application.status === ApplicationStatus.Booked || application.status === ApplicationStatus.Disbursed
        ? this.recordsAgree(offer, current, approverDecisions, bookingAttempts, loanAccount)
        : null;
    const viewerAuthority = await this.viewerAuthority(principal, current, recommendations[0] ?? null);
    const recommendedTerms = recommendedTermsOf(current);
    return toDetail({
      application,
      applicant,
      decision: toDecisionView(automated, product, ruleSet, scorecard),
      currentDecision: toCurrentDecisionView(current, product, ruleSet, scorecard, staffNames),
      decisionRecords: records.map((record) => toDecisionRecordSummaryView(record, staffNames)),
      consents: consents.map((consent) => toConsentView(consent, staffNames)),
      events: events.map((event) => toCaseEventView(event, staffNames)),
      productLabel: productLabel(product),
      recommendations: recommendations.map((recommendation) => toRecommendationView(recommendation, staffNames)),
      approverDecisions: [...approverDecisions].reverse().map((approverDecision) => toApproverDecisionView(approverDecision, staffNames)),
      viewerAuthority,
      actions: toCaseActions({
        role: principal.role,
        status: application.status,
        offer: { offerPrepared: offer !== null, hasTermsToOffer: hasTermsToOffer(application.status, current) },
        booking: booking ? { makerId: booking.makerId, viewerId: principal.userId } : null,
        attempts: bookingAttempts,
        current,
      }),
      pricing: await this.pricing(product, current),
      offer: offer ? toOfferView(offer, offerDifference(offer, application, recommendedTerms), staffNames) : null,
      acceptance: acceptance ? toAcceptanceView(acceptance, applicant.fullName, staffNames) : null,
      booking: booking ? toBookingView(booking, bookingStaff, bookingCheck, bookingAttempts, offer ?? noOfferBehind(booking), principal.userId) : null,
      loanAccount,
      disbursement: booking ? toDisbursementView(booking, bookingAttempts) : null,
      recordsAgree,
    });
  }

  /** The three records-agree comparisons of a BOOKED or DISBURSED case. */
  private recordsAgree(
    offer: Offer | null,
    decision: DecisionRecord,
    approverDecisions: readonly ApprovalDecision[],
    attempts: readonly BookingAttempt[],
    loanAccount: LoanAccountView | null,
  ): RecordsAgreeView {
    if (offer === null) {
      // A booking is made from the accepted offer, so a booked case without one is a defect, not a user error.
      throw new Error('The booked case has no offer');
    }
    return toRecordsAgreeView({ offer, terms: termsBehindOffer(offer, decision, approverDecisions), attempts, loanAccount });
  }

  /**
   * The rates the pinned product version stores for the decided grade, read as
   * stored. Null when the decision has no grade.
   */
  private async pricing(product: LoanProduct, decision: DecisionRecord): Promise<CasePricingView | null> {
    if (decision.grade === null) {
      return null;
    }
    const gradeRate = await this.gradeRates.findOneByOrFail({ loanProductId: product.id, grade: decision.grade });
    return toPricingView(product, gradeRate);
  }

  /**
   * An approver's own authority and whether it covers the case's current
   * recommendation, computed by the function the API applies on POST. Null for
   * every other role: the authority is the approver's own, not the case's.
   */
  private async viewerAuthority(
    principal: Principal,
    decision: DecisionRecord,
    recommendation: Recommendation | null,
  ): Promise<ViewerAuthorityView | null> {
    if (principal.role !== Role.Approver) {
      return null;
    }
    const authority = await this.authorities.findForStaffUser(principal.tenantId, principal.userId);
    return toViewerAuthority(authority, recommendation, decision);
  }

  /**
   * Recomputes the stored decision from its stored inputs, service results and
   * the versions it used (loaded by id, never the newest), and compares. Calls
   * no service and writes nothing. Same 404 and 403 rules as getDetail.
   */
  async replay(principal: Principal, id: string): Promise<ReplayResult> {
    const application = await this.loadVisible(principal, id);
    // The current decision: after a re-check, the replay reproduces the re-check record, not the automated one.
    const decision = await this.requireCurrentDecision(application);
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

  /** Every decision record of the case, newest first. */
  private async requireRecords(application: Application): Promise<DecisionRecord[]> {
    const records = await this.decisions.findAllByApplicationId(application.id);
    if (records.length === 0) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    return records;
  }

  private async requireCurrentDecision(application: Application): Promise<DecisionRecord> {
    const decision = await this.decisions.findCurrentByApplicationId(application.id);
    if (!decision) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    return decision;
  }
}
