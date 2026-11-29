import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';

const OPTIONS: ApplicationFormOptions = {
  applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Joel Reyes', customerReference: 'SYN-0002' }],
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

describe('console-ux: Keyboard focus on a text link', () => {
  it('"Open the existing application" carries the focus-visible ring', () => {
    render(
      <ApplicationForm
        options={OPTIONS}
        idempotencyKey="33333333-3333-4333-8333-333333333333"
        action={vi.fn()}
        initialState={{
          ...INITIAL_APPLICATION_FORM_STATE,
          problem: {
            message: 'Joel Reyes already has an open Personal loan application (APP-1002).',
            openApplicationId: 'case-1002',
          },
        }}
      />,
    );

    const link = screen.getByRole('link', { name: 'Open the existing application' });

    for (const name of ['focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2']) {
      expect(link).toHaveClass(name);
    }
  });
});

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return path.endsWith('.tsx') && !path.endsWith('.test.tsx') ? [path] : [];
  });
}

describe('console-ux: Focus is visible on every link and control', () => {
  it('has no outline-none in packages/ui/src without a focus-visible ring in the same class string', () => {
    const quoted = /(['"`])((?:(?!\1)[^\n])*outline-none(?:(?!\1)[^\n])*)\1/g;
    const offenders = sourceFiles(__dirname).flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(quoted)]
        .filter((match) => !(match[2] ?? '').includes('focus-visible:ring'))
        .map((match) => `${relative(__dirname, file)}: ${match[2]}`),
    );

    expect(offenders).toEqual([]);
  });

  it('does find the outline-none classes it checks, so the check is not empty', () => {
    const withOutlineNone = sourceFiles(__dirname).filter((file) => readFileSync(file, 'utf8').includes('outline-none'));

    expect(withOutlineNone.length).toBeGreaterThan(0);
  });
});
