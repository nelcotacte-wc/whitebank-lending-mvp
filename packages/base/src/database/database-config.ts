import type { DataSourceOptions } from 'typeorm';
import { Applicant } from '../applicants/applicant.entity';
import { CaseEvent } from '../application-lifecycle/case-event.entity';
import { ApplicationConsent } from '../applications/application-consent.entity';
import { Application } from '../applications/application.entity';
import { BookingAttempt } from '../booking/booking-attempt.entity';
import { BookingCheck } from '../booking/booking-check.entity';
import { BookingRequestOutcome } from '../booking/booking-request-outcome.entity';
import { Booking } from '../booking/booking.entity';
import { DecisionRecord } from '../decisioning/decision-record.entity';
import { MIGRATIONS } from '../migrations';
import { OfferAcceptance } from '../offers/offer-acceptance.entity';
import { Offer } from '../offers/offer.entity';
import { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import { LoanProduct } from '../products/loan-product.entity';
import { ApprovalDecision } from '../referral-review/approval-decision.entity';
import { Recommendation } from '../referral-review/recommendation.entity';
import { RuleSet } from '../rule-sets/rule-set.entity';
import { Scorecard } from '../scorecards/scorecard.entity';
import { SimulatedServiceModeChange } from '../simulated-service-modes/simulated-service-mode-change.entity';
import { ApprovalAuthority } from '../staff/approval-authority.entity';
import { StaffUser } from '../staff/staff-user.entity';
import { Tenant } from '../tenancy/tenant.entity';

export interface DatabaseConfig {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly password: string;
  readonly database: string;
}

export const ENTITIES = [
  Tenant,
  StaffUser,
  ApprovalAuthority,
  Applicant,
  LoanProduct,
  LoanProductGradeRate,
  RuleSet,
  Scorecard,
  Application,
  ApplicationConsent,
  CaseEvent,
  DecisionRecord,
  Recommendation,
  ApprovalDecision,
  Offer,
  OfferAcceptance,
  Booking,
  BookingCheck,
  BookingRequestOutcome,
  BookingAttempt,
  SimulatedServiceModeChange,
];

/** TypeORM options shared by the API and the prepare-database command. */
export function buildDataSourceOptions(config: DatabaseConfig): DataSourceOptions {
  return {
    type: 'postgres',
    host: config.host,
    port: config.port,
    username: config.username,
    password: config.password,
    database: config.database,
    entities: ENTITIES,
    migrations: MIGRATIONS,
    migrationsTransactionMode: 'each',
    synchronize: false,
    migrationsRun: false,
    logging: false,
    // Fail fast instead of waiting forever when the database is unreachable.
    extra: { connectionTimeoutMillis: 5000 },
  };
}
