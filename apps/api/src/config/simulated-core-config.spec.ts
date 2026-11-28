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

function problemsFor(env: Record<string, string | undefined>): readonly string[] {
  try {
    loadAppConfig(env);
    return [];
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.problems;
    }
    throw error;
  }
}

describe('simulated core configuration (simulated-core-banking and simulated-disbursement specs)', () => {
  it('defaults both modes to normal when the variables are unset', () => {
    const config = loadAppConfig(valid);

    expect(config.simulatedCore).toEqual({ coreBankingMode: 'normal', disbursementMode: 'normal' });
  });

  it('defaults both modes to normal when the variables are blank', () => {
    const config = loadAppConfig({ ...valid, SIM_CORE_BANKING_MODE: '', SIM_DISBURSEMENT_MODE: '  ' });

    expect(config.simulatedCore).toEqual({ coreBankingMode: 'normal', disbursementMode: 'normal' });
  });

  it.each(['normal', 'outage', 'timeout', 'timeout_after_commit'])('accepts SIM_CORE_BANKING_MODE=%s', (mode) => {
    const config = loadAppConfig({ ...valid, SIM_CORE_BANKING_MODE: mode });

    expect(config.simulatedCore.coreBankingMode).toBe(mode);
    expect(config.simulatedCore.disbursementMode).toBe('normal');
  });

  it.each(['normal', 'outage', 'timeout'])('accepts SIM_DISBURSEMENT_MODE=%s', (mode) => {
    const config = loadAppConfig({ ...valid, SIM_DISBURSEMENT_MODE: mode });

    expect(config.simulatedCore.disbursementMode).toBe(mode);
    expect(config.simulatedCore.coreBankingMode).toBe('normal');
  });

  it('refuses an unknown core banking mode and names the variable, not the value', () => {
    const problems = problemsFor({ ...valid, SIM_CORE_BANKING_MODE: 'broken' });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_CORE_BANKING_MODE');
    expect(problems[0]).not.toContain('broken');
  });

  it('refuses an unknown disbursement mode and names the variable, not the value', () => {
    const problems = problemsFor({ ...valid, SIM_DISBURSEMENT_MODE: 'broken' });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_DISBURSEMENT_MODE');
    expect(problems[0]).not.toContain('broken');
  });

  it('refuses timeout_after_commit for disbursement: it names the variable and does not echo the value', () => {
    const problems = problemsFor({ ...valid, SIM_DISBURSEMENT_MODE: 'timeout_after_commit' });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_DISBURSEMENT_MODE');
    expect(problems[0]).not.toContain('timeout_after_commit');
  });
});

describe('simulated services configuration (simulated-services spec: core banking\'s extra mode is not a bureau mode)', () => {
  it("Core banking's extra mode is allowed: the configuration loads without a problem and the simulated core is in timeout_after_commit", () => {
    const env = { ...valid, SIM_CORE_BANKING_MODE: 'timeout_after_commit' };

    expect(problemsFor(env)).toEqual([]);
    expect(loadAppConfig(env).simulatedCore.coreBankingMode).toBe('timeout_after_commit');
  });

  it("Core banking's extra mode is allowed without changing the other services' modes", () => {
    const config = loadAppConfig({ ...valid, SIM_CORE_BANKING_MODE: 'timeout_after_commit' });

    expect(config.simulatedServices.creditBureauMode).toBe('normal');
    expect(config.simulatedServices.kycAmlMode).toBe('normal');
    expect(config.simulatedCore.disbursementMode).toBe('normal');
  });

  it("Core banking's extra mode is allowed beside valid bureau and KYC/AML modes", () => {
    const env = { ...valid, SIM_CORE_BANKING_MODE: 'timeout_after_commit', SIM_CREDIT_BUREAU_MODE: 'outage', SIM_KYC_AML_MODE: 'timeout' };

    expect(problemsFor(env)).toEqual([]);
    const config = loadAppConfig(env);
    expect(config.simulatedCore.coreBankingMode).toBe('timeout_after_commit');
    expect(config.simulatedServices.creditBureauMode).toBe('outage');
    expect(config.simulatedServices.kycAmlMode).toBe('timeout');
  });

  it("Core banking's extra mode is not a bureau mode: refuses timeout_after_commit for the credit bureau and names the variable, not the value", () => {
    const problems = problemsFor({ ...valid, SIM_CREDIT_BUREAU_MODE: 'timeout_after_commit' });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_CREDIT_BUREAU_MODE');
    expect(problems[0]).not.toContain('timeout_after_commit');
  });

  it('refuses timeout_after_commit for KYC/AML and names the variable, not the value', () => {
    const problems = problemsFor({ ...valid, SIM_KYC_AML_MODE: 'timeout_after_commit' });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_KYC_AML_MODE');
    expect(problems[0]).not.toContain('timeout_after_commit');
  });

  it('does not blame the core banking variable when only the credit bureau mode is timeout_after_commit', () => {
    const problems = problemsFor({ ...valid, SIM_CREDIT_BUREAU_MODE: 'timeout_after_commit' });

    expect(problems.join('\n')).not.toContain('SIM_CORE_BANKING_MODE');
  });

  it('still accepts timeout_after_commit for core banking while refusing it for the credit bureau', () => {
    const problems = problemsFor({
      ...valid,
      SIM_CORE_BANKING_MODE: 'timeout_after_commit',
      SIM_CREDIT_BUREAU_MODE: 'timeout_after_commit',
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('SIM_CREDIT_BUREAU_MODE');
  });

  it('reports both the credit bureau and KYC/AML variables when both are set to timeout_after_commit', () => {
    const problems = problemsFor({
      ...valid,
      SIM_CREDIT_BUREAU_MODE: 'timeout_after_commit',
      SIM_KYC_AML_MODE: 'timeout_after_commit',
    });

    expect(problems).toHaveLength(2);
    expect(problems.join('\n')).toContain('SIM_CREDIT_BUREAU_MODE');
    expect(problems.join('\n')).toContain('SIM_KYC_AML_MODE');
    expect(problems.join('\n')).not.toContain('timeout_after_commit');
  });
});
