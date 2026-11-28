import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Input } from './primitives/input';
import { Select } from './primitives/select';
import { Textarea } from './primitives/textarea';

describe('text fields', () => {
  it('give the input, the select and the textarea the same look', () => {
    render(
      <>
        <Input aria-label="Name" />
        <Select aria-label="Choice" />
        <Textarea aria-label="Note" />
      </>,
    );

    const classes = ['Name', 'Choice', 'Note'].map((name) => screen.getByLabelText(name).className);
    expect(classes[1]).toBe(classes[0]);
    expect(classes[2]).toBe(classes[0]);
    expect(classes[0]).toContain('min-h-touch');
  });

  it('lets a caller add classes to a field', () => {
    render(<Textarea aria-label="Note" className="font-mono" />);

    expect(screen.getByLabelText('Note')).toHaveClass('font-mono', 'min-h-touch');
  });
});
