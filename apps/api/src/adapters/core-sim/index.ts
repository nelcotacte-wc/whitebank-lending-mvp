import { LoanAccountRecord } from '../core-banking/loan-account.entity';
import { ScheduleLineRecord } from '../core-banking/schedule-line.entity';
import { DisbursementRecord } from '../disbursement/disbursement.entity';
import { ProcessedKey } from './processed-key.entity';

/** Entities of the `core_sim` schema. AppModule adds them to the base entities (design D5). */
export const CORE_SIM_ENTITIES = [LoanAccountRecord, ScheduleLineRecord, DisbursementRecord, ProcessedKey];

export { SimulatedCoreModule, type SimulatedCoreModuleOptions } from './simulated-core.module';
