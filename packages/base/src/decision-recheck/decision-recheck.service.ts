import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import {
  ApplicationStatus,
  ConcurrentUpdateError,
  NotFoundError,
  type Principal,
  RECHECK_SERVICE_LABELS,
  type RecheckRequest,
  RecheckServiceUnavailableError,
  RoleNotAllowedError,
} from '@whitebank-lending-mvp/core';
import { DataSource, type EntityManager, Repository } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { lockApplication } from '../booking/application-lock';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import {
  DECISION_RECORD_KEY_CONSTRAINT,
  DECISION_RECORD_SEQUENCE_CONSTRAINT,
  DECISION_RECORD_SUPERSEDES_CONSTRAINT,
  DecisionRecordsRepository,
  type NewRecheckRecord,
} from '../decisioning/decision-records.repository';
import { decide, toStoredParts } from '../decisioning/engine';
import type { Available, BureauOutcome, DecisionInput, KycAmlOutcome } from '../decisioning/engine';
import { ServiceCaller } from '../decisioning/service-caller';
import { storedParts, storedServices } from '../decisioning/stored-parts';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import { ProductsRepository } from '../products/products.repository';
import { RuleSetsRepository } from '../rule-sets/rule-sets.repository';
import { ScorecardsRepository } from '../scorecards/scorecards.repository';
import { assertRecheckable } from './recheck-rules';
import { recheckFingerprint } from './recheck-fingerprint';

/** Ids only: the read side builds ApplicationDetail from them. */
export interface RecheckResult {
  readonly applicationId: string;
  /** True when the Idempotency-Key had already stored this re-check (the controller sets `Idempotent-Replayed: true`). */
  readonly replayed: boolean;
}

/** What one re-check shares across its steps. */
interface RecheckContext {
  readonly principal: Principal;
  readonly request: RecheckRequest;
  readonly idempotencyKey: string;
  readonly fingerprint: string;
}

/** What a re-check decided: the full set of service results it used, and the decision's stored parts. */
interface Redecided {
  readonly services: DecisionInput['services'];
  readonly parts: ReturnType<typeof toStoredParts>;
}

/** The fresh answer of the re-checked service, once it is known not to be unavailable. */
type AvailableOutcome = Extract<BureauOutcome, Available<unknown>> | Extract<KycAmlOutcome, Available<unknown>>;

/**
 * A loan officer's re-check of the one simulated service that was unavailable when a case was referred
 * (AIM-27, design D5). It calls that service alone, decides again from the current record's stored inputs, other
 * service result and versions, and appends the result as the next decision record. The case stays REFERRED; its
 * version rises by one. No history entry is written (Q1 option B): the record carries who, role, when and what.
 *
 * Nothing is held across the service call. The checks before it only give fast, clear answers; one short
 * transaction under the application lock then re-validates and writes, and the unique keys on the record are the
 * last word under concurrency.
 */
