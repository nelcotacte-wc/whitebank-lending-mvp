import {
  type Console,
  CONSOLES,
  INPUT_MESSAGES,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_BYTES,
  type SignInRequest,
} from '@whitebank-lending-mvp/core';
import { IsByteLength, IsEmail, IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * POST /api/v1/auth/sign-in body. Fields are `declare`d: class-transformer fills
 * them from the request, and the validators below reject anything missing.
 */
export class SignInDto implements SignInRequest {
  @IsEmail({}, { message: INPUT_MESSAGES.emailInvalid })
  @MaxLength(MAX_EMAIL_LENGTH, { message: INPUT_MESSAGES.emailTooLong })
  declare readonly email: string;

  @IsString({ message: INPUT_MESSAGES.passwordRequired })
  @IsNotEmpty({ message: INPUT_MESSAGES.passwordRequired })
  @IsByteLength(1, MAX_PASSWORD_BYTES, { message: INPUT_MESSAGES.passwordTooLong })
  declare readonly password: string;

  @IsIn(CONSOLES, { message: INPUT_MESSAGES.consoleInvalid })
  declare readonly console: Console;
}
