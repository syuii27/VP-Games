import { describe, expect, it } from 'vitest';
import { resolveInitialTheme } from '../src/styles/theme';
import {
  MOTION_TOKENS,
  THEME_PALETTES,
  applyMotionTokens,
  applyThemeTokens,
  type ThemeMode,
  type TokenName,
} from '../src/styles/tokens';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = Number.parseInt(clean.slice(0, 2), 16) / 255;
  const g = Number.parseInt(clean.slice(2, 4), 16) / 255;
  const b = Number.parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) =>
    c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const THEMES: readonly ThemeMode[] = ['day', 'night'];

const TEXT_SURFACE_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['text-primary', 'board-surface'],
  ['text-primary', 'slot-recessed'],
  ['text-primary', 'env-backdrop'],
  ['text-muted', 'board-surface'],
  ['text-muted', 'slot-recessed'],
  ['text-muted', 'env-backdrop'],
  ['focus-ring', 'board-surface'],
];

const PIECE_TEXT_PAIRS: ReadonlyArray<readonly [TokenName, TokenName]> = [
  ['piece-red-text', 'piece-red'],
  ['piece-amber-text', 'piece-amber'],
  ['piece-green-text', 'piece-green'],
  ['piece-blue-text', 'piece-blue'],
];

const FOCUS_RING_SURFACES: readonly TokenName[] = [
  'env-desk',
  'env-backdrop',
  'board-surface',
  'slot-recessed',
];

describe('semantic token WCAG AA contrast baselines (day and night)', () => {
  for (const theme of THEMES) {
    const palette = THEME_PALETTES[theme];

    it(`meets >= 4.5:1 contrast for primary and muted text on all carrier surfaces (${theme})`, () => {
      for (const [fg, bg] of TEXT_SURFACE_PAIRS) {
        const ratio = contrastRatio(palette[fg], palette[bg]);
        expect(ratio, `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`meets >= 4.5:1 contrast for all 4 functional piece text pairs (${theme})`, () => {
      for (const [fg, bg] of PIECE_TEXT_PAIRS) {
        const ratio = contrastRatio(palette[fg], palette[bg]);
        expect(ratio, `${theme}: ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it(`meets >= 3.0:1 non-text contrast for focus-ring on desk and UI surfaces (${theme})`, () => {
      for (const bg of FOCUS_RING_SURFACES) {
        const ratio = contrastRatio(palette['focus-ring'], palette[bg]);
        expect(ratio, `${theme}: focus-ring on ${bg}`).toBeGreaterThanOrEqual(3.0);
      }
    });
  }
});

describe('motion token synchronization with reduced-motion preference', () => {
  function createMockRoot(initialReducedMotion?: 'true' | 'false'): {
    el: HTMLElement;
    props: Map<string, string>;
  } {
    const props = new Map<string, string>();
    const dataset: Record<string, string | undefined> =
      initialReducedMotion === undefined ? {} : { reducedMotion: initialReducedMotion };
    const el = {
      dataset,
      style: {
        setProperty(name: string, value: string) {
          props.set(name, value);
        },
      },
    } as unknown as HTMLElement;
    return { el, props };
  }

  it('writes 0ms inline motion durations when reduced motion is enabled and preserves them across theme switches', () => {
    const { el, props } = createMockRoot('true');
    applyThemeTokens('night', el);
    expect(props.get('--motion-press')).toBe('0ms');
    expect(props.get('--motion-transition')).toBe('0ms');
    expect(props.get('--motion-invalid')).toBe('0ms');

    applyThemeTokens('day', el);
    expect(props.get('--motion-press')).toBe('0ms');
    expect(props.get('--motion-transition')).toBe('0ms');
    expect(props.get('--motion-invalid')).toBe('0ms');
  });

  it('restores configured durations when reduced motion is disabled', () => {
    const { el, props } = createMockRoot('false');
    applyMotionTokens(true, el);
    expect(props.get('--motion-transition')).toBe('0ms');

    applyMotionTokens(false, el);
    expect(props.get('--motion-press')).toBe(`${MOTION_TOKENS.pressMs}ms`);
    expect(props.get('--motion-transition')).toBe(`${MOTION_TOKENS.transitionMs}ms`);
    expect(props.get('--motion-invalid')).toBe(`${MOTION_TOKENS.invalidMs}ms`);
  });

  it('syncs color-scheme (only light / dark), backdrop color, and meta tags on theme updates', () => {
    const props = new Map<string, string>();
    const metaValues = new Map<string, string>();
    const styleObj = {
      colorScheme: '',
      backgroundColor: '',
      setProperty(name: string, value: string) {
        props.set(name, value);
      },
    };
    const el = {
      dataset: { reducedMotion: 'false' } as Record<string, string | undefined>,
      style: styleObj,
      ownerDocument: {
        querySelector(selector: string) {
          return {
            setAttribute(_attr: string, value: string) {
              metaValues.set(selector, value);
            },
          };
        },
      },
    } as unknown as HTMLElement;

    applyThemeTokens('day', el);
    expect(el.dataset.theme).toBe('day');
    expect(styleObj.colorScheme).toBe('only light');
    expect(styleObj.backgroundColor).toBe(THEME_PALETTES.day['env-backdrop']);
    expect(metaValues.get('meta[name="color-scheme"]')).toBe('only light');
    expect(metaValues.get('meta[name="theme-color"]')).toBe(
      THEME_PALETTES.day['env-backdrop'],
    );

    applyThemeTokens('night', el);
    expect(el.dataset.theme).toBe('night');
    expect(styleObj.colorScheme).toBe('dark');
    expect(styleObj.backgroundColor).toBe(THEME_PALETTES.night['env-backdrop']);
    expect(metaValues.get('meta[name="color-scheme"]')).toBe('dark');
    expect(metaValues.get('meta[name="theme-color"]')).toBe(
      THEME_PALETTES.night['env-backdrop'],
    );
  });

  it('resolves initial theme from explicit stored preference or system prefers-color-scheme', () => {
    expect(resolveInitialTheme(null, false)).toBe('day');
    expect(resolveInitialTheme(null, true)).toBe('night');
    expect(resolveInitialTheme('invalid', true)).toBe('night');
    expect(resolveInitialTheme('day', true)).toBe('day');
    expect(resolveInitialTheme('night', false)).toBe('night');
  });
});
