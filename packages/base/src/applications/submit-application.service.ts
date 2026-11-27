import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  APPLICATION_STATUS_LABELS,
  ApplicationStatus,
  CLOCK,
  type Clock,
  CONSENT_TEXT_VERSIONS,
  CONSENT_TYPES,
  ConsentChannel,
  DuplicateOpenApplicationError,
  type FieldError,
  formatAmount,
  IdempotencyKeyReusedError,
  INPUT_MESSAGES,
  type Principal,
  type SubmitApplicationRequest,
  toDecimal,
  ValidationFailedError,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager, QueryFailedError, Repository } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { LifecycleActor } from '../application-lifecycle/transitions';
import { DecisionRecordsRepository } from '../decisioning/decision-records.repository';
import { decide, toStoredParts } from '../decisioning/engine';
import type { DecisionInput, DecisionResult } from '../decisioning/engine';
import { ServiceCaller } from '../decisioning/service-caller';
import type { LoanProduct } from '../products/loan-product.entity';
import { ProductsRepository } from '../products/products.repository';
import type { RuleSet } from '../rule-sets/rule-set.entity';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import type { Scorecard } from '../scorecards/scorecard.entity';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { ApplicationConsentsRepository } from './application-consents.repository';
import type { Application } from './application.entity';
import { ApplicationsRepository, type NewApplication } from './applications.repository';
import { ageOn, manilaDate } from './manila-date';
import { submissionFingerprint } from './submission-fingerprint';

/** Postgres unique_violation. */
const UNIQUE_VIOLATION = '23505';

/**
 * The two constraints that make a submission a conflict (design D3). Postgres
 * generated the first name; a DB test asserts it still exists, so a rename
 * fails a test instead of turning a conflict into a 500.
 */
export const SUBMISSION_KEY_CONSTRAINT = 'applications_tenant_id_submission_key_key';
export const OPEN_APPLICATION_INDEX = 'applications_one_open_per_applicant';

/** Ids only: the read side builds ApplicationDetail from them. */
export interface SubmitApplicationResult {
  readonly applicationId: string;
  /** True when the Idempotency-Key had already created this case (the controller answers 200). */
  readonly replayed: boolean;
}

/** What step 3 loads and pins for the case. */
interface Pinned {
  readonly applicant: Applicant;
  readonly product: LoanProduct;
  readonly ruleSet: RuleSet;
  readonly scorecard: Scorecard;
}

/** What every step of one submission shares, so the conflict path takes one argument. */
interface SubmissionContext {
  readonly principal: Principal;
  readonly idempotencyKey: string;
  readonly fingerprint: string;
  readonly pinned: Pinned;
}

/** A case id with the version the next move must expect. */
interface CaseVersion {
  readonly applicationId: string;
  readonly version: number;
}

/** What the transaction writes: the submission plus the decision input and result. */
interface CaseWork extends SubmissionContext {
  readonly input: DecisionInput;
  readonly result: DecisionResult;
}

/**
 * Captures, submits and decides an application in one request (design D2).
 * The simulated services are called outside any transaction; everything that
 * changes state (the case, its consents, the decision record and three history
 * entries) commits in one. Idempotency and "one open application" are enforced
 * by the database; the checks before the transaction only give fast, clear
 * answers, and every duplicate result goes through `resolveConflict`.
 */
