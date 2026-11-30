/** Request header that identifies one submit, approve, book or disburse call (design D2). */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Response header set to `true` when a repeated request returns the case the first one created. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

/** Response header of the paged case list: `<...>; rel="next"`, sent only when older cases may remain (AIM-34). */
export const LINK_HEADER = 'Link';
