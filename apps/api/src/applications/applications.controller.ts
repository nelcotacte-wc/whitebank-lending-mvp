import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  type ApiBodyOptions,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  AcceptOfferDto,
  ApplicationReadService,
  ApproverDecisionDto,
  ApproverDecisionService,
  BookingActionDto,
  CheckBookingService,
  DecisionRecheckService,
  ListApplicationsQueryDto,
  OfferAcceptanceService,
  OfferService,
  RecheckDto,
  RecommendationService,
  RecommendDto,
  RetryBookingService,
  RetryPayoutService,
  SubmitApplicationDto,
  SubmitApplicationService,
  SubmitBookingDto,
  SubmitBookingService,
} from '@whitebank-lending-mvp/base';
import {
  Access,
  AMOUNT_PATTERN,
  APPLICATION_LIST_VIEWS,
  API_V1_BASE_PATH,
  type ApplicationDetail,
  type ApplicationFormOptions,
  type ApplicationSummary,
  APPROVER_DECISION_KINDS,
  ApproverDecisionKind,
  BOOKING_MESSAGES,
  type BookingActionResult,
  type CaseResponse,
  CONSENT_TYPES,
  Console,
  CurrentPrincipal,
  DESTINATION_ACCOUNT_PATTERN,
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
  LINK_HEADER,
  MAX_PAGE_LIMIT,
  nextLink,
  IdempotencyKey,
  MAX_MONTHLY_INCOME,
  type Principal,
  RECHECK_SERVICES,
  RECOMMEND_DECISIONS,
  REVIEW_REASON_CODES,
  type ReplayResult,
  MAX_REVIEW_NOTE_LENGTH,
  type OfferView,
  Role,
  UuidParamPipe,
} from '@whitebank-lending-mvp/core';

/** Every staff role may read cases; the service narrows each to its own view. */
const STAFF_ROLES = [Role.LoanOfficer, Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor];

/** OpenAPI description of the submit body. The DTO lives in packages/base, which carries no Swagger metadata. */
const SUBMIT_APPLICATION_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['applicantId', 'amount', 'tenorMonths', 'declaredMonthlyIncome', 'verifiedMonthlyIncome', 'consents'],
    properties: {
      applicantId: { type: 'string', format: 'uuid' },
      amount: { type: 'string', pattern: AMOUNT_PATTERN.source, example: '150000.00', description: 'Pesos as a decimal string; limits come from the product.' },
      tenorMonths: { type: 'integer', example: 24 },
      declaredMonthlyIncome: { type: 'string', pattern: AMOUNT_PATTERN.source, example: '85000.00', description: `Above zero, up to ${MAX_MONTHLY_INCOME}.` },
      verifiedMonthlyIncome: { type: 'string', pattern: AMOUNT_PATTERN.source, example: '85000.00', description: `Above zero, up to ${MAX_MONTHLY_INCOME}.` },
      consents: { type: 'array', items: { type: 'string', enum: [...CONSENT_TYPES] }, description: 'All three consents are required.' },
    },
  },
};

/** OpenAPI description of the recommendation body. The DTO lives in packages/base, which carries no Swagger metadata. */
const RECOMMEND_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['version', 'decision'],
    properties: {
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
      decision: { type: 'string', enum: [...RECOMMEND_DECISIONS] },
      amount: { type: 'string', pattern: AMOUNT_PATTERN.source, example: '120000.00', description: 'Counter-offer only.' },
      tenorMonths: { type: 'integer', example: 36, description: 'Counter-offer only.' },
      reasonCode: { type: 'string', enum: [...REVIEW_REASON_CODES], description: 'Required with a counter-offer or a decline.' },
      note: { type: 'string', maxLength: MAX_REVIEW_NOTE_LENGTH, description: 'Required with a counter-offer or a decline.' },
    },
  },
};

/** OpenAPI description of the re-check body. The DTO lives in packages/base, which carries no Swagger metadata. */
const RECHECK_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['service', 'version'],
    properties: {
      service: { type: 'string', enum: [...RECHECK_SERVICES], description: 'The one simulated service to call again.' },
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
    },
  },
};

