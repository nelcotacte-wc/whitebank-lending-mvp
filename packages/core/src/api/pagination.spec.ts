import { API_V1_BASE_PATH } from './api-paths';
import { ApplicationListView } from './booking';
import { MAX_PAGE_LIMIT, nextLink, PAGINATION_MESSAGES } from './pagination';

const CASE_ID = 'a1000000-0000-4000-8000-000000000999';

describe('nextLink', () => {
  it('builds a relative rel="next" reference under the versioned base path', () => {
    expect(nextLink({ limit: 20, cursor: CASE_ID })).toBe(`<${API_V1_BASE_PATH}/applications?limit=20&cursor=${CASE_ID}>; rel="next"`);
  });

  it('adds the view when one was asked for', () => {
    expect(nextLink({ limit: 20, cursor: CASE_ID, view: ApplicationListView.BookingExceptions })).toBe(
      `<${API_V1_BASE_PATH}/applications?limit=20&cursor=${CASE_ID}&view=booking-exceptions>; rel="next"`,
    );
  });

  it('writes the cursor in lower case', () => {
    expect(nextLink({ limit: 1, cursor: CASE_ID.toUpperCase() })).toContain(`cursor=${CASE_ID}>`);
  });

  it('accepts the largest limit', () => {
    expect(nextLink({ limit: MAX_PAGE_LIMIT, cursor: CASE_ID })).toContain('limit=100&');
  });

  it.each([0, 101, 1.5, Number.NaN, -1])('refuses the limit %s', (limit) => {
    expect(() => nextLink({ limit, cursor: CASE_ID })).toThrow(RangeError);
  });

  it.each(['', 'not-an-id', `${CASE_ID}>; rel="x"`, `${CASE_ID}&view=x`, '../../x'])('refuses the cursor "%s"', (cursor) => {
    expect(() => nextLink({ limit: 20, cursor })).toThrow(TypeError);
  });
});

describe('PAGINATION_MESSAGES', () => {
  it('names the limit range', () => {
    expect(PAGINATION_MESSAGES.limitInvalid).toBe('The limit must be a whole number from 1 to 100.');
  });
});
