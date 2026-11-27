import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiBody, type ApiBodyOptions, ApiTags } from '@nestjs/swagger';
import { SignInDto, SignInService } from '@whitebank-lending-mvp/base';
import {
  CONSOLES,
  HTTP_STATUS,
  MAX_EMAIL_LENGTH,
  MAX_PASSWORD_BYTES,
  Public,
  type SignInResponse,
} from '@whitebank-lending-mvp/core';
import { SignInThrottlerGuard } from './sign-in-throttler.guard';

/** OpenAPI description of the body. The DTO lives in packages/base, which carries no Swagger metadata. */
const SIGN_IN_BODY: ApiBodyOptions = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['email', 'password', 'console'],
    properties: {
      email: { type: 'string', format: 'email', maxLength: MAX_EMAIL_LENGTH, example: 'paolo.tan@whitebank.test' },
      password: { type: 'string', description: `At most ${MAX_PASSWORD_BYTES} bytes (bcrypt reads no further).` },
      console: { type: 'string', enum: [...CONSOLES] },
    },
  },
};

@ApiTags('auth')
@Controller('auth')
export class SignInController {
  constructor(private readonly signInService: SignInService) {}

  @Public()
  @UseGuards(SignInThrottlerGuard)
  @Post('sign-in')
  @HttpCode(HTTP_STATUS.Ok)
  @ApiBody(SIGN_IN_BODY)
  signIn(@Body() body: SignInDto): Promise<SignInResponse> {
    return this.signInService.signIn(body);
  }
}
