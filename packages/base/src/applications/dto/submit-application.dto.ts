import {
  AMOUNT_PATTERN,
  CONSENT_TYPES,
  type ConsentType,
  INPUT_MESSAGES,
  MAX_MONTHLY_INCOME,
  type SubmitApplicationRequest,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import {
  IsArray,
  IsDefined,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Validate,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';

/** A positive income of at most MAX_MONTHLY_INCOME. The pattern has already passed, so the value parses. */
@ValidatorConstraint({ name: 'monthlyIncomeInRange', async: false })
class MonthlyIncomeInRange implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string' || !AMOUNT_PATTERN.test(value)) {
      return false;
    }
    const income = toDecimal(value);
    return income.greaterThan(0) && income.lessThanOrEqualTo(toDecimal(MAX_MONTHLY_INCOME));
  }

  defaultMessage(): string {
    return INPUT_MESSAGES.incomeInvalid;
  }
}

/**
 * POST /api/v1/applications body. Fields are `declare`d: class-transformer fills
 * them from the request, and the validators reject anything missing or of the
 * wrong type. `@IsDefined` runs first, so a missing field reports "required"
 * and a present but malformed one reports the format message. Limits that come
 * from the stored product version are checked in SubmitApplicationService.
 */
export class SubmitApplicationDto implements SubmitApplicationRequest {
  @IsDefined({ message: INPUT_MESSAGES.applicantRequired })
  @IsUUID(undefined, { message: INPUT_MESSAGES.applicantUnknown })
  declare readonly applicantId: string;

  @IsDefined({ message: INPUT_MESSAGES.amountRequired })
  @IsString({ message: INPUT_MESSAGES.amountInvalid })
  @Matches(AMOUNT_PATTERN, { message: INPUT_MESSAGES.amountInvalid })
  declare readonly amount: string;

  @IsDefined({ message: INPUT_MESSAGES.tenorRequired })
  @IsInt({ message: INPUT_MESSAGES.tenorInvalid })
  declare readonly tenorMonths: number;

  @IsDefined({ message: INPUT_MESSAGES.declaredIncomeRequired })
  @IsString({ message: INPUT_MESSAGES.incomeInvalid })
  @Validate(MonthlyIncomeInRange)
  declare readonly declaredMonthlyIncome: string;

  @IsDefined({ message: INPUT_MESSAGES.verifiedIncomeRequired })
  @IsString({ message: INPUT_MESSAGES.incomeInvalid })
  @Validate(MonthlyIncomeInRange)
  declare readonly verifiedMonthlyIncome: string;

  @IsDefined({ message: INPUT_MESSAGES.consentsRequired })
  @IsArray({ message: INPUT_MESSAGES.consentsRequired })
  @IsIn(CONSENT_TYPES, { each: true, message: INPUT_MESSAGES.consentsRequired })
  declare readonly consents: readonly ConsentType[];
}