@Injectable()
export class SubmitApplicationService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly consents: ApplicationConsentsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly decisions: DecisionRecordsRepository,
    private readonly serviceCaller: ServiceCaller,
    private readonly scorecards: ScorecardsRepository,
    private readonly products: ProductsRepository,
    @InjectRepository(Applicant) private readonly applicants: Repository<Applicant>,
    private readonly ruleSets: RuleSetsRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user or for another body.
   * @throws ValidationFailedError (422) for an unknown applicant, an amount or tenor outside the product's limits,
   *   or consents that are not all three.
   * @throws DuplicateOpenApplicationError (409) when the applicant already has an open application for the product.
   */
  async submit(
    principal: Principal,
    request: SubmitApplicationRequest,
    idempotencyKey: string,
  ): Promise<SubmitApplicationResult> {
    const fingerprint = submissionFingerprint(request);

    // 1. A key that already created a case answers as a replay, or is refused.
    const existing = await this.applications.findBySubmissionKey(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    // 2 and 3. Load what the case is pinned to, then check the limits and the consents.
    const pinned = await this.loadPinned(principal, request);

    const context: SubmissionContext = { principal, idempotencyKey, fingerprint, pinned };

    // 3. The duplicate pre-check. A hit may still be a replay that committed a moment ago.
    const open = await this.applications.findOpenForApplicant(
      principal.tenantId,
      pinned.applicant.id,
      pinned.product.code,
    );
    if (open) {
      return this.resolveConflict(context, open);
    }

    // 4 and 5. Services outside any transaction, then the pure decision.
    const input = await this.gatherDecisionInput(principal, request, pinned);
    const result = decide(input, pinned.ruleSet.definition, pinned.scorecard.definition, pinned.product);

    // 6. One transaction. A unique violation is a conflict, resolved the same way as the pre-check.
    try {
      const applicationId = await this.dataSource.transaction((manager) =>
        this.writeCase({ ...context, input, result }, manager),
      );
      return { applicationId, replayed: false };
    } catch (error) {
      if (isSubmissionConflict(error)) {
        return this.resolveConflict(context, null, error);
      }
      throw error;
    }
  }

  /** A same-user, same-body repeat is a replay; anything else reusing the key is refused. */
  private answerForExistingKey(
    existing: Application,
    principal: Principal,
    fingerprint: string,
  ): SubmitApplicationResult {
    if (existing.createdBy === principal.userId && existing.submissionFingerprint === fingerprint) {
      return { applicationId: existing.id, replayed: true };
    }
    throw new IdempotencyKeyReusedError();
  }

  /**
   * The one path for the duplicate pre-check hit and for both unique
   * violations: look the key up again. A match is a replay (or a reused key);
   * only no match is a real duplicate. This is what makes two identical
   * requests with one new key resolve to one case whichever constraint the
   * database reports first (design D2).
   *
   * @param context The submission being resolved.
   * @param knownOpen The open application the pre-check found, if that is how we got here.
   * @param cause The database error, rethrown when it is not a conflict we can name.
   */
  private async resolveConflict(
    { principal, idempotencyKey, fingerprint, pinned }: SubmissionContext,
    knownOpen: Application | null,
    cause?: unknown,
  ): Promise<SubmitApplicationResult> {
    const byKey = await this.applications.findBySubmissionKey(principal.tenantId, idempotencyKey);
    if (byKey) {
      return this.answerForExistingKey(byKey, principal, fingerprint);
    }
    const open =
      knownOpen ??
      (await this.applications.findOpenForApplicant(principal.tenantId, pinned.applicant.id, pinned.product.code));
    if (!open) {
      // The conflicting case is not visible as open or by key: nothing we can name, so surface the original failure.
      throw cause instanceof Error ? cause : new Error('A submission conflict could not be resolved');
    }
    throw new DuplicateOpenApplicationError(pinned.applicant.fullName, pinned.product.name, open.reference, open.id);
  }

  /** Steps 2 and 3: the applicant, the newest product version with its newest rule set and scorecard, and the checks. */
  private async loadPinned(principal: Principal, request: SubmitApplicationRequest): Promise<Pinned> {
    const product = await this.products.getNewestPersonalLoan(principal.tenantId);
    const [ruleSet, scorecard, applicant] = await Promise.all([
      this.ruleSets.newestForProduct(product.id),
      this.scorecards.newestForProduct(product.id),
      this.applicants.findOneBy({ id: request.applicantId, tenantId: principal.tenantId }),
    ]);
    if (!ruleSet || !scorecard) {
      throw new Error('The current personal loan version has no rule set or scorecard');
    }

    const errors: FieldError[] = [];
    if (!applicant) {
      errors.push({ field: 'applicantId', message: INPUT_MESSAGES.applicantUnknown });
    }
    errors.push(...limitErrors(request, product), ...consentErrors(request));
    if (errors.length > 0 || !applicant) {
      throw new ValidationFailedError(errors);
    }
    return { applicant, product, ruleSet, scorecard };
  }

  /** Steps 4 and 5: age from the Clock in Asia/Manila, then both simulated services in parallel. */
  private async gatherDecisionInput(
    principal: Principal,
    request: SubmitApplicationRequest,
    { applicant }: Pinned,
  ): Promise<DecisionInput> {
    const decisionDate = manilaDate(this.clock.now());
    const services = await this.serviceCaller.callBoth({
      tenantId: principal.tenantId,
      applicantId: applicant.id,
      customerRef: applicant.customerRef,
    });
    return {
      application: {
        amount: formatAmount(toDecimal(request.amount)),
        tenorMonths: request.tenorMonths,
        declaredMonthlyIncome: formatAmount(toDecimal(request.declaredMonthlyIncome)),
        verifiedMonthlyIncome: formatAmount(toDecimal(request.verifiedMonthlyIncome)),
        employmentType: applicant.employmentType,
        ageYears: ageOn(applicant.dateOfBirth, decisionDate),
        decisionDate,
      },
      services,
    };
  }

  /**
   * Step 6, inside the caller's transaction: all four parts run on the same
   * EntityManager, so they commit together or not at all.
   */
  private async writeCase(work: CaseWork, manager: EntityManager): Promise<string> {
    const created = await this.createDraftWithConsents(work, manager);
    const submitted = await this.submitDraft(work, created, manager);
    await this.recordDecisionAndMove(work, submitted, manager);
    return created.applicationId;
  }

  /** The case in DRAFT with its history entry, and the three consents. */
  private async createDraftWithConsents(
    { principal, idempotencyKey, fingerprint, pinned, input }: CaseWork,
    manager: EntityManager,
  ): Promise<CaseVersion> {
    const { tenantId } = principal;
    const { application: figures } = input;
    const newApplication: NewApplication = {
      tenantId,
      applicantId: pinned.applicant.id,
      loanProductId: pinned.product.id,
      productCode: pinned.product.code,
      ruleSetId: pinned.ruleSet.id,
      scorecardId: pinned.scorecard.id,
      amount: toDecimal(figures.amount),
      tenorMonths: figures.tenorMonths,
      declaredMonthlyIncome: toDecimal(figures.declaredMonthlyIncome),
      verifiedMonthlyIncome: toDecimal(figures.verifiedMonthlyIncome),
      submissionKey: idempotencyKey,
      submissionFingerprint: fingerprint,
      createdBy: principal.userId,
    };

    const created = await this.lifecycle.create(manager, {
      application: newApplication,
      actor: staffActor(principal),
      reason: 'Application captured by the loan officer.',
      changes: {
        before: {},
        after: {
          status: ApplicationStatus.Draft,
          amount: figures.amount,
          tenorMonths: figures.tenorMonths,
          declaredMonthlyIncome: figures.declaredMonthlyIncome,
          verifiedMonthlyIncome: figures.verifiedMonthlyIncome,
        },
      },
    });
    const applicationId = created.application.id;

    await this.consents.recordAll(
      manager,
      { tenantId, applicationId, recordedBy: principal.userId },
      CONSENT_TYPES.map((consentType) => ({
        consentType,
        textVersion: CONSENT_TEXT_VERSIONS[consentType],
        channel: ConsentChannel.BranchAssisted,
      })),
    );
    return { applicationId, version: created.version };
  }

  /** DRAFT to SUBMITTED, by the loan officer (named apart from the public `submit`). */
  private async submitDraft({ principal }: CaseWork, draft: CaseVersion, manager: EntityManager): Promise<CaseVersion> {
    const moved = await this.lifecycle.move(manager, {
      applicationId: draft.applicationId,
      tenantId: principal.tenantId,
      from: ApplicationStatus.Draft,
      to: ApplicationStatus.Submitted,
      actor: staffActor(principal),
      expectedVersion: draft.version,
      reason: 'Submitted by the loan officer with all three consents recorded.',
      changes: { before: { status: ApplicationStatus.Draft }, after: { status: ApplicationStatus.Submitted } },
    });
    return { applicationId: draft.applicationId, version: moved.version };
  }

  /** The decision record, then SUBMITTED to the automated outcome, by the system. */
  private async recordDecisionAndMove(
    { principal, pinned, input, result }: CaseWork,
    submitted: CaseVersion,
    manager: EntityManager,
  ): Promise<void> {
    const { tenantId } = principal;
    const applicationId = submitted.applicationId;
    const stored = toStoredParts(result);

    const record = await this.decisions.insertRecord(manager, {
      tenantId,
      applicationId,
      outcome: stored.outcome,
      score: stored.score,
      grade: stored.grade,
      reasonCodes: stored.reasonCodes,
      loanProductId: pinned.product.id,
      ruleSetId: pinned.ruleSet.id,
      scorecardId: pinned.scorecard.id,
      engineVersion: stored.engineVersion,
      inputs: { ...input.application },
      serviceResults: { ...input.services },
      evaluation: { ...stored.evaluation },
    });

    await this.lifecycle.move(manager, {
      applicationId,
      tenantId,
      from: ApplicationStatus.Submitted,
      to: stored.outcome,
      actor: SYSTEM_LIFECYCLE_ACTOR,
      expectedVersion: submitted.version,
      reason: `Automated decision: ${APPLICATION_STATUS_LABELS[stored.outcome]} (decision record ${record.id}).`,
      changes: { before: { status: ApplicationStatus.Submitted }, after: { status: stored.outcome } },
    });
  }
}

