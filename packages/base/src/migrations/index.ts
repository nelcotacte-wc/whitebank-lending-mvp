import { InitialSchema1795737600000 } from './1795737600000-InitialSchema';
import { GrantAppRoleReadAccess1795824000000 } from './1795824000000-GrantAppRoleReadAccess';
import { AddApplicationsAndDecisions1795910400000 } from './1795910400000-AddApplicationsAndDecisions';
import { ApplicationsWriteGuards1795996800000 } from './1795996800000-ApplicationsWriteGuards';

/** Every migration, in order. */
export const MIGRATIONS = [
  InitialSchema1795737600000,
  GrantAppRoleReadAccess1795824000000,
  AddApplicationsAndDecisions1795910400000,
  ApplicationsWriteGuards1795996800000,
];
