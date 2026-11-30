import { APPLICATION_STATUS_LABELS } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusPill } from './components/status-pill';
import { TonePill } from './components/tone-pill';
import { Alert } from './primitives/alert';
import { CardTitle } from './primitives/card';

describe('Alert attention variant', () => {
  it('is announced politely (role "status"), not as an error, and has an icon beside its words', () => {
    render(<Alert variant="attention">A service is not normal</Alert>);

    const notice = screen.getByRole('status');
    expect(notice).toHaveTextContent('A service is not normal');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(notice.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('keeps the destructive variant as an alert, without the attention icon', () => {
    render(<Alert variant="destructive">Failed</Alert>);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Failed');
    expect(alert.querySelector('svg')).toBeNull();
  });

  it('keeps the info variant as a status, without the attention icon', () => {
    render(<Alert>Note</Alert>);

    expect(screen.getByRole('status').querySelector('svg')).toBeNull();
  });
});

describe('CardTitle', () => {
  it('is an h2 by default', () => {
    render(<CardTitle>Title</CardTitle>);

    expect(screen.getByRole('heading', { level: 2, name: 'Title' })).toBeVisible();
  });

  it('is an h3 when asked, with the same classes and passed attributes', () => {
    render(
      <CardTitle as="h3" id="t" tabIndex={-1} className="extra">
        Title
      </CardTitle>,
    );

    const heading = screen.getByRole('heading', { level: 3, name: 'Title' });
    expect(heading).toHaveAttribute('id', 't');
    expect(heading).toHaveClass('text-xl', 'font-semibold', 'extra');
  });
});

describe('TonePill', () => {
  it('gives the positive tone the success-soft tokens', () => {
    render(<TonePill tone="positive">Label</TonePill>);

    expect(screen.getByText('Label')).toHaveClass('bg-success-soft', 'text-success-soft-foreground');
  });

  it.each(['neutral', 'attention', 'positive'] as const)('shows its words with an icon for the %s tone', (tone) => {
    render(<TonePill tone={tone}>Label</TonePill>);

    const pill = screen.getByText('Label');
    expect(pill.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it.each(['neutral', 'attention', 'positive'] as const)('puts the %s tone on the element as data-tone, whatever else is passed', (tone) => {
    render(<TonePill tone={tone}>Label</TonePill>);

    expect(screen.getByText('Label')).toHaveAttribute('data-tone', tone);
  });

  it('uses the same base classes as StatusPill', () => {
    render(
      <>
        <TonePill tone="attention">Tone</TonePill>
        <StatusPill status="REFERRED" />
      </>,
    );

    const tonePill = screen.getByText('Tone');
    const statusPill = screen.getByText(APPLICATION_STATUS_LABELS.REFERRED);
    expect(tonePill.className).toBe(statusPill.className);
  });

  // The console-ux delta (AIM-28) moved StatusPill's attention statuses to the warn tone, so the shared tokens follow.
  it('gives the attention tone the warning-soft tokens StatusPill uses for attention', () => {
    render(<TonePill tone="attention">Label</TonePill>);

    expect(screen.getByText('Label')).toHaveClass('bg-warning-soft', 'text-warning-soft-foreground');
  });
});
