import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { E_SIGNATURE_PORT, type ESignaturePort } from '@whitebank-lending-mvp/contracts';
import {
  type AcceptOfferRequest,
  ApplicationStatus,
  ConcurrentUpdateError,
  InvalidStatusTransitionError,
  NotFoundError,
  OfferNotAvailableError,
  type Principal,
  REVIEW_MESSAGES,
  RoleNotAllowedError,
  SimulatedServiceUnavailableError,
} from '@whitebank-lending-mvp/core';
import { DataSource, Repository } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { ApplicationLifecycle } from '../application-lifecycle/application-lifecycle';
import type { Application } from '../applications/application.entity';
import { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';
import { callWithDeadline } from '../decisioning/port-deadline';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { assertReplay, isUniqueViolationOn } from '../idempotency';
import { offerAcceptanceFingerprint, offerDocumentFingerprint } from './offer-acceptance-fingerprint';
import { offerAcceptanceReason } from './offer-acceptance-reason';
import type { OfferAcceptance } from './offer-acceptance.entity';
import {
  OFFER_ACCEPTANCE_APPLICATION_CONSTRAINT,
  OFFER_ACCEPTANCE_KEY_CONSTRAINT,
  OFFER_ACCEPTANCE_OFFER_CONSTRAINT,
  OfferAcceptancesRepository,
} from './offer-acceptances.repository';
import { OffersRepository } from './offers.repository';

/** How staff call the simulated e-signature service in a 503 detail. */
const E_SIGNATURE_LABEL = 'E-signature';

/** Ids only: the read side builds ApplicationDetail from them. */
export interface AcceptOfferResult {
  readonly applicationId: string;
  /** True when the Idempotency-Key had already created this acceptance (the controller answers 200 with the replay header). */
  readonly replayed: boolean;
}

/**
 * A loan officer records the borrower's acceptance of the prepared offer (AIM-6, design D1, D5, D6).
 * The checks before signing give fast, clear answers. The simulated e-signature is asked outside any
 * transaction; then one transaction stores the acceptance and moves the case to OFFER_ACCEPTED with its
 * history entry. The version check and the unique keys are what hold under concurrency. A signature
 * obtained before a lost race is never referenced (a limitation, S3-6: a real provider would need a void call).
 */
@Injectable()
export class OfferAcceptanceService {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly applications: ApplicationsRepository,
    private readonly lifecycle: ApplicationLifecycle,
    private readonly offers: OffersRepository,
    private readonly acceptances: OfferAcceptancesRepository,
    @InjectRepository(Applicant) private readonly applicants: Repository<Applicant>,
    @Inject(E_SIGNATURE_PORT) private readonly eSignature: ESignaturePort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
  ) {}

  /**
   * Check order (the first failure answers): the key (replay or reuse), the case in the caller's tenant
   * and view, its version, its status, the offer, then the e-signature outside the transaction. The body
   * (`borrowerAccepted` true) is validated before this is called.
   *
   * @throws IdempotencyKeyReusedError (409) when the key was used by another user, for another case or body.
   * @throws NotFoundError (404) for an unknown case or one in another tenant.
   * @throws RoleNotAllowedError (403) when the case is outside the caller's view.
   * @throws ConcurrentUpdateError (409) when the case version is not `request.version`, or another move won.
   * @throws InvalidStatusTransitionError (409) when the case is at the current version but not AUTO_APPROVED or APPROVED.
   * @throws OfferNotAvailableError (409) when no offer was prepared; the e-signature service is not called.
   * @throws SimulatedServiceUnavailableError (503) when the e-signature service is in outage or times out; nothing is stored.
   */
  async accept(
    principal: Principal,
    applicationId: string,
    request: AcceptOfferRequest,
    idempotencyKey: string,
  ): Promise<AcceptOfferResult> {
    const fingerprint = offerAcceptanceFingerprint(applicationId, request);
    const existing = await this.acceptances.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (existing) {
      return this.answerForExistingKey(existing, principal, fingerprint);
    }

    const application = await this.loadAcceptable(principal, applicationId, request);
    const offer = await this.offers.findByApplicationId(application.id);
    if (!offer) {
      throw new OfferNotAvailableError(REVIEW_MESSAGES.prepareOfferFirst);
    }
    const applicant = await this.applicants.findOneByOrFail({ id: application.applicantId, tenantId: application.tenantId });

    // One value, sent to the e-signature service and stored with the acceptance: what was signed is what is on record.
    const documentReference = offer.id;
    const documentFingerprint = offerDocumentFingerprint(offer);
    const signed = await callWithDeadline(this.timeoutMs, (options) =>
      this.eSignature.sign(
        {
          tenantId: principal.tenantId,
          idempotencyKey,
          signerReference: applicant.customerRef,
          documentReference,
          documentFingerprint,
        },
        options,
      ),
    );
    if (signed.status === 'unavailable') {
      throw new SimulatedServiceUnavailableError(E_SIGNATURE_LABEL, signed.cause, REVIEW_MESSAGES.nothingRecorded);
    }
    const signature = signed.result;

    try {
      await this.dataSource.transaction(async (manager) => {
        const stored = await this.acceptances.record(manager, {
          tenantId: principal.tenantId,
          applicationId: application.id,
          offerId: offer.id,
          documentReference,
          documentFingerprint,
          recordedBy: principal.userId,
          signatureReference: signature.signatureReference,
          signatureProvider: signature.provider,
          signedAt: new Date(signature.signedAt),
          idempotencyKey,
          requestFingerprint: fingerprint,
        });
        await this.lifecycle.move(manager, {
          applicationId: application.id,
          tenantId: principal.tenantId,
          from: application.status,
          to: ApplicationStatus.OfferAccepted,
          actor: { type: 'staff', userId: principal.userId, role: principal.role },
          expectedVersion: request.version,
          reason: offerAcceptanceReason(principal.displayName, stored.signatureReference),
          changes: {
            before: { status: application.status },
            after: {
              status: ApplicationStatus.OfferAccepted,
              offerId: offer.id,
              acceptanceId: stored.id,
              signatureReference: stored.signatureReference,
              signatureProvider: stored.signatureProvider,
            },
          },
        });
      });
      return { applicationId: application.id, replayed: false };
    } catch (error) {
      if (
        isUniqueViolationOn(error, [
          OFFER_ACCEPTANCE_KEY_CONSTRAINT,
          OFFER_ACCEPTANCE_APPLICATION_CONSTRAINT,
          OFFER_ACCEPTANCE_OFFER_CONSTRAINT,
        ])
      ) {
        return this.resolveConflict(principal, idempotencyKey, fingerprint);
      }
      throw error;
    }
  }

  /** A same-user, same-body repeat is a replay; anything else reusing the key is refused. */
  private answerForExistingKey(existing: OfferAcceptance, principal: Principal, fingerprint: string): AcceptOfferResult {
    assertReplay(
      { userId: existing.recordedBy, fingerprint: existing.requestFingerprint },
      { userId: principal.userId, fingerprint },
    );
    return { applicationId: existing.applicationId, replayed: true };
  }

  /**
   * A unique violation means a concurrent writer got there first. If it used this key, this is a replay
   * (or a reused key); if the application or offer was accepted under another key, another acceptance won
   * the case, so this one reads as a lost race.
   */
  private async resolveConflict(principal: Principal, idempotencyKey: string, fingerprint: string): Promise<AcceptOfferResult> {
    const byKey = await this.acceptances.findByIdempotencyKey(principal.tenantId, idempotencyKey);
    if (!byKey) {
      throw new ConcurrentUpdateError();
    }
    return this.answerForExistingKey(byKey, principal, fingerprint);
  }

  /** The case, only if it is visible to the caller, at the version the page was rendered from and AUTO_APPROVED or APPROVED (design D5: version first). */
  private async loadAcceptable(principal: Principal, applicationId: string, request: AcceptOfferRequest): Promise<Application> {
    const application = await this.applications.findByIdInTenant(applicationId, principal.tenantId);
    if (!application) {
      throw new NotFoundError();
    }
    if (!isInCaseView(principal.role, application.status)) {
      throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
    }
    if (application.version !== request.version) {
      throw new ConcurrentUpdateError();
    }
    if (application.status !== ApplicationStatus.AutoApproved && application.status !== ApplicationStatus.Approved) {
      throw new InvalidStatusTransitionError(application.status, ApplicationStatus.OfferAccepted);
    }
    return application;
  }
}
