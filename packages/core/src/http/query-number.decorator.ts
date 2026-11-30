import { Transform } from 'class-transformer';

const DIGITS_ONLY = /^\d+$/;

/**
 * Turns a query-string value into a number before the validators run, so a DTO in a package that does not
 * depend on class-transformer can still take a numeric query parameter. Only a plain run of digits is converted;
 * anything else (hex such as "0x14", exponents such as "1e1", padded values, empty strings, repeated parameters)
 * becomes NaN, which `@IsInt` refuses. An absent value stays absent.
 */
export function QueryNumber(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) => {
    if (value === undefined) {
      return undefined;
    }
    return typeof value === 'string' && DIGITS_ONLY.test(value) ? Number(value) : Number.NaN;
  });
}