/** OpenAPI description of the approver decision body. There is no amount or tenor: the approver can't change the terms. */
const APPROVER_DECISION_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['version', 'decision'],
    properties: {
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
      decision: { type: 'string', enum: [...APPROVER_DECISION_KINDS] },
      reasonCode: { type: 'string', enum: [...REVIEW_REASON_CODES], description: 'Required with a decline; refused with an approval or a return.' },
      note: { type: 'string', maxLength: MAX_REVIEW_NOTE_LENGTH, description: 'Required with a decline or a return; optional with an approval.' },
    },
  },
};

/** OpenAPI description of the acceptance body. `borrowerAccepted` must be true. */
const ACCEPT_OFFER_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['version', 'borrowerAccepted'],
    properties: {
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
      borrowerAccepted: { type: 'boolean', enum: [true], description: 'The loan officer confirms that the borrower accepted the offer.' },
    },
  },
};

/** OpenAPI description of the booking submit body. The DTO lives in packages/base, which carries no Swagger metadata. */
const SUBMIT_BOOKING_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['version', 'destinationAccount'],
    properties: {
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
      destinationAccount: {
        type: 'string',
        pattern: DESTINATION_ACCOUNT_PATTERN.source,
        example: '100200300401',
        description: 'A synthetic settlement account for the simulated payout: 10 to 16 digits.',
      },
    },
  },
};

/** OpenAPI description of the booking check body, and of the booking retry's and payout retry's. */
const BOOKING_ACTION_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['version'],
    properties: {
      version: { type: 'integer', minimum: 1, description: 'The case version the page was rendered from.' },
    },
  },
};

interface HeaderResponse {
  status(code: number): unknown;
  setHeader(name: string, value: string): unknown;
}

/**
 * Loan applications on the staff console (role-access spec, endpoint table).
 * The service checks the case against the caller's role view; the `@Access`
 * rules here only decide which roles reach the handler at all.
 */
@ApiTags('applications')
@ApiBearerAuth()
@Controller('applications')
export class ApplicationsController {
  constructor(
    private readonly submission: SubmitApplicationService,
    private readonly reads: ApplicationReadService,
    private readonly recommendation: RecommendationService,
    private readonly rechecks: DecisionRecheckService,
    private readonly approverDecision: ApproverDecisionService,
    private readonly offers: OfferService,
    private readonly offerAcceptance: OfferAcceptanceService,
    private readonly bookingSubmission: SubmitBookingService,
    private readonly bookingCheck: CheckBookingService,
    private readonly bookingRetry: RetryBookingService,
    private readonly payoutRetry: RetryPayoutService,
  ) {}

  /** The applicants and product limits the new-application form offers. */
  @Get('form-options')
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiOkResponse({ description: 'Applicants and the personal loan limits.' })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer fills in the form.' })
  formOptions(@CurrentPrincipal() principal: Principal): Promise<ApplicationFormOptions> {
    return this.reads.formOptions(principal);
  }

