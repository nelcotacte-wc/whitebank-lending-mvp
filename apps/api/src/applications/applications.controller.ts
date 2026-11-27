import { Body, Controller, Get, HttpStatus, Param, Post, Res } from '@nestjs/common';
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
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import {
  ApplicationReadService,
  SubmitApplicationDto,
  SubmitApplicationService,
} from '@whitebank-lending-mvp/base';
import {
  Access,
  AMOUNT_PATTERN,
  type ApplicationDetail,
  type ApplicationFormOptions,
  type ApplicationSummary,
  CONSENT_TYPES,
  Console,
  CurrentPrincipal,
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENT_REPLAYED_HEADER,
  IdempotencyKey,
  MAX_MONTHLY_INCOME,
  type Principal,
  type ReplayResult,
  Role,
  UuidParamPipe,
} from '@whitebank-lending-mvp/core';
import { API_PREFIX } from '../bootstrap';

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
    headers: { Location: { description: 'The new case: /api/applications/<id>.', schema: { type: 'string' } } },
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
      response.setHeader('Location', `/${API_PREFIX}/applications/${applicationId}`);
    }
    return detail;
  }

  /** The cases this role may see, newest first. */
  @Get()
  @Access({ console: Console.Backoffice, roles: STAFF_ROLES })
  @ApiOkResponse({ description: "The role's case list." })
  @ApiForbiddenResponse({ description: 'ROLE_NOT_ALLOWED: this role has no case list.' })
  list(@CurrentPrincipal() principal: Principal): Promise<ApplicationSummary[]> {
    return this.reads.list(principal);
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
