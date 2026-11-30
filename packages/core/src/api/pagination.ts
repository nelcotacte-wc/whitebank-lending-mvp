import { API_V1_BASE_PATH } from './api-paths';
import type { ApplicationListView } from './booking';

// The case list is read a page at a time with a cursor (AIM-34, design D1, D4 to D6). Framework-free, so the
// API and the staff console share the numbers and the wording.

/** The most cases one page may hold. */
export const MAX_PAGE_LIMIT = 100;

/** The shape of a case id. */
const CURSOR_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Wording for a refused `limit` or `cursor`, defined once. */
export const PAGINATION_MESSAGES = {
  limitInvalid: `The limit must be a whole number from 1 to ${MAX_PAGE_LIMIT}.`,
  cursorInvalid: 'The cursor must be the id of a case.',
  /** Same text for an unknown id and for another tenant's id, so the two look identical (design D6). */
  cursorUnknown: 'The cursor does not match a case you can page from.',
} as const;

export interface NextLinkInput {
  readonly limit: number;
  readonly cursor: string;
  readonly view?: ApplicationListView | undefined;
}

/**
 * The value of the `Link: <...>; rel="next"` header: a relative reference under the versioned base path, never
 * built from the request URL. Only a validated limit, a case id and a known view go into it; anything else throws,
 * so a caller's text can never reach the header.
 */
export function nextLink({ limit, cursor, view }: NextLinkInput): string {
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT) {
    throw new RangeError('nextLink needs a limit from 1 to the maximum');
  }
  if (!CURSOR_PATTERN.test(cursor)) {
    throw new TypeError('nextLink needs a case id as the cursor');
  }
  const viewPart = view === undefined ? '' : `&view=${encodeURIComponent(view)}`;
  return `<${API_V1_BASE_PATH}/applications?limit=${limit}&cursor=${cursor.toLowerCase()}${viewPart}>; rel="next"`;
}
