import { IsEmail, IsIn, IsNotEmpty } from 'class-validator';
import { ValidationFailedError } from '../errors/domain-error';
import { createValidationPipe } from './validation';

class SampleDto {
  @IsEmail({}, { message: 'Enter a valid email address.' })
  email!: string;

  @IsNotEmpty({ message: 'Enter your password.' })
  password!: string;

  @IsIn(['backoffice', 'admin'], { message: 'Choose the staff console or the admin console.' })
  console!: string;
}

async function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: SampleDto });
}

describe('createValidationPipe', () => {
  it('lists one entry per invalid field', async () => {
    const error = (await validate({ email: 'paolo', console: 'backoffice' }).catch((e: unknown) => e)) as ValidationFailedError;

    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error.fieldErrors).toEqual([
      { field: 'email', message: 'Enter a valid email address.' },
      { field: 'password', message: 'Enter your password.' },
    ]);
  });

  it('rejects fields the endpoint does not accept', async () => {
    const error = (await validate({
      email: 'paolo.tan@whitebank.test',
      password: 'x',
      console: 'backoffice',
      role: 'approver',
    }).catch((e: unknown) => e)) as ValidationFailedError;

    expect(error.fieldErrors).toEqual([{ field: 'role', message: 'This field is not accepted.' }]);
  });

  it('passes a valid body through', async () => {
    await expect(validate({ email: 'paolo.tan@whitebank.test', password: 'x', console: 'admin' })).resolves.toBeInstanceOf(
      SampleDto,
    );
  });
});

describe('createValidationPipe: keys class-transformer would skip', () => {
  const valid = { email: 'paolo.tan@whitebank.test', password: 'x', console: 'backoffice' };

  it.each(['__proto__', 'constructor', 'prototype'])('refuses an own "%s" key as a field the endpoint does not accept', async (key) => {
    const body = JSON.parse(`{"email":"paolo.tan@whitebank.test","password":"x","console":"backoffice","${key}":{"role":"tenant_admin"}}`);

    const error = (await validate(body).catch((e: unknown) => e)) as ValidationFailedError;

    expect(error).toBeInstanceOf(ValidationFailedError);
    expect(error.fieldErrors).toEqual([{ field: key, message: 'This field is not accepted.' }]);
  });

  it('does not refuse a normal body', async () => {
    await expect(validate(valid)).resolves.toBeInstanceOf(SampleDto);
  });
});
