import { createHash } from 'node:crypto';
import type { CreateLoanAccountRequest, DisburseRequest, LoanQuoteRequest } from '@whitebank-lending-mvp/contracts';
import { formatAmount, toDecimal } from '@whitebank-lending-mvp/core';
import { canonicalTerms } from './canonical-terms';

type CanonicalValue = string | number;

/** JSON with the keys in alphabetical order, so the same fields always give the same text. */
function canonicalJson(fields: Readonly<Record<string, CanonicalValue>>): string {
  // The default sort compares UTF-16 code units, so it does not depend on the host's locale.
  const sortedKeys = Object.keys(fields).sort();
  return JSON.stringify(Object.fromEntries(sortedKeys.map((key) => [key, fields[key]])));
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/**
 * Fingerprint of what a create request asks for, so a retry with the same key can be told from
 * a different request that reuses the key (design D6). The tenant and the key are left out: they
 * identify the request, they are not part of what it asks for. Amounts and rates are compared by
 * value, so "120000" and "120000.00" give the same fingerprint. Call it only on a validated request.
 */
export function fingerprintCreateLoanAccount(request: CreateLoanAccountRequest): string {
  return sha256Hex(
    canonicalJson({
      ...canonicalTerms(request),
      borrowerReference: request.borrowerReference,
      externalReference: request.externalReference,
    }),
  );
}

/**
 * Fingerprint of a quote: the terms, normalised as in the create fingerprint, and the value date.
 * The same terms on the same day give the same fingerprint. Call it only on validated terms.
 */
export function fingerprintQuote(terms: LoanQuoteRequest, valueDate: string): string {
  return sha256Hex(
    canonicalJson({
      ...canonicalTerms(terms),
      valueDate,
    }),
  );
}

const QUOTE_REFERENCE_PREFIX = 'SIM-QT-';
const QUOTE_REFERENCE_HEX_CHARACTERS = 16;

/**
 * The reference a quote carries: "SIM-QT-" and the first 16 hex characters of its fingerprint. It is
 * a label derived from the terms and the day, not a key: nothing looks it up (design D9).
 */
export function quoteReference(terms: LoanQuoteRequest, valueDate: string): string {
  return `${QUOTE_REFERENCE_PREFIX}${fingerprintQuote(terms, valueDate).slice(0, QUOTE_REFERENCE_HEX_CHARACTERS)}`;
}

/**
 * Fingerprint of what a disburse request asks for: the account, the amount and the destination account,
 * the amount compared by value ("117600" and "117600.00" match). The tenant and the key are left out, as for a create.
 * Call it only on a validated request.
 */
export function fingerprintDisburse(request: DisburseRequest): string {
  return sha256Hex(
    canonicalJson({
      accountNumber: request.accountNumber,
      amount: formatAmount(toDecimal(request.amount)),
      destinationAccount: request.destinationAccount,
    }),
  );
}
