import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select } from './primitives/select';

// Task 4.7 (D16): the closed select shows a chevron. It is drawn by styles.css as a background of the select, so
// the DOM is unchanged: no extra element to hide, and the field class stays the one every text field shares.

describe('select chevron', () => {
  it('adds no element beside the option list, so the select keeps its role, name and siblings', () => {
    const { container } = render(
      <Select aria-label="Applicant">
        <option value="">Choose an applicant</option>
        <option value="a">Maria Santos (SYN-0001)</option>
      </Select>,
    );

    expect(screen.getByRole('combobox', { name: 'Applicant' })).toBe(container.firstElementChild);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.children).toHaveLength(1);
  });

  it('draws the chevron from the stylesheet on every closed select, with room for it and without the native arrow', () => {
    const css = readFileSync(resolve(__dirname, 'styles.css'), 'utf8');
    const rule = /select:not\(\[multiple\]\):not\(\[size\]\)\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

    expect(rule).toContain('appearance: none');
    expect(rule).toContain('padding-right');
    expect(rule).toContain('var(--color-muted-foreground)');
    expect(rule).toContain('no-repeat');
  });

  it('keeps the 44 px height and the focus ring classes on the select', () => {
    render(<Select aria-label="Choice" />);

    expect(screen.getByLabelText('Choice')).toHaveClass('min-h-touch', 'focus-visible:ring-2');
  });
});
