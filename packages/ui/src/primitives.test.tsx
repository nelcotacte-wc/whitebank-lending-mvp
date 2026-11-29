import { type ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { Alert } from './primitives/alert';
import { Button } from './primitives/button';
import { Card } from './primitives/card';
import { FIELD_CLASS } from './primitives/field-class';

describe('Button variants', () => {
  it.each([
    ['default', ['border', 'border-border', 'bg-card', 'text-foreground']],
    ['primary', ['bg-primary', 'text-primary-foreground']],
    ['accent', ['bg-accent', 'text-accent-foreground']],
    ['destructive', ['bg-destructive', 'text-destructive-foreground']],
    ['ghost', ['text-foreground']],
  ] as const)('draws the %s variant with its token classes', (variant, classes) => {
    render(<Button variant={variant}>Go</Button>);

    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass(...classes);
  });

  it('is the primary variant at the md size when no variant is given', () => {
    render(<Button>Go</Button>);

    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('bg-primary', 'px-4', 'text-sm');
  });

  it.each(['md', 'sm'] as const)('keeps the touch height and the gold focus ring at size %s', (size) => {
    render(<Button size={size}>Go</Button>);

    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass(
      'min-h-touch',
      'focus-visible:ring-2',
      'focus-visible:ring-ring',
      'focus-visible:ring-offset-2',
    );
  });

  it('makes the sm size smaller than md only through padding and text size', () => {
    render(<Button size="sm">Go</Button>);

    expect(screen.getByRole('button', { name: 'Go' })).toHaveClass('px-3', 'py-1.5', 'text-xs');
  });

  it('has no secondary or outline variant left', () => {
    // @ts-expect-error secondary was removed
    render(<Button variant="secondary">Old</Button>);
    // @ts-expect-error outline was removed
    render(<Button variant="outline">Older</Button>);

    expect(screen.getByRole('button', { name: 'Old' })).not.toHaveClass('bg-secondary');
    expect(screen.getByRole('button', { name: 'Older' })).not.toHaveClass('border-input');
  });
});

describe('Alert tones', () => {
  it.each([
    ['success', 'status', 'bg-success-soft'],
    ['warning', 'status', 'bg-warning-soft'],
    ['info', 'status', 'bg-info-soft'],
    ['danger', 'alert', 'bg-destructive-soft'],
    ['destructive', 'alert', 'bg-destructive-soft'],
  ] as const)('the %s tone has role "%s" and its soft colours', (variant, role, background) => {
    render(<Alert variant={variant}>Message</Alert>);

    const alert = screen.getByRole(role);
    expect(alert).toHaveTextContent('Message');
    expect(alert).toHaveClass(background);
  });

  it('is an information status when no tone is given', () => {
    render(<Alert>Message</Alert>);

    expect(screen.getByRole('status')).toHaveClass('bg-info-soft');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Card and field look', () => {
  it('gives a card the large radius and the card shadow', () => {
    render(<Card data-testid="card">Body</Card>);

    expect(screen.getByTestId('card')).toHaveClass('rounded-lg', 'shadow-card');
  });

  it('gives fields the medium radius, the touch height and the gold focus ring', () => {
    const classes = FIELD_CLASS.split(' ');

    expect(classes).toEqual(
      expect.arrayContaining(['rounded-md', 'min-h-touch', 'focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2']),
    );
  });
});

describe('Main action on gold (console-ux: The main action reads on gold)', () => {
  const OPTIONS: ApplicationFormOptions = {
    applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Maria Santos', customerReference: 'SYN-0001' }],
    product: {
      code: 'personal_loan',
      name: 'Personal loan',
      version: 1,
      label: 'Personal loan v1',
      minAmount: '20000.00',
      maxAmount: '500000.00',
      minTenorMonths: 6,
      maxTenorMonths: 36,
    },
  };

  it('renders Submit application as an ink-on-gold button', () => {
    render(
      <ApplicationForm
        options={OPTIONS}
        idempotencyKey="33333333-3333-4333-8333-333333333333"
        action={vi.fn()}
        initialState={INITIAL_APPLICATION_FORM_STATE}
      />,
    );

    expect(screen.getByRole('button', { name: 'Submit application' })).toHaveClass('bg-accent', 'text-accent-foreground');
  });
});
