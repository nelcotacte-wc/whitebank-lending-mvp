import { ConfigError, loadAppConfig } from './app-config';

const valid = {
  NODE_ENV: 'development',
  DB_HOST: 'localhost',
  DB_PORT: '5433',
  DB_USER: 'whitebank',
  DB_PASSWORD: 'db-password-value',
  DB_APP_USER: 'whitebank_app',
  DB_APP_PASSWORD: 'app-password-value',
  DB_NAME: 'whitebank',
  JWT_SECRET: 'a-real-looking-secret-of-at-least-32-chars',
  SESSION_TTL_MINUTES: '30',
  BACKOFFICE_PUBLIC_URL: 'http://localhost:3001',
  ADMIN_PUBLIC_URL: 'http://localhost:3002',
};

function failureOf(overrides: Record<string, string | undefined>): ConfigError {
  try {
    loadAppConfig({ ...valid, ...overrides });
  } catch (error) {
    if (error instanceof ConfigError) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected the configuration to be refused');
}

describe('simulated services configuration (simulated-services spec)', () => {
  describe('Default mode', () => {
    it('gives normal, normal and 3000 when nothing is set', () => {
      const { simulatedServices } = loadAppConfig(valid);

      expect(simulatedServices).toEqual({ creditBureauMode: 'normal', kycAmlMode: 'normal', timeoutMs: 3000 });
    });

    it('treats blank values as unset', () => {
      const { simulatedServices } = loadAppConfig({
        ...valid,
        SIM_CREDIT_BUREAU_MODE: '  ',
        SIM_KYC_AML_MODE: '',
        SIM_SERVICE_TIMEOUT_MS: undefined,
      });

      expect(simulatedServices).toEqual({ creditBureauMode: 'normal', kycAmlMode: 'normal', timeoutMs: 3000 });
    });
  });

  describe('fault modes', () => {
    it.each(['normal', 'outage', 'timeout'] as const)('accepts %s for the credit bureau', (mode) => {
      expect(loadAppConfig({ ...valid, SIM_CREDIT_BUREAU_MODE: mode }).simulatedServices.creditBureauMode).toBe(mode);
    });

    it.each(['normal', 'outage', 'timeout'] as const)('accepts %s for KYC/AML', (mode) => {
      expect(loadAppConfig({ ...valid, SIM_KYC_AML_MODE: mode }).simulatedServices.kycAmlMode).toBe(mode);
    });

    it('sets each service mode independently', () => {
      const { simulatedServices } = loadAppConfig({
        ...valid,
        SIM_CREDIT_BUREAU_MODE: 'outage',
        SIM_KYC_AML_MODE: 'timeout',
      });

      expect(simulatedServices).toMatchObject({ creditBureauMode: 'outage', kycAmlMode: 'timeout' });
    });
  });

  describe('Unknown fault mode', () => {
    it('refuses to start and names the credit bureau fault mode variable', () => {
      const error = failureOf({ SIM_CREDIT_BUREAU_MODE: 'broken' });

      expect(error.problems.some((problem) => problem.includes('SIM_CREDIT_BUREAU_MODE'))).toBe(true);
    });

    it('does not print the rejected mode value', () => {
      const error = failureOf({ SIM_CREDIT_BUREAU_MODE: 'broken-sentinel-value' });

      expect(error.message).not.toContain('broken-sentinel-value');
      expect(error.problems.join('\n')).not.toContain('broken-sentinel-value');
    });

    it('refuses an unknown KYC/AML mode and names its variable', () => {
      const error = failureOf({ SIM_KYC_AML_MODE: 'broken' });

      expect(error.problems.some((problem) => problem.includes('SIM_KYC_AML_MODE'))).toBe(true);
      expect(error.message).not.toContain('broken');
    });

    it('does not blame the credit bureau variable for a bad KYC/AML mode', () => {
      const error = failureOf({ SIM_KYC_AML_MODE: 'broken' });

      expect(error.message).not.toContain('SIM_CREDIT_BUREAU_MODE');
    });

    it('names both variables when both modes are unknown', () => {
      const error = failureOf({ SIM_CREDIT_BUREAU_MODE: 'broken', SIM_KYC_AML_MODE: 'broken' });

      expect(error.message).toContain('SIM_CREDIT_BUREAU_MODE');
      expect(error.message).toContain('SIM_KYC_AML_MODE');
    });

    it.each(['outage,timeout', 'normal outage', 'null', '0'])('refuses the mode %j', (mode) => {
      const error = failureOf({ SIM_CREDIT_BUREAU_MODE: mode });

      expect(error.message).toContain('SIM_CREDIT_BUREAU_MODE');
    });
  });

  describe('Timeout out of range', () => {
    it('refuses 50 milliseconds and names the service timeout variable', () => {
      const error = failureOf({ SIM_SERVICE_TIMEOUT_MS: '50' });

      expect(error.problems.some((problem) => problem.includes('SIM_SERVICE_TIMEOUT_MS'))).toBe(true);
    });

    it('does not print the rejected timeout value', () => {
      const error = failureOf({ SIM_SERVICE_TIMEOUT_MS: '73' });

      expect(error.message).not.toContain('73');
    });

    it.each(['99', '10001', '0', '-1', '1500.5', 'abc', '1e3x', '3 000'])('refuses the timeout %j', (value) => {
      const error = failureOf({ SIM_SERVICE_TIMEOUT_MS: value });

      expect(error.message).toContain('SIM_SERVICE_TIMEOUT_MS');
      expect(error.message).not.toContain(`: ${value}`);
    });

    it.each([
      ['100', 100],
      ['10000', 10_000],
      ['2000', 2000],
    ])('accepts %s milliseconds', (value, expected) => {
      expect(loadAppConfig({ ...valid, SIM_SERVICE_TIMEOUT_MS: value }).simulatedServices.timeoutMs).toBe(expected);
    });
  });

  describe('together with the existing checks', () => {
    it('reports a bad fault mode alongside another invalid variable', () => {
      const error = failureOf({ SIM_CREDIT_BUREAU_MODE: 'broken', DB_HOST: undefined });

      expect(error.message).toContain('SIM_CREDIT_BUREAU_MODE');
      expect(error.message).toContain('DB_HOST');
    });
  });
});