@Injectable()
export class DecisionRecheckService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly decisions: DecisionRecordsRepository,
    private readonly products: ProductsRepository,
    private readonly ruleSets: RuleSetsRepository,
    private readonly scorecards: ScorecardsRepository,
    private readonly serviceCaller: ServiceCaller,
    @InjectRepository(Applicant) private readonly applicants: Repository<Applicant>,
  ) {}

  /**
   * Check order (the first failure answers): the key (replay or reuse), the case in the caller's tenant and view,
   * the case status, its version, whether the current decision recorded the service as unavailable, then the
   * service itself.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, for another case or body.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the case is outside the caller's view.
   * @throws RecheckNotAvailableError (409) when the case is not REFERRED, or its current decision did not record the service as unavailable.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or changed during the call.
   * @throws RecheckServiceUnavailableError (503) when the service is still in outage or times out; nothing is stored.
   */
  async recheck(
    principal: Principal,
    applicationId: string,
    request: RecheckRequest,
    idempotencyKey: string,
  ): Promise<RecheckResult> {
    const context: RecheckContext = {
      principal,
      request,
      idempotencyKey,
      fingerprint: recheckFingerprint(applicationId, request),
    };

    const existing = await this.decisions.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, context);
    }

    const { application, current } = await this.loadRecheckable(context, applicationId);

    const outcome = await this.callService(principal, application, request.service);
    if (outcome.status === 'unavailable') {
      throw new RecheckServiceUnavailableError(RECHECK_SERVICE_LABELS[request.service], outcome.cause);
    }

    const next = await this.decideAgain(current, request.service, outcome);

    try {
      return await this.dataSource.transaction((manager) => this.write(context, applicationId, current, next, manager));
    } catch (error) {
      if (
        isUniqueViolationOn(error, [
          DECISION_RECORD_KEY_CONSTRAINT,
          DECISION_RECORD_SEQUENCE_CONSTRAINT,
          DECISION_RECORD_SUPERSEDES_CONSTRAINT,
        ])
      ) {
        return this.resolveConflict(context);
      }
      throw error;
    }
  }

  /** A same-user, same-body repeat is a replay; anything else reusing the key is refused. */
  private answerForExistingKey(existing: DecisionRecord, { principal, fingerprint }: RecheckContext): RecheckResult {
    if (existing.requestedByUserId === null || existing.requestFingerprint === null) {
      // Only a re-check carries a key, and a re-check always carries its requester and fingerprint: a defect, not a user error.
      throw new Error('The re-check record has no request details');
    }
    assertReplay(
      { userId: existing.requestedByUserId, fingerprint: existing.requestFingerprint },
      { userId: principal.userId, fingerprint },
    );
    return { applicationId: existing.applicationId, replayed: true };
  }

  /**
   * A unique violation means a concurrent writer got there first. If it used our key, this is a replay (or a
   * reused key); if it only took the sequence or the record, it changed the case, so ours is a lost race.
   */
  private async resolveConflict(context: RecheckContext): Promise<RecheckResult> {
    const byKey = await this.decisions.findByIdempotencyKey(context.principal.tenantId, context.idempotencyKey);
    if (byKey) {
      return this.answerForExistingKey(byKey, context);
    }
    throw new ConcurrentUpdateError();
  }

  /** The case in the caller's view, with its current decision, after the D5 pre-check. */
  private async loadRecheckable(
    { principal, request }: RecheckContext,
    applicationId: string,
  ): Promise<{ application: Application; current: DecisionRecord }> {
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    const current = await this.decisions.findCurrentByApplicationId(application.id);
    if (!current) {
      // A case is created and decided in one transaction, so a case without a record is a defect, not a user error.
      throw new Error('The case has no decision record');
    }
    assertRecheckable({ application, current, service: request.service, requestedVersion: request.version });
    return { application, current };
  }

  /** The one service call, outside any transaction, built from the case's applicant the way submit builds it. */
  private async callService(
    principal: Principal,
    application: Application,
    service: RecheckRequest['service'],
  ): Promise<BureauOutcome | KycAmlOutcome> {
    const applicant = await this.applicants.findOneByOrFail({ id: application.applicantId, tenantId: principal.tenantId });
    return this.serviceCaller.callOne(service, {
      tenantId: principal.tenantId,
      applicantId: applicant.id,
      customerRef: applicant.customerRef,
    });
  }

  /**
   * Decides again from the current record's stored inputs (so its decision date too), its other service's stored
   * result, and its own product, rule set, scorecard and engine versions, loaded by id, never the newest. Only
   * the re-checked service's result is new.
   */
  private async decideAgain(
    current: DecisionRecord,
    service: RecheckRequest['service'],
    outcome: AvailableOutcome,
  ): Promise<Redecided> {
    const [product, ruleSet, scorecard] = await Promise.all([
      this.products.getById(current.loanProductId),
      this.ruleSets.getById(current.ruleSetId),
      this.scorecards.getById(current.scorecardId),
    ]);
    const stored = storedServices(current);
    // The casts only pair `service` with the outcome type the caller got for it, which the compiler can't follow.
    const services: DecisionInput['services'] =
      service === 'credit_bureau'
        ? { ...stored, creditBureau: outcome as DecisionInput['services']['creditBureau'] }
        : { ...stored, kycAml: outcome as DecisionInput['services']['kycAml'] };
    const input: DecisionInput = { application: storedParts(current).inputs, services };
    const result = decide(input, ruleSet.definition, scorecard.definition, product);
    return { services, parts: toStoredParts(result) };
  }

  /**
   * The short transaction: lock the case, re-validate it against what the decision was made on, append the
   * record and raise the version. A key that was stored while this request waited for the lock is answered as
   * a replay, not as a lost race.
   */
  private async write(
    context: RecheckContext,
    applicationId: string,
    current: DecisionRecord,
    next: Redecided,
    manager: EntityManager,
  ): Promise<RecheckResult> {
    const { principal, request, idempotencyKey } = context;
    const locked = await lockApplication(manager, applicationId, principal.tenantId);
    if (!locked) {
      throw new NotFoundError();
    }
    const sameKey = await this.decisions.findByIdempotencyKey(principal.tenantId, idempotencyKey, manager);
    if (sameKey) {
      return this.answerForExistingKey(sameKey, context);
    }
    const newest = await this.decisions.findCurrentByApplicationId(applicationId, manager);
    if (locked.status !== ApplicationStatus.Referred || locked.version !== request.version || newest?.id !== current.id) {
      throw new ConcurrentUpdateError();
    }

    await this.decisions.insertRecheck(manager, toRecheckRecord(context, current, next));
    await this.lifecycle.raiseVersion(manager, {
      applicationId,
      tenantId: principal.tenantId,
      status: ApplicationStatus.Referred,
      expectedVersion: request.version,
    });
    return { applicationId, replayed: false };
  }
}

/** The record a re-check appends: the new outcome on the inputs and versions of the record it follows. */
function toRecheckRecord(
  { principal, request, idempotencyKey, fingerprint }: RecheckContext,
  current: DecisionRecord,
  { parts, services }: Redecided,
): NewRecheckRecord {
  return {
    tenantId: principal.tenantId,
    applicationId: current.applicationId,
    outcome: parts.outcome,
    score: parts.score,
    grade: parts.grade,
    reasonCodes: parts.reasonCodes,
    loanProductId: current.loanProductId,
    ruleSetId: current.ruleSetId,
    scorecardId: current.scorecardId,
    // The engine version of the record being re-checked, which the database guard requires to match. decide()
    // runs only for a replayable version (assertRecheckable), so the two are equal until a second one exists.
    engineVersion: current.engineVersion,
    inputs: { ...current.inputs },
    serviceResults: { ...services },
    evaluation: { ...parts.evaluation },
    supersedesId: current.id,
    sequence: current.sequence + 1,
    recheckedService: request.service,
    requestedByUserId: principal.userId,
    requestedByRole: principal.role,
    idempotencyKey,
    requestFingerprint: fingerprint,
  };
}
