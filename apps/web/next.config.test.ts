import { describe, expect, it } from 'vitest';
import nextConfig from './next.config';

describe('Responses do not name the server software (role-access, console part)', () => {
  it('turns the X-Powered-By header off for the customer site placeholder', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });
});
