import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// console-ux "Text meets AA contrast and colour never carries meaning alone" and "Focus is visible on every link
// and control", checked against the classes the source actually uses, not only against the tokens: a token pair
// can pass while a component pairs the wrong two. styles.contrast.test.ts measures the tokens.

const ROOT = resolve(__dirname, '../../..');
const SOURCE_DIRECTORIES = ['packages/ui/src', 'apps/backoffice/app', 'apps/admin/app', 'apps/web/app'].map((path) => join(ROOT, path));

function readTokens(): Record<string, string> {
  const css = readFileSync(join(__dirname, 'styles.css'), 'utf8');
  const tokens: Record<string, string> = {};
  for (const match of css.matchAll(/--color-([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    if (match[1] && match[2]) tokens[match[1]] = match[2].toLowerCase();
  }
  return tokens;
}

const TOKENS = readTokens();

function channel(hex: string, start: number): number {
  const value = parseInt(hex.slice(start, start + 2), 16) / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  return 0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

/** `fraction` of `foreground` laid over `background`, as a #rrggbb colour. */
function blend(foreground: string, background: string, fraction: number): string {
  const part = (start: number) => {
    const value = Math.round(parseInt(foreground.slice(start, start + 2), 16) * fraction + parseInt(background.slice(start, start + 2), 16) * (1 - fraction));
    return value.toString(16).padStart(2, '0');
  };
  return `#${part(1)}${part(3)}${part(5)}`;
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (entry === 'node_modules' || entry === '.next') return [];
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(tsx?|css)$/.test(path) && !/\.test\.tsx?$/.test(path) && !path.endsWith('.d.ts') ? [path] : [];
  });
}

const FILES = SOURCE_DIRECTORIES.flatMap((directory) => sourceFiles(directory));

/** Every quoted string in the sources that could be a class list (it holds a Tailwind colour utility). */
function classStrings(): { readonly file: string; readonly value: string }[] {
  const quoted = /(['"`])((?:(?!\1)[^\n])*?(?:text|bg|ring|outline)-[a-z-]+(?:(?!\1)[^\n])*)\1/g;
  return FILES.filter((file) => file.endsWith('.tsx') || file.endsWith('.ts')).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(quoted)].map((match) => ({ file: relative(ROOT, file), value: match[2] ?? '' })),
  );
}

const STRINGS = classStrings();

function utilities(value: string): string[] {
  return value.split(/\s+/).filter(Boolean);
}

describe('console-ux: the sources are scanned', () => {
  it('finds the sources and class strings it checks, so none of the checks below is empty', () => {
    expect(FILES.length).toBeGreaterThan(40);
    expect(STRINGS.length).toBeGreaterThan(100);
    expect(Object.keys(TOKENS)).toContain('accent-text');
  });
});

describe('console-ux: Gold text uses the darker gold (as the sources use it)', () => {
  it('never uses the accent fill as a text, focus ring, outline or decoration colour', () => {
    const offenders = STRINGS.flatMap(({ file, value }) =>
      utilities(value)
        .filter((utility) => /(^|:)(text|ring|outline|decoration|caret|accent)-accent(\/\d+)?$/.test(utility))
        .map((utility) => `${file}: ${utility}`),
    );

    expect(offenders).toEqual([]);
  });

  it('never writes the accent gold #D88728 outside the token definition', () => {
    const offenders = FILES.filter((file) => !file.endsWith('styles.css')).filter((file) => /#d88728/i.test(readFileSync(file, 'utf8')));

    expect(offenders.map((file) => relative(ROOT, file))).toEqual([]);
  });

  it('uses the darker gold text colour only through the accent-text token', () => {
    const offenders = FILES.filter((file) => !file.endsWith('styles.css')).filter((file) => /#9d5e17/i.test(readFileSync(file, 'utf8')));

    expect(offenders.map((file) => relative(ROOT, file))).toEqual([]);
  });
});

describe('console-ux: The main action reads on gold (as the sources use it)', () => {
  it('pairs every gold fill with ink text in the same class list', () => {
    const offenders = STRINGS.filter(({ value }) => utilities(value).includes('bg-accent') && !/\btext-accent-foreground\b/.test(value)).map(
      ({ file, value }) => `${file}: ${value.slice(0, 60)}`,
    );

    expect(offenders).toEqual([]);
  });

  it('uses no text colour other than ink on a gold fill', () => {
    const offenders = STRINGS.filter(({ value }) => utilities(value).includes('bg-accent'))
      .flatMap(({ file, value }) => utilities(value).filter((utility) => /^text-(?!accent-foreground$|xs$|sm$|base$|lg$|xl$|2xl$)/.test(utility)).map((utility) => `${file}: ${utility}`));

    expect(offenders).toEqual([]);
  });
});

describe('console-ux: Token text pairs pass (as the sources pair them)', () => {
  const TEXT_UTILITY = /^text-([a-z-]+)$/;
  const BG_UTILITY = /^bg-([a-z-]+)$/;

  function pairs(): { readonly where: string; readonly text: string; readonly background: readonly string[] }[] {
    return STRINGS.flatMap(({ file, value }) => {
      const list = utilities(value);
      const texts = list.map((utility) => TEXT_UTILITY.exec(utility)?.[1]).filter((name): name is string => name !== undefined && name in TOKENS);
      const backgrounds = list.map((utility) => BG_UTILITY.exec(utility)?.[1]).filter((name): name is string => name !== undefined && name in TOKENS);
      // With no background of its own, the text sits on a white card or on the slate page.
      return texts.map((text) => ({ where: `${file}: ${value.slice(0, 70)}`, text, background: backgrounds.length > 0 ? backgrounds : ['card', 'background'] }));
    });
  }

  it('finds colour pairs to check', () => {
    expect(pairs().length).toBeGreaterThan(80);
  });

  it('reaches 4.5:1 for every text colour on the background its class list gives it, or on white and the slate page', () => {
    const failures = pairs().flatMap(({ where, text, background }) =>
      background
        .map((name) => ({ where, text, name, ratio: contrast(TOKENS[text] as string, TOKENS[name] as string) }))
        .filter(({ ratio }) => ratio < 4.5)
        .map(({ where: at, text: t, name, ratio }) => `${at} -> text-${t} on bg-${name} is ${ratio.toFixed(2)}:1`),
    );

    expect(failures).toEqual([]);
  });

  it('keeps white text readable on the destructive button in its hover state, bg-destructive/90, over white and over the slate page', () => {
    for (const surface of ['card', 'background']) {
      const hover = blend(TOKENS.destructive as string, TOKENS[surface] as string, 0.9);

      expect(contrast(TOKENS['destructive-foreground'] as string, hover)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps ink text readable on the accent button in its hover state, the accent mixed 10% toward ink', () => {
    const hover = blend(TOKENS.foreground as string, TOKENS.accent as string, 0.1);

    expect(contrast(TOKENS['accent-foreground'] as string, hover)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps ink text readable on every soft tone, and the muted text on the card and the muted surface', () => {
    for (const tone of ['accent', 'success', 'warning', 'info', 'destructive']) {
      expect(contrast(TOKENS.foreground as string, TOKENS[`${tone}-soft`] as string)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(TOKENS['muted-foreground'] as string, TOKENS.muted as string)).toBeGreaterThanOrEqual(4.5);
  });

  it('keeps white text readable on every solid tone fill', () => {
    for (const tone of ['success', 'warning', 'info', 'destructive', 'primary']) {
      expect(contrast(TOKENS[`${tone}-foreground`] as string, TOKENS[tone] as string)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe('console-ux: Focus on white and on the slate page (as the sources draw it)', () => {
  it('draws every focus ring 2 px thick, offset 2 px and in the ring colour', () => {
    const offenders = STRINGS.filter(({ value }) => value.includes('focus-visible:ring-'))
      .filter(({ value }) => !(value.includes('focus-visible:ring-2') && value.includes('focus-visible:ring-ring') && value.includes('focus-visible:ring-offset-2')))
      .map(({ file, value }) => `${file}: ${value.slice(0, 80)}`);

    expect(offenders).toEqual([]);
  });

  it('uses no focus ring colour other than the ring token', () => {
    const offenders = STRINGS.flatMap(({ file, value }) =>
      utilities(value)
        .filter((utility) => /^(?:[a-z-]+:)*focus(?:-visible)?:ring-(?!2$|ring$|offset-2$|offset-0$|0$|1$)/.test(utility))
        .map((utility) => `${file}: ${utility}`),
    );

    expect(offenders).toEqual([]);
  });

  it('removes no focus outline (outline-none) from a control that does not draw the ring', () => {
    const offenders = STRINGS.filter(({ value }) => /(^|\s)(?:[a-z-]+:)*outline-none(\s|$)/.test(value) && !value.includes('focus-visible:ring-2'))
      .map(({ file, value }) => `${file}: ${value.slice(0, 80)}`);

    expect(offenders).toEqual([]);
  });

  it('keeps the ring token at 3:1 against the slate page, the white card, and the white ring offset', () => {
    for (const against of ['#ffffff', TOKENS.card as string, TOKENS.background as string]) {
      expect(contrast(TOKENS.ring as string, against)).toBeGreaterThanOrEqual(3);
    }
  });
});
