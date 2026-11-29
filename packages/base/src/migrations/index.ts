import { InitialSchema1795737600000 } from './1795737600000-InitialSchema';
import { GrantAppRoleReadAccess1795824000000 } from './1795824000000-GrantAppRoleReadAccess';
import { AddApplicationsAndDecisions1795910400000 } from './1795910400000-AddApplicationsAndDecisions';
import { ApplicationsWriteGuards1795996800000 } from './1795996800000-ApplicationsWriteGuards';
import { AddCoreSimSchema1796083200000 } from './1796083200000-AddCoreSimSchema';
import { AddReviewOffersAndAcceptances1796169600000 } from './1796169600000-AddReviewOffersAndAcceptances';
import { AddDisbursementDestination1796256000000 } from './1796256000000-AddDisbursementDestination';
import { AddBookings1796342400000 } from './1796342400000-AddBookings';
import { ScopeBookingRequestKeysByTenant1796428800000 } from './1796428800000-ScopeBookingRequestKeysByTenant';
import { AddSimulatedServiceModeChanges1796515200000 } from './1796515200000-AddSimulatedServiceModeChanges';
import { TieModeChangeActorToTenant1796601600000 } from './1796601600000-TieModeChangeActorToTenant';
import { AddDecisionRechecks1796688000000 } from './1796688000000-AddDecisionRechecks';


/** Every migration, in order. */
export const MIGRATIONS = [
  InitialSchema1795737600000,
  GrantAppRoleReadAccess1795824000000,
  AddApplicationsAndDecisions1795910400000,
  ApplicationsWriteGuards1795996800000,
  AddCoreSimSchema1796083200000,
  AddReviewOffersAndAcceptances1796169600000,
  AddDisbursementDestination1796256000000,
  AddBookings1796342400000,
  ScopeBookingRequestKeysByTenant1796428800000,
  AddSimulatedServiceModeChanges1796515200000,
  TieModeChangeActorToTenant1796601600000,
  AddDecisionRechecks1796688000000,
];
