// Shipped in the base build on purpose: apps/api's Jest suites import this
// subpath (`@whitebank-lending-mvp/base/testing`) to share one database harness
// with this package's own tests. Nothing in production code imports it.
export * from './test-database';
