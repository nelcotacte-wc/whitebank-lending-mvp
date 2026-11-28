import { type ServiceName, ServiceRejectedError } from '@whitebank-lending-mvp/contracts';

/** The service answered no: the request is invalid. Names the fields, never their values. */
export function rejectInvalid(service: ServiceName, fields: readonly string[]): ServiceRejectedError {
  return new ServiceRejectedError(service, 'INVALID_REQUEST', { fields });
}
