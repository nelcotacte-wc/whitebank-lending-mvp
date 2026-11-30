import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { joelReferredCase, joelReplayMatches } from '@/test-support/application-fixtures';
import { FocusOnMount } from '../../focus-on-mount';
import { ReplayResult } from './replay-result';

// case-page-layout "The replay result is in view and focused".

afterEach(cleanup);

describe('the replay result focus', () => {
  it('moves focus to the replay result region and scrolls it into view when it renders', () => {
    const scrolled: unknown[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView(arg?: unknown) {
      scrolled.push([this, arg]);
    };
    render(<ReplayResult result={joelReplayMatches()} storedReasons={joelReferredCase().decision.reasons} />);
    const region = screen.getByRole('region', { name: 'Replay result' });
    expect(document.activeElement).toBe(region);
    expect(region.getAttribute('tabindex')).toBe('-1');
    expect(scrolled).toEqual([[region, { block: 'start', behavior: 'auto' }]]);
    expect(screen.getByText('Replay matches the stored decision')).toBeTruthy();
  });

  it('focuses nothing when there is no replay result to find', () => {
    render(<FocusOnMount targetId="replay-result" />);
    expect(document.activeElement).toBe(document.body);
  });
});
