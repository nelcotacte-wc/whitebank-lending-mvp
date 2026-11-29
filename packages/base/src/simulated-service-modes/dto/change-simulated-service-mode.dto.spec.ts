import { createValidationPipe, ValidationFailedError } from '@whitebank-lending-mvp/core';
import { ChangeSimulatedServiceModeDto } from './change-simulated-service-mode.dto';

function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: ChangeSimulatedServiceModeDto });
}

async function fieldsOf(body: unknown): Promise<string[]> {
  try {
    await validate(body);
  } catch (error) {
    if (error instanceof ValidationFailedError) {
      return error.fieldErrors.map((fieldError) => fieldError.field);
    }
    throw error;
  }
  return [];
}

describe('ChangeSimulatedServiceModeDto (simulated-service-modes spec: Only a service\'s allowed modes are accepted)', () => {
  it.each(['normal', 'outage', 'timeout', 'timeout_after_commit'])('accepts the mode %s', async (mode) => {
    await expect(validate({ mode })).resolves.toMatchObject({ mode });
  });

  it.each([['broken'], [''], [undefined], [null], [1], ['NORMAL']])('refuses the mode %p, naming mode', async (mode) => {
    await expect(fieldsOf({ mode })).resolves.toEqual(['mode']);
  });

  it('refuses a missing mode, naming mode', async () => {
    await expect(fieldsOf({})).resolves.toEqual(['mode']);
  });

  it('refuses an extra field, naming that field', async () => {
    await expect(fieldsOf({ mode: 'outage', reason: 'demo' })).resolves.toEqual(['reason']);
  });
});
