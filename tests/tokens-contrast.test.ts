import { describe, expect, it } from 'vitest';
import {
  THEME_PALETTES,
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
