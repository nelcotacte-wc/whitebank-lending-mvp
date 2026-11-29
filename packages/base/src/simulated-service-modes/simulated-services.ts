import {
  type ServiceName,
  SIMULATED_CREDIT_BUREAU_PROVIDER,
  SIMULATED_E_SIGNATURE_PROVIDER,
  SIMULATED_KYC_AML_PROVIDER,
} from '@whitebank-lending-mvp/contracts';
import { isSimulatedServiceModeServiceName, SIMULATED_SERVICE_MODE_SERVICE_NAMES } from '@whitebank-lending-mvp/core';

/**
 * The provider name each simulated adapter puts on its results. The bureau, KYC/AML and e-signature names are
 * the contracts' constants. The core and the payout adapters keep theirs in apps/api (CORE_BANKING_PROVIDER,
 * DISBURSEMENT_PROVIDER), which this package cannot import, so those two are written here as the same
 * text; the API's e2e test for the response asserts both against the adapters' own results (task 4.3).
 */
export const SIMULATED_PROVIDER_NAMES: Readonly<Record<ServiceName, string>> = {
  credit_bureau: SIMULATED_CREDIT_BUREAU_PROVIDER,
  kyc_aml: SIMULATED_KYC_AML_PROVIDER,
  e_signature: SIMULATED_E_SIGNATURE_PROVIDER,
  core_banking: 'Simulated core banking',
  disbursement: 'Simulated disbursement',
};

/** The five simulated services in the order the admin console lists them (design D4). */
export const SIMULATED_SERVICES: readonly { readonly service: ServiceName; readonly name: string }[] =
  SIMULATED_SERVICE_MODE_SERVICE_NAMES.map((service) => ({ service, name: SIMULATED_PROVIDER_NAMES[service] }));

/** True when the text names one of the five simulated services. */
export function isSimulatedServiceName(value: string): value is ServiceName {
  return isSimulatedServiceModeServiceName(value);
}
