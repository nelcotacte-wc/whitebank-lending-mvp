import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CaseTabs, caseTabFromParam } from './case-tabs';

describe('CaseTabs', () => {
  it('lists Overview, Decision, Decision record and History in a navigation named "Case sections"', () => {
    render(<CaseTabs active="overview" basePath="/cases/abc" />);
    const list = screen.getByRole('navigation', { name: 'Case sections' });
    expect(within(list).getAllByRole('link').map((tab) => tab.textContent)).toEqual([
      'Overview',
      'Decision',
      'Decision record',
      'History',
    ]);
  });

  it('links each tab to its own address', () => {
    render(<CaseTabs active="overview" basePath="/cases/abc" />);
    const hrefs = screen.getAllByRole('link').map((tab) => tab.getAttribute('href'));
    expect(hrefs).toEqual([
      '/cases/abc?tab=overview',
      '/cases/abc?tab=decision',
      '/cases/abc?tab=record',
      '/cases/abc?tab=history',
    ]);
  });

  it.each([
    ['overview', 'Overview'],
    ['decision', 'Decision'],
    ['record', 'Decision record'],
    ['history', 'History'],
  ] as const)('marks only the open tab (%s) as the current page', (key, label) => {
    render(<CaseTabs active={key} basePath="/cases/abc" />);
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.queryByRole('tablist')).toBeNull();
    const current = screen.getAllByRole('link').filter((tab) => tab.getAttribute('aria-current') === 'page');
    expect(current.map((tab) => tab.textContent)).toEqual([label]);
  });

  it('is 44 px tall per tab and wraps instead of scrolling, so the page does not scroll sideways at 360 px', () => {
    render(<CaseTabs active="overview" basePath="/cases/abc" />);
    for (const tab of screen.getAllByRole('link')) {
      expect(tab.className).toContain('min-h-touch');
    }
    const list = within(screen.getByRole('navigation', { name: 'Case sections' })).getByRole('list');
    expect(list.className).toContain('flex-wrap');
    expect(list.className).toContain('min-w-0');
    expect(list.className).not.toMatch(/overflow-x-(auto|scroll)/);
  });
});

describe('caseTabFromParam', () => {
  it.each([
    [undefined, 'overview'],
    ['overview', 'overview'],
    ['decision', 'decision'],
    ['record', 'record'],
    ['history', 'history'],
    ['nonsense', 'overview'],
    ['', 'overview'],
    [['history', 'record'], 'history'],
  ] as const)('reads %j as %s', (value, expected) => {
    expect(caseTabFromParam(value)).toBe(expected);
  });
});
