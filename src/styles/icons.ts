import type { ThemeMode } from './tokens';

/**
 * Single source of truth for site-wide shared UI icons (Playroom + all games).
 * Every path is tuned to optical centroid (9, 9) in an 18x18 grid (or (8, 8) in 16x16)
 * with consistent 1.6 / 1.65 stroke weights.
 */
export const SUN_ICON_SPEC = {
  size: 18,
  viewBox: '0 0 18 18',
  strokeWidth: 1.6,
  cx: 9,
  cy: 9,
  r: 3,
  raysPath:
    'M9 2.7V4M9 14V15.3M4.55 4.55L5.45 5.45M12.55 12.55L13.45 13.45M2.7 9H4M14 9H15.3M4.55 13.45L5.45 12.55M12.55 5.45L13.45 4.55',
} as const;

export const MOON_ICON_SPEC = {
  size: 18,
  viewBox: '0 0 18 18',
  strokeWidth: 1.6,
  path: 'M15.34 9.48A4.8 4.8 0 0 1 8.57 2.71A6 6 0 1 0 15.34 9.48Z',
} as const;

export const CHEVRON_RIGHT_ICON_SPEC = {
  size: 14,
  viewBox: '0 0 16 16',
  strokeWidth: 1.65,
  path: 'M6 3.5L10.5 8L6 12.5',
} as const;

export function renderThemeIconSvg(theme: ThemeMode): string {
  if (theme === 'night') {
    return `<svg width="${SUN_ICON_SPEC.size}" height="${SUN_ICON_SPEC.size}" viewBox="${SUN_ICON_SPEC.viewBox}" fill="none" aria-hidden="true"><circle cx="${SUN_ICON_SPEC.cx}" cy="${SUN_ICON_SPEC.cy}" r="${SUN_ICON_SPEC.r}" stroke="currentColor" stroke-width="${SUN_ICON_SPEC.strokeWidth}"/><path d="${SUN_ICON_SPEC.raysPath}" stroke="currentColor" stroke-width="${SUN_ICON_SPEC.strokeWidth}" stroke-linecap="round"/></svg>`;
  }
  return `<svg width="${MOON_ICON_SPEC.size}" height="${MOON_ICON_SPEC.size}" viewBox="${MOON_ICON_SPEC.viewBox}" fill="none" aria-hidden="true"><path d="${MOON_ICON_SPEC.path}" stroke="currentColor" stroke-width="${MOON_ICON_SPEC.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

export function renderChevronRightSvg(): string {
  return `<svg width="${CHEVRON_RIGHT_ICON_SPEC.size}" height="${CHEVRON_RIGHT_ICON_SPEC.size}" viewBox="${CHEVRON_RIGHT_ICON_SPEC.viewBox}" fill="none" aria-hidden="true"><path d="${CHEVRON_RIGHT_ICON_SPEC.path}" stroke="currentColor" stroke-width="${CHEVRON_RIGHT_ICON_SPEC.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