function staffActor(principal: Principal): LifecycleActor {
  return { type: 'staff', userId: principal.userId, role: principal.role };
}

const SYSTEM_LIFECYCLE_ACTOR: LifecycleActor = { type: 'system' };

/** Amount and tenor against the limits of the stored product version, as the pipe would report them. */
function limitErrors(request: SubmitApplicationRequest, product: LoanProduct): FieldError[] {
  const errors: FieldError[] = [];
  const amount = toDecimal(request.amount);
  if (amount.lessThan(product.minAmount) || amount.greaterThan(product.maxAmount)) {
    errors.push({
      field: 'amount',
      message: INPUT_MESSAGES.amountOutOfRange(formatAmount(product.minAmount), formatAmount(product.maxAmount)),
    });
  }
  if (request.tenorMonths < product.minTenorMonths || request.tenorMonths > product.maxTenorMonths) {
    errors.push({
      field: 'tenorMonths',
      message: INPUT_MESSAGES.tenorOutOfRange(product.minTenorMonths, product.maxTenorMonths),
    });
  }
  return errors;
}

/** All three consents must be given. */
function consentErrors(request: SubmitApplicationRequest): FieldError[] {
  const given = new Set(request.consents);
  return CONSENT_TYPES.every((type) => given.has(type))
    ? []
    : [{ field: 'consents', message: INPUT_MESSAGES.consentsRequired }];
}

/** True for a unique violation on the submission key or on the one-open-application index. */
function isSubmissionConflict(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driver = error.driverError as { code?: string; constraint?: string } | undefined;
  return (
    driver?.code === UNIQUE_VIOLATION &&
    (driver.constraint === SUBMISSION_KEY_CONSTRAINT || driver.constraint === OPEN_APPLICATION_INDEX)
  );
}
