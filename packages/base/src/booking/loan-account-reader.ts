import { Inject, Injectable } from '@nestjs/common';
import { CORE_BANKING_PORT, type CoreBankingPort } from '@whitebank-lending-mvp/contracts';
import type { LoanAccountView } from '@whitebank-lending-mvp/core';
import { callWithDeadline } from '../decisioning/port-deadline';
import { SERVICE_TIMEOUT_MS } from '../decisioning/service-caller';
import { toAvailableLoanAccount, toUnavailableLoanAccount } from './booking-view';

/**
 * Reads a booked loan account from the simulated core for the case page (design D9). Lending stores no
 * schedule (P2), so every read of the page asks the core. The call goes through `callWithDeadline` with
 * the service timeout, so it carries an AbortSignal (G-14) and an outage or a timeout is an answer, not a
 * failure: the case page still loads.
 */
@Injectable()
export class LoanAccountReader {
  constructor(
    @Inject(CORE_BANKING_PORT) private readonly core: CoreBankingPort,
    @Inject(SERVICE_TIMEOUT_MS) private readonly timeoutMs: number,
  ) {}

  /**
   * @returns the account, or `unavailable` with the cause and the booked account number: `outage`, `timeout`, or
   *   `not_found` when the core answers that it holds no account of that number. A stored number is one the core
   *   issued, so `not_found` is a data problem, but it must not turn the whole case read into a 500: the page says so.
   * @throws Error for anything the core does that is neither an answer nor an outage.
   */
  async read(tenantId: string, accountNumber: string): Promise<LoanAccountView> {
    const outcome = await callWithDeadline(this.timeoutMs, (options) => this.core.findLoanAccount({ tenantId, accountNumber }, options));
    if (outcome.status === 'unavailable') {
      return toUnavailableLoanAccount(outcome.cause, accountNumber);
    }
    if (outcome.result === null) {
      return toUnavailableLoanAccount('not_found', accountNumber);
    }
    return toAvailableLoanAccount(outcome.result);
  }
}
