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

describe('simulation controls configuration (simulated-service-modes spec)', () => {
  describe('Unset outside production', () => {
    it.each([undefined, '', '  '])('turns the controls on in development when the setting is %p', (value) => {
      expect(loadAppConfig({ ...valid, SIM_CONTROLS_ENABLED: value }).simulationControls).toEqual({ enabled: true });
    });

    it('turns them on in the test environment too', () => {
      expect(loadAppConfig({ ...valid, NODE_ENV: 'test' }).simulationControls).toEqual({ enabled: true });
    });
  });

  describe('Unset in production', () => {
    it.each([undefined, '', '  '])('turns the controls off when the setting is %p', (value) => {
      expect(loadAppConfig({ ...valid, NODE_ENV: 'production', SIM_CONTROLS_ENABLED: value }).simulationControls).toEqual({ enabled: false });
    });
  });

  describe('Turned on in production', () => {
    it('refuses to start and names the setting', () => {
      const error = failureOf({ NODE_ENV: 'production', SIM_CONTROLS_ENABLED: 'true' });

      expect(error.problems).toEqual(['SIM_CONTROLS_ENABLED cannot be true in production']);
    });

    it('still accepts false in production', () => {
      expect(loadAppConfig({ ...valid, NODE_ENV: 'production', SIM_CONTROLS_ENABLED: 'false' }).simulationControls).toEqual({ enabled: false });
    });
  });

  describe('Turned off outside production', () => {
    it('turns the controls off in development', () => {
      expect(loadAppConfig({ ...valid, SIM_CONTROLS_ENABLED: 'false' }).simulationControls).toEqual({ enabled: false });
    });

    it('turns them on when set to true in development', () => {
      expect(loadAppConfig({ ...valid, SIM_CONTROLS_ENABLED: 'true' }).simulationControls).toEqual({ enabled: true });
    });
  });

  describe('Unknown value', () => {
    it('refuses to start, names the setting and does not print the value', () => {
      const error = failureOf({ SIM_CONTROLS_ENABLED: 'yes' });

      expect(error.problems).toEqual(['SIM_CONTROLS_ENABLED must be true or false']);
      expect(error.message).toContain('SIM_CONTROLS_ENABLED');
      expect(error.message).not.toContain('yes');
    });

    it.each(['TRUE', 'False', '1', '0', 'on'])('refuses %p, because only true and false are accepted', (value) => {
      expect(failureOf({ SIM_CONTROLS_ENABLED: value }).problems).toEqual(['SIM_CONTROLS_ENABLED must be true or false']);
    });

    it('refuses an unknown value in production without printing it', () => {
      const error = failureOf({ NODE_ENV: 'production', SIM_CONTROLS_ENABLED: 'yes' });

      expect(error.problems).toEqual(['SIM_CONTROLS_ENABLED must be true or false']);
      expect(error.message).not.toContain('yes');
    });
  });
});