  /**
   * Submits an application and returns the decided case. 201 for a new case;
   * 200 with `Idempotent-Replayed: true` when the same key and request were sent before.
   */
  @Post()
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiBody(SUBMIT_APPLICATION_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this submission. Sending the same key and body again returns the same case.',
  })
  @ApiCreatedResponse({
    description: 'The application was created and decided.',
    headers: { Location: { description: `The new case: ${API_V1_BASE_PATH}/applications/<id>.`, schema: { type: 'string' } } },
  })
  @ApiOkResponse({ description: `The same request was sent before; the existing case is returned. Header ${IDEMPOTENT_REPLAYED_HEADER}: true.` })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer submits.' })
  @ApiConflictResponse({
    description: 'DUPLICATE_OPEN_APPLICATION: the applicant already has an open application. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'VALIDATION_FAILED: missing or invalid fields, amount or tenor outside the product limits, missing consents, or a missing or invalid Idempotency-Key.',
  })
  async submit(
    @CurrentPrincipal() principal: Principal,
    @Body() body: SubmitApplicationDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<ApplicationDetail> {
    const { applicationId, replayed } = await this.submission.submit(principal, body, idempotencyKey);
    const detail = await this.reads.getDetail(principal, applicationId);
    response.status(replayed ? HttpStatus.OK : HttpStatus.CREATED);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    } else {
      response.setHeader('Location', `${API_V1_BASE_PATH}/applications/${applicationId}`);
    }
    return detail;
  }

  /**
   * A loan officer's recommendation on a REFERRED case. 200 with the case, also
   * for a replay of the same key (then with `Idempotent-Replayed: true`).
   */
  @Post(':id/recommendation')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiBody(RECOMMEND_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this recommendation. Sending the same key and body again returns the same result.',
  })
  @ApiOkResponse({ description: `The case, now RECOMMENDED. A repeat of the same request answers the same way with header ${IDEMPOTENT_REPLAYED_HEADER}: true.` })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer recommends.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'INVALID_STATUS_TRANSITION: the case is not REFERRED. CONCURRENT_UPDATE: the case changed since the version sent. NOT_APPROVABLE: no grade, no sanctions screening or identity not verified (decline instead). IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'VALIDATION_FAILED: unknown or malformed fields, a counter-offer outside the product or above the request, a missing reason code or note, no recommended terms to approve, or a missing or invalid Idempotency-Key.',
  })
  async recommend(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: RecommendDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<CaseResponse> {
    const { applicationId, replayed } = await this.recommendation.recommend(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return { case: await this.reads.getDetail(principal, applicationId) };
  }

  /**
   * A loan officer's re-check of the one simulated service that was unavailable when the case was referred.
   * 200 with the case, which stays REFERRED at the next version, also for a replay of the same key (then with
   * `Idempotent-Replayed: true`). Only the named service is called; while it is still down, nothing is stored.
   */
  @Post(':id/recheck')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiBody(RECHECK_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this re-check. Sending the same key and body again returns the same result.',
  })
  @ApiOkResponse({
    description: `{ "case": ... }: the case, still REFERRED, with a new decision record. A repeat of the same request answers the same way with header ${IDEMPOTENT_REPLAYED_HEADER}: true.`,
  })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer re-checks.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'RECHECK_NOT_AVAILABLE: the case is not REFERRED, or its current decision did not record this service as unavailable. CONCURRENT_UPDATE: the case changed since the version sent. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'VALIDATION_FAILED: an unknown, missing or malformed field, or a missing or invalid Idempotency-Key.',
  })
  @ApiServiceUnavailableResponse({
    description: 'DEPENDENCY_UNAVAILABLE: the simulated service is still in outage or timed out. Nothing was changed; try again when it is back.',
  })
  async recheck(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: RecheckDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<CaseResponse> {
    const { applicationId, replayed } = await this.rechecks.recheck(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return { case: await this.reads.getDetail(principal, applicationId) };
  }

  /**
   * An approver's decision on a RECOMMENDED case: approve, decline or return. 200
   * with the case, also for a replay of the same key (then with `Idempotent-Replayed: true`).
   */
  @Post(':id/approval-decision')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.Approver] })
  @ApiBody(APPROVER_DECISION_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this decision. Sending the same key and body again returns the same result.',
  })
  @ApiOkResponse({ description: `The case, now APPROVED, DECLINED or REFERRED (returned). A repeat of the same request answers the same way with header ${IDEMPOTENT_REPLAYED_HEADER}: true.` })
  @ApiForbiddenResponse({
    description:
      'ROLE_NOT_ALLOWED: only an approver decides. SELF_APPROVAL_NOT_ALLOWED: you made the current recommendation. AUTHORITY_EXCEEDED: the amount or grade is outside your approval authority (approval only).',
  })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'INVALID_STATUS_TRANSITION: the case is not RECOMMENDED. CONCURRENT_UPDATE: the case changed since the version sent. NOT_APPROVABLE: the recommendation is a decline, or the case has no grade, no sanctions screening or an unverified identity (approval only). IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({
    description:
      'VALIDATION_FAILED: unknown or malformed fields (including any amount or tenor), a decline without a reason code or note, a return without a note, or a missing or invalid Idempotency-Key.',
  })
  async decide(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: ApproverDecisionDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<CaseResponse> {
    const { applicationId, decision, approvalDecisionId, replayed } = await this.approverDecision.decide(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    // Design D7: a return leaves the approver's view (REFERRED), so only its response skips the view filter,
    // and only while that return is still the case's latest move (a later replay is read through the filter).
    const detail =
      decision === ApproverDecisionKind.Return
        ? await this.reads.getDetailAfterReturn(principal, applicationId, approvalDecisionId)
        : await this.reads.getDetail(principal, applicationId);
    return { case: detail };
  }

  /**
   * The loan officer prepares the offer for an AUTO_APPROVED or APPROVED case: the simulated core banking
   * service quotes the terms and the figures are stored as it returned them. 201 with the offer when it is
   * created; 200 with the stored offer when the case already had one (the core is not asked again).
   * There is no Idempotency-Key: a case has one offer, and the database allows no second.
   */
  @Post(':id/offer')
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiCreatedResponse({ description: 'The offer was prepared from the simulated core banking quote.' })
  @ApiOkResponse({ description: 'The case already had an offer; it is returned unchanged.' })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer prepares an offer.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description: 'OFFER_NOT_AVAILABLE: the case is not AUTO_APPROVED or APPROVED, or it has no amount to offer.',
  })
  @ApiServiceUnavailableResponse({
    description: 'DEPENDENCY_UNAVAILABLE: the simulated core banking service is in outage or timed out. No offer was prepared; try again.',
  })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: the id is not a UUID.' })
  async prepareOffer(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<OfferView> {
    const { applicationId, created } = await this.offers.prepare(principal, id);
    response.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    const { offer } = await this.reads.getDetail(principal, applicationId);
    if (!offer) {
      // The offer was stored or found a moment ago and offers are never deleted, so this is a defect.
      throw new Error('The prepared offer could not be read back');
    }
    return offer;
  }

  /**
   * The loan officer records that the borrower accepted the offer and signed it with the simulated
   * e-signature service. 200 with the case, also for a replay of the same key (then with
   * `Idempotent-Replayed: true`).
   */
  @Post(':id/offer-acceptance')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOfficer] })
  @ApiBody(ACCEPT_OFFER_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this acceptance. Sending the same key and body again returns the same result.',
  })
  @ApiOkResponse({ description: `The case, now OFFER_ACCEPTED. A repeat of the same request answers the same way with header ${IDEMPOTENT_REPLAYED_HEADER}: true.` })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only the loan officer records an acceptance.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'INVALID_STATUS_TRANSITION: the case is not AUTO_APPROVED or APPROVED. CONCURRENT_UPDATE: the case changed since the version sent. OFFER_NOT_AVAILABLE: prepare the offer first. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiServiceUnavailableResponse({
    description: 'DEPENDENCY_UNAVAILABLE: the simulated e-signature service is in outage or timed out. Nothing was recorded; try again.',
  })
  @ApiUnprocessableEntityResponse({
    description: 'VALIDATION_FAILED: borrowerAccepted is not true, unknown or malformed fields, or a missing or invalid Idempotency-Key.',
  })
  async acceptOffer(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: AcceptOfferDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<CaseResponse> {
    const { applicationId, replayed } = await this.offerAcceptance.accept(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return { case: await this.reads.getDetail(principal, applicationId) };
  }

  /**
   * Loan operations submits the booking of an OFFER_ACCEPTED case with a synthetic payout destination. 200
   * with `{ applicationId, status, version, outcome }`, the outcome being the booking; a replay of the same
   * key answers the original result (then with `Idempotent-Replayed: true`). No simulated service is called.
   */
  @Post(':id/booking')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOperations] })
  @ApiBody(SUBMIT_BOOKING_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this submit. Sending the same key and body again returns the original result.',
  })
  @ApiOkResponse({
    description: `The booking was submitted for check: the case is BOOKING_PENDING_CHECK. A repeat of the same request answers the original result with header ${IDEMPOTENT_REPLAYED_HEADER}: true.`,
  })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only loan operations submits a booking.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'CONCURRENT_UPDATE: the case changed since the version sent. INVALID_STATUS_TRANSITION: the case is not OFFER_ACCEPTED. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({
    description: `VALIDATION_FAILED: unknown or malformed fields, a destinationAccount that is not 10 to 16 digits ("${BOOKING_MESSAGES.destinationAccountInvalid}"), or a missing or invalid Idempotency-Key.`,
  })
  async submitBooking(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: SubmitBookingDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<BookingActionResult> {
    const { result, replayed } = await this.bookingSubmission.submit(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return result;
  }

  /**
   * A loan operations supervisor, other than the maker, checks a BOOKING_PENDING_CHECK case: the simulated core
   * opens the loan account, and when it is BOOKED the payout follows in the same request. 200 with
   * `{ applicationId, status, version, outcome, payout? }` for every performed check, whether it ended
   * DISBURSED, BOOKED with a failed payout, or BOOKING_FAILED; a replay of the same key answers the original
   * result (then with `Idempotent-Replayed: true`).
   */
  @Post(':id/booking/check')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOperationsSupervisor] })
  @ApiBody(BOOKING_ACTION_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this check. Sending the same key and body again returns the original result.',
  })
  @ApiOkResponse({
    description: `The check was performed: the status is DISBURSED, BOOKED (the payout failed or was completed by another request) or BOOKING_FAILED, and the outcome holds this request's attempts. A repeat of the same request answers the original result with header ${IDEMPOTENT_REPLAYED_HEADER}: true.`,
  })
  @ApiForbiddenResponse({
    description: 'ROLE_NOT_ALLOWED: only a loan operations supervisor checks. SELF_CHECK_NOT_ALLOWED: you submitted this booking; a different user must check it.',
  })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'CONCURRENT_UPDATE: the case changed since the version sent, or another check won. INVALID_STATUS_TRANSITION: the case is not BOOKING_PENDING_CHECK. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: unknown or malformed fields, or a missing or invalid Idempotency-Key.' })
  async checkBooking(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: BookingActionDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<BookingActionResult> {
    const { result, replayed } = await this.bookingCheck.check(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return result;
  }

  /**
   * Loan operations, the maker included, retries a BOOKING_FAILED case whose latest cause is `unavailable`:
   * the simulated core is asked again with the booking's own key and the identical request, so the earlier
   * check stands. On success the case is BOOKED and the payout follows in the same request. 200 with
   * `{ applicationId, status, version, outcome, payout? }` for every performed retry, also one that failed
   * again and left the case BOOKING_FAILED; a replay of the same key answers the original result (then with
   * `Idempotent-Replayed: true`).
   */
  @Post(':id/booking/retry')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOperations] })
  @ApiBody(BOOKING_ACTION_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this retry. Sending the same key and body again returns the original result.',
  })
  @ApiOkResponse({
    description: `The retry was performed: the status is DISBURSED, BOOKED (the payout failed or was completed by another request) or BOOKING_FAILED (the core failed again), and the outcome holds this request's attempts. A repeat of the same request answers the original result with header ${IDEMPOTENT_REPLAYED_HEADER}: true.`,
  })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only loan operations retries a booking.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'CONCURRENT_UPDATE: the case changed since the version sent, or another request moved it meanwhile. INVALID_STATUS_TRANSITION: the case is not BOOKING_FAILED. RETRY_NOT_AVAILABLE: the latest cause is rejected or mismatch. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: unknown or malformed fields, or a missing or invalid Idempotency-Key.' })
  async retryBooking(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: BookingActionDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<BookingActionResult> {
    const { result, replayed } = await this.bookingRetry.retry(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return result;
  }

  /**
   * Loan operations, the maker included, retries the payout of a BOOKED case whose latest payout attempt was
   * `unavailable`, or that has none: the simulated disbursement service is asked again with the booking's own
   * key, so it holds one disbursement. On success the case is DISBURSED. 200 with
   * `{ applicationId, status, version, outcome }`, also for a retry that failed again and left the case
   * BOOKED; a replay of the same key answers the original result (then with `Idempotent-Replayed: true`).
   */
  @Post(':id/disbursement/retry')
  @HttpCode(HttpStatus.OK)
  @Access({ console: Console.Backoffice, roles: [Role.LoanOperations] })
  @ApiBody(BOOKING_ACTION_BODY)
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: 'A UUID that identifies this retry. Sending the same key and body again returns the original result.',
  })
  @ApiOkResponse({
    description: `The retry was performed: the status is DISBURSED, or BOOKED when the payout failed again, and the outcome holds this request's payout attempt. A repeat of the same request answers the original result with header ${IDEMPOTENT_REPLAYED_HEADER}: true.`,
  })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: only loan operations retries a payout.' })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiConflictResponse({
    description:
      'CONCURRENT_UPDATE: the case changed since the version sent, or another request disbursed it meanwhile. INVALID_STATUS_TRANSITION: the case is not BOOKED. RETRY_NOT_AVAILABLE: the latest payout cause is rejected or mismatch. IDEMPOTENCY_KEY_REUSED: the key was used for a different request.',
  })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: unknown or malformed fields, or a missing or invalid Idempotency-Key.' })
  async retryDisbursement(
    @CurrentPrincipal() principal: Principal,
    @Param('id', UuidParamPipe) id: string,
    @Body() body: BookingActionDto,
    @IdempotencyKey() idempotencyKey: string,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<BookingActionResult> {
    const { result, replayed } = await this.payoutRetry.retry(principal, id, body, idempotencyKey);
    if (replayed) {
      response.setHeader(IDEMPOTENT_REPLAYED_HEADER, 'true');
    }
    return result;
  }

  /**
   * The cases this role may see, newest first. With `?view=booking-exceptions`: within that view, the BOOKING_FAILED
   * cases and the BOOKED cases with no successful payout, each row with its `bookingException` (kind, label, cause).
   */
  @Get()
  @Access({ console: Console.Backoffice, roles: STAFF_ROLES })
  @ApiQuery({
    name: 'view',
    required: false,
    enum: APPLICATION_LIST_VIEWS,
    description: 'booking-exceptions lists the failed bookings and the booked cases that have no payout, within the role view.',
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: MAX_PAGE_LIMIT,
    description: `The most cases on the page, 1 to ${MAX_PAGE_LIMIT}. Without it the answer is up to 200 cases and has no ${LINK_HEADER} header.`,
  })
  @ApiQuery({
    name: 'cursor',
    required: false,
    type: String,
    format: 'uuid',
    description: 'The id of the last case of the previous page: the list continues with the cases older than it. It must be a case of your tenant.',
  })
  @ApiOkResponse({
    description: `The role's case list, or its booking exceptions, newest first. When older cases may remain, header ${LINK_HEADER} holds the next page as <...>; rel="next". With booking exceptions a page can hold fewer than limit and still have a next page, so follow ${LINK_HEADER} rather than counting.`,
    headers: {
      [LINK_HEADER]: {
        description: 'The relative reference of the next page, rel="next". Absent on the last page and when neither limit nor cursor was sent.',
        schema: { type: 'string' },
      },
    },
  })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: this role has no case list.' })
  @ApiUnprocessableEntityResponse({
    description: 'VALIDATION_FAILED: the view is not one this list has, the limit is not a whole number from 1 to 100, or the cursor is not the id of a case in your tenant (an unknown id and another tenant\'s id answer alike).',
  })
  async list(
    @CurrentPrincipal() principal: Principal,
    @Query() query: ListApplicationsQueryDto,
    @Res({ passthrough: true }) response: HeaderResponse,
  ): Promise<ApplicationSummary[]> {
    const { items, nextCursor } = await this.reads.listPageForView(principal, query);
    if (nextCursor !== null && query.limit !== undefined) {
      response.setHeader(LINK_HEADER, nextLink({ limit: query.limit, cursor: nextCursor, view: query.view }));
    }
    return items;
  }

  /** One case: application, consents, decision and history. */
  @Get(':id')
  @Access({ console: Console.Backoffice, roles: STAFF_ROLES })
  @ApiOkResponse({ description: 'The case.' })
  @ApiForbiddenResponse({ description: "ROLE_NOT_ALLOWED: the case is outside this role's view." })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: the id is not a UUID.' })
  detail(@CurrentPrincipal() principal: Principal, @Param('id', UuidParamPipe) id: string): Promise<ApplicationDetail> {
    return this.reads.getDetail(principal, id);
  }

  /** Re-runs the stored decision inputs and says whether the outcome is the same. */
  @Get(':id/decision-record/replay')
  @Access({ console: Console.Backoffice, roles: STAFF_ROLES })
  @ApiOkResponse({ description: 'Whether the stored decision reproduces.' })
  @ApiForbiddenResponse({ description: "ROLE_NOT_ALLOWED: the case is outside this role's view." })
  @ApiNotFoundResponse({ description: 'NOT_FOUND: no case with this id in your tenant.' })
  @ApiUnprocessableEntityResponse({ description: 'VALIDATION_FAILED: the id is not a UUID.' })
  replay(@CurrentPrincipal() principal: Principal, @Param('id', UuidParamPipe) id: string): Promise<ReplayResult> {
    return this.reads.replay(principal, id);
  }
}
