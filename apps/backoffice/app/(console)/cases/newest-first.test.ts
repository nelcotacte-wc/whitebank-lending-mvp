import { describe, expect, it } from 'vitest';
import { newestFirst } from './newest-first';

describe('newestFirst', () => {
  it('orders rows by createdAt, newest first, whatever order they arrive in', () => {
    const rows = [
      { id: 'b', createdAt: '2026-11-28T02:00:00+00:00' },
      { id: 'c', createdAt: '2026-11-28T03:00:00+08:00' },
      { id: 'a', createdAt: '2026-11-28T09:00:00+00:00' },
    ];

    expect(newestFirst(rows).map((row) => row.id)).toEqual(['a', 'b', 'c']);
  });

  it('leaves the rows it was given in their order', () => {
    const rows = [
      { id: 'old', createdAt: '2026-11-27T00:00:00+00:00' },
      { id: 'new', createdAt: '2026-11-28T00:00:00+00:00' },
    ];

    newestFirst(rows);

    expect(rows.map((row) => row.id)).toEqual(['old', 'new']);
  });

  it('returns an empty list for no rows', () => {
    expect(newestFirst([])).toEqual([]);
  });
});
