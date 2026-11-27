import { compareDecimal, formatPercent, formatPesos, isDecimalString, toCentavos } from './format';

describe('toCentavos', () => {
  it.each([
    ['189119.88', 18911988n],
    ['5253.45', 525345n],
    ['20000', 2000000n],
    ['0.5', 50n],
    ['0', 0n],
    ['9007199254740993', 900719925474099300n],
    ['1.005', 101n],
    ['1.004', 100n],
  ])('turns %s into %s centavos, half-up past the second decimal', (value, expected) => {
    expect(toCentavos(value)).toBe(expected);
  });

  it.each(['abc', '', '-1', '1,5', '1e3', '.5', ' 1'])('refuses "%s"', (value) => {
    expect(() => toCentavos(value)).toThrow(new RangeError('Expected a non-negative decimal string'));
  });

  it('refuses a JavaScript number', () => {
    expect(() => toCentavos(1.5 as unknown as string)).toThrow(RangeError);
  });
});

describe('compareDecimal', () => {
  it.each([
    ['1.5', '1.50', 0],
    ['20000.00', '20000', 0],
    ['0.10', '0.1', 0],
    ['19999.99', '20000.00', -1],
    ['500000.01', '500000.00', 1],
    ['9007199254740993', '9007199254740992', 1],
    ['0.001', '0.01', -1],
    ['10000000.00', '9999999.99', 1],
  ])('compares %s with %s as %i', (a, b, expected) => {
    expect(compareDecimal(a, b)).toBe(expected);
  });

  it('refuses something that is not a decimal string on either side', () => {
    expect(() => compareDecimal('abc', '1')).toThrow(RangeError);
    expect(() => compareDecimal('1', '-1')).toThrow(RangeError);
  });
});

describe('isDecimalString', () => {
  it.each(['0', '12', '189119.88', '0.5'])('accepts %s', (value) => {
    expect(isDecimalString(value)).toBe(true);
  });

  it.each(['abc', '', '-1', '1,5', '1e3', '.5', '1.'])('rejects "%s"', (value) => {
    expect(isDecimalString(value)).toBe(false);
  });

  it('rejects a JavaScript number', () => {
    expect(isDecimalString(1 as unknown as string)).toBe(false);
  });
});

describe('formatPesos and formatPercent beside the parser', () => {
  it('keeps the peso outputs the consoles show', () => {
    expect(formatPesos('189119.88')).toBe('₱189,119.88');
    expect(formatPesos('5253.45')).toBe('₱5,253.45');
    expect(formatPesos('20000')).toBe('₱20,000.00');
  });

  it('formats a percentage half-up to one decimal', () => {
    expect(formatPercent('0.141176')).toBe('14.1%');
  });
});
