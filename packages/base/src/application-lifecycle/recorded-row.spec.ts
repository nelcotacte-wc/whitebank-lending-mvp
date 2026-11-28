import { RecordedRowNotFoundError, recordedRowId } from './recorded-row';

describe('recordedRowId', () => {
  it('reads the id the caller put in changes.after', () => {
    expect(recordedRowId({ before: {}, after: { acceptanceId: 'x-1' } }, 'acceptanceId', 'not recorded')).toBe('x-1');
  });

  it.each([
    ['no after', {}],
    ['a null after', { after: null }],
    ['an array after', { after: ['x-1'] }],
    ['a missing key', { after: { other: 'x-1' } }],
    ['an id that is not a string', { after: { acceptanceId: 7 } }],
  ])("refuses %s with the caller's message", (_name, changes) => {
    const attempt = () => recordedRowId(changes, 'acceptanceId', 'not recorded');

    expect(attempt).toThrow(RecordedRowNotFoundError);
    expect(attempt).toThrow('not recorded');
  });
});
