// Port interfaces for the simulated external services (credit bureau, KYC/AML,
// core banking, e-signature, disbursement) live here, one file per port, with
// their injection tokens. Framework-free: no Nest, no TypeORM, no I/O.
export * from './abort-reason';
export * from './core-banking.port';
export * from './credit-bureau.port';
export * from './disbursement.port';
export * from './e-signature.port';
export * from './kyc-aml.port';
export * from './service-rejected.error';
export * from './service-unavailable.error';
export * from './simulated-result';
export * from './simulated-service-modes';
