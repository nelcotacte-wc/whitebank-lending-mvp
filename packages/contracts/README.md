# @whitebank-lending-mvp/contracts

Port interfaces and injection tokens for every simulated external service. Adapters that implement them live in `apps/api/src/adapters/<service>/`. This package is framework-free: it imports no Nest, no TypeORM and no HTTP client, so a real provider cannot be reached from here.

## Ports

| Port | Token | Method | Result |
|---|---|---|---|
| `CreditBureauPort` (`credit-bureau.port.ts`) | `CREDIT_BUREAU_PORT` | `getReport(request, { signal })` | `CreditBureauReport` |
| `KycAmlPort` (`kyc-aml.port.ts`) | `KYC_AML_PORT` | `screen(request, { signal })` | `KycAmlResult` |

Rules every port follows:
- Every result type carries `simulated: true`, `provider` and `reference`. A result without `simulated: true` does not compile, so a simulated result cannot lose its label.
- Amounts are decimal strings (ADR-001 R3), for example `monthlyObligations: "12000.00"`.
- An unavailable service rejects with `ServiceUnavailableError { service, cause }`, where `cause` is `'outage'` (fails at once) or `'timeout'` (no answer before the caller's deadline). The caller owns the deadline and aborts through `signal`; an adapter in timeout mode waits on that signal and never answers on its own.
- Ports are injected by their token (a `Symbol`), never by class.

Ports for core banking, e-signature and disbursement arrive with the slices that need them (AIM-6 to AIM-9).
