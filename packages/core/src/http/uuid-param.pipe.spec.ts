import { ValidationFailedError } from '../errors/domain-error';
import { UuidParamPipe } from './uuid-param.pipe';

const ID = '3f0d5c6e-7b1a-4e55-9c1e-5d2f6a7b8c90';

describe('UuidParamPipe', () => {
  const pipe = new UuidParamPipe();

  it('returns a UUID lower-cased', () => {
    expect(pipe.transform(ID.toUpperCase(), { data: 'id' })).toBe(ID);
  });

  it.each(['not-a-uuid', '12345', '', `${ID}-extra`, undefined, 42])('refuses %p with a field error for the parameter', (value) => {
    let caught: unknown;
    try {
      pipe.transform(value, { data: 'id' });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ValidationFailedError);
    expect((caught as ValidationFailedError).fieldErrors).toEqual([{ field: 'id', message: 'The id must be a UUID.' }]);
  });
});
