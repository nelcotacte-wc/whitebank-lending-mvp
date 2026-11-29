import { Test } from '@nestjs/testing';
import { SIMULATED_SERVICE_MODE_SWITCH, type SimulatedServiceModeSwitch } from '@whitebank-lending-mvp/contracts';
import { ClockModule } from '@whitebank-lending-mvp/core';
import { FaultModeNotAllowedError, SimulatedServiceFaults } from './simulated-service-faults';
import { SimulatedServicesModule } from './simulated-services.module';

describe('SimulatedServiceFaults as the mode switch (ADR-006)', () => {
  it('currentMode reads the live mode and startUpMode keeps the seed after setMode', () => {
    const faults = new SimulatedServiceFaults({ core_banking: 'timeout', credit_bureau: 'outage' });

    faults.setMode('core_banking', 'normal');
    faults.setMode('credit_bureau', 'timeout');
    faults.setMode('kyc_aml', 'outage');

    expect(faults.currentMode('core_banking')).toBe('normal');
    expect(faults.currentMode('credit_bureau')).toBe('timeout');
    expect(faults.currentMode('kyc_aml')).toBe('outage');
    expect(faults.startUpMode('core_banking')).toBe('timeout');
    expect(faults.startUpMode('credit_bureau')).toBe('outage');
    expect(faults.startUpMode('kyc_aml')).toBe('normal');
  });

  it('a service left out of the seed starts, and restarts, in normal', () => {
    const faults = new SimulatedServiceFaults();

    expect(faults.startUpMode('e_signature')).toBe('normal');
    expect(faults.currentMode('e_signature')).toBe('normal');
  });

  it('setMode still refuses timeout_after_commit outside core banking and leaves both modes unchanged', () => {
    const faults = new SimulatedServiceFaults();

    expect(() => faults.setMode('credit_bureau', 'timeout_after_commit')).toThrow(FaultModeNotAllowedError);

    expect(faults.currentMode('credit_bureau')).toBe('normal');
    expect(faults.startUpMode('credit_bureau')).toBe('normal');
  });

  it('the module exports the switch token and the class as one object', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ClockModule, SimulatedServicesModule.forRoot({ disbursement: 'outage' })],
    }).compile();

    const bySwitchToken = moduleRef.get<SimulatedServiceModeSwitch>(SIMULATED_SERVICE_MODE_SWITCH);
    const byClass = moduleRef.get(SimulatedServiceFaults);

    expect(bySwitchToken).toBe(byClass);
    bySwitchToken.setMode('disbursement', 'normal');
    expect(byClass.getMode('disbursement')).toBe('normal');
    expect(byClass.startUpMode('disbursement')).toBe('outage');
    await moduleRef.close();
  });
});
