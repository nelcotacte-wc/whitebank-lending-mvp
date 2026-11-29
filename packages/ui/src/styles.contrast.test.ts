import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Reads the --color-* hex tokens from the @theme block of styles.css. */
function readColorTokens(): Record<string, string> {
  const css = readFileSync(resolve(__dirname, 'styles.css'), 'utf8');
  const theme = /@theme\s*\{([\s\S]*?)\n\}/.exec(css);
  if (!theme?.[1]) throw new Error('styles.css has no @theme block');
  const tokens: Record<string, string> = {};
  for (const match of theme[1].matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    const name = match[1];
    const value = match[2];
    if (name && value) tokens[name] = value.toLowerCase();
  }
  return tokens;
}

/** WCAG 2.1 relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const channel = (start: number) => {
    const value = parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** WCAG 2.1 contrast ratio between two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

const tokens = readColorTokens();

function token(name: string): string {
  const value = tokens[name];
  if (!value) throw new Error(`--color-${name} is not defined in the @theme block`);
  return value;
}

function ratio(foreground: string, background: string): number {
  return contrast(token(foreground), token(background));
}

const TEXT_MINIMUM = 4.5;
const NON_TEXT_MINIMUM = 3;

describe('console-ux: Token text pairs pass', () => {
  it('measures the contrast helper against known values', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
  });

  it.each([
    ['foreground', 'card'],
    ['foreground', 'background'],
    ['muted-foreground', 'card'],
    ['muted-foreground', 'background'],
    ['muted-foreground', 'muted'],
    ['card-foreground', 'card'],
    ['secondary-foreground', 'secondary'],
    ['primary-foreground', 'primary'],
    ['primary-foreground', 'primary-hover'],
    ['accent-foreground', 'accent'],
    ['accent-foreground', 'accent-hover'],
    ['destructive-foreground', 'destructive'],
    ['success-foreground', 'success'],
    ['warning-foreground', 'warning'],
    ['info-foreground', 'info'],
  ])('%s text on %s reaches 4.5:1', (foreground, background) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(TEXT_MINIMUM);
  });

  it.each(
    ['accent', 'success', 'warning', 'info', 'destructive'].map((tone) => [
      `${tone}-soft-foreground`,
      `${tone}-soft`,
    ]),
  )('%s on %s reaches 4.5:1', (foreground, background) => {
    expect(ratio(foreground, background)).toBeGreaterThanOrEqual(TEXT_MINIMUM);
  });

  it.each(['card', 'background'])('destructive text on %s reaches 4.5:1', (surface) => {
    expect(ratio('destructive', surface)).toBeGreaterThanOrEqual(TEXT_MINIMUM);
  });
});

describe('console-ux: Gold text uses the darker gold', () => {
  it('sets accent-text to the darker gold text colour, never the accent fill', () => {
    expect(token('accent-text')).toBe('#9d5e17');
    expect(token('accent-text')).not.toBe('#d88728');
  });

  it.each(['card', 'background', 'accent-soft'])('accent-text on %s reaches 4.5:1', (surface) => {
    expect(ratio('accent-text', surface)).toBeGreaterThanOrEqual(TEXT_MINIMUM);
  });

  it('shows why the accent fill cannot be text on white', () => {
    expect(ratio('accent', 'card')).toBeLessThan(TEXT_MINIMUM);
  });
});

describe('console-ux: The main action reads on gold', () => {
  it('uses ink text on the gold fill at 4.5:1 or more', () => {
    expect(token('accent-foreground')).toBe(token('foreground'));
    expect(ratio('accent-foreground', 'accent')).toBeGreaterThanOrEqual(TEXT_MINIMUM);
  });
});

describe('console-ux: Focus on white and on the slate page', () => {
  it('is never the accent gold, which fails on white', () => {
    expect(token('ring')).not.toBe('#d88728');
  });

  it.each(['card', 'background'])('ring on %s reaches 3:1', (surface) => {
    expect(ratio('ring', surface)).toBeGreaterThanOrEqual(NON_TEXT_MINIMUM);
  });

  it('keeps the input border at 3:1 on a white card', () => {
    expect(ratio('input', 'card')).toBeGreaterThanOrEqual(NON_TEXT_MINIMUM);
  });
});
