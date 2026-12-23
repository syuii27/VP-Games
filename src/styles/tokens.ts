export type ThemeMode = 'day' | 'night';

export const TOKEN_NAMES = [
  'env-backdrop',
  'env-sky',
  'env-light-key',
  'env-light-ambient',
  'env-desk',
  'env-desk-border',
  'board-frame',
  'board-surface',
  'slot-recessed',
  'slot-border',
  'border-subtle',
  'placeholder-a',
  'placeholder-b',
  'text-primary',
  'text-muted',
  'disabled-bg',
  'disabled-text',
  'focus-ring',
  'overlay-scrim',
  'piece-red',
  'piece-red-text',
  'piece-red-border',
  'piece-amber',
  'piece-amber-text',
  'piece-amber-border',
  'piece-green',
  'piece-green-text',
  'piece-green-border',
  'piece-blue',
  'piece-blue-text',
  'piece-blue-border',
] as const;

export type TokenName = (typeof TOKEN_NAMES)[number];
export type ThemePalette = Readonly<Record<TokenName, string>>;

export const DAY_TOKENS: ThemePalette = {
  'env-backdrop': '#F3EDE2',
  'env-sky': '#CDE1EB',
  'env-light-key': '#FBF3E4',
  'env-light-ambient': '#B8D0E0',
  'env-desk': '#DFBE91',
  'env-desk-border': '#A27A4C',
  'board-frame': '#567D80',
  'board-surface': '#F8F4EA',
  'slot-recessed': '#E8E0CF',
  'slot-border': '#BFB5A2',
  'border-subtle': '#D4CBB8',
  'placeholder-a': '#DCD4C4',
  'placeholder-b': '#CFD6CF',
  'text-primary': '#2E2A26',
  'text-muted': '#665E54',
  'disabled-bg': '#ECE6DA',
  'disabled-text': '#766E64',
  'focus-ring': '#3D678A',
  'overlay-scrim': 'rgba(46, 42, 38, 0.42)',
  'piece-red': '#D96248',
  'piece-red-text': '#1E1310',
  'piece-red-border': '#9E3F2B',
  'piece-amber': '#E2AE46',
  'piece-amber-text': '#231C12',
  'piece-amber-border': '#A67B22',
  'piece-green': '#5F926E',
  'piece-green-text': '#111E15',
  'piece-green-border': '#3E684B',
  'piece-blue': '#5F8BB0',
  'piece-blue-text': '#101922',
  'piece-blue-border': '#3D6282',
};

export const NIGHT_TOKENS: ThemePalette = {
  'env-backdrop': '#222A38',
  'env-sky': '#17202E',
  'env-light-key': '#FFD08A',
  'env-light-ambient': '#3B4F78',
  'env-desk': '#423736',
  'env-desk-border': '#241D1C',
  'board-frame': '#48666E',
  'board-surface': '#313A47',
  'slot-recessed': '#242C38',
  'slot-border': '#4A5669',
  'border-subtle': '#434E5E',
  'placeholder-a': '#4D464A',
  'placeholder-b': '#434D52',
  'text-primary': '#EFE9DE',
  'text-muted': '#ABA49C',
  'disabled-bg': '#2A323F',
  'disabled-text': '#8F97A3',
  'focus-ring': '#8BB7DC',
  'overlay-scrim': 'rgba(18, 23, 33, 0.62)',
  'piece-red': '#E6785E',
  'piece-red-text': '#1E1310',
  'piece-red-border': '#B3503A',
  'piece-amber': '#EDC061',
  'piece-amber-text': '#231C12',
  'piece-amber-border': '#BA8E30',
  'piece-green': '#72AD84',
  'piece-green-text': '#111E15',
  'piece-green-border': '#4B825C',
  'piece-blue': '#6E9DC5',
  'piece-blue-text': '#101922',
  'piece-blue-border': '#497499',
};

export const THEME_PALETTES: Readonly<Record<ThemeMode, ThemePalette>> = {
  day: DAY_TOKENS,
  night: NIGHT_TOKENS,
};

export const MOTION_TOKENS = {
  pressMs: 90,
  transitionMs: 250,
  invalidMs: 270,
  easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
  dampLambda: 12,
} as const;

export interface LightPreset {
  readonly key: {
    readonly kind: 'directional' | 'point' | 'spot';
    readonly position: readonly [number, number, number];
    readonly target?: readonly [number, number, number];
    readonly color: string;
    readonly intensity: number;
  };
  readonly ambient: {
    readonly skyColor: string;
    readonly groundColor: string;
    readonly intensity: number;
  };
}

export const LIGHT_PRESETS: Readonly<Record<ThemeMode, LightPreset>> = {
  day: {
    key: {
      kind: 'directional',
      position: [-6, 10, 6],
      color: DAY_TOKENS['env-light-key'],
      intensity: 1.8,
    },
    ambient: {
      skyColor: DAY_TOKENS['env-light-ambient'],
      groundColor: DAY_TOKENS['env-desk'],
      intensity: 0.75,
    },
  },
  night: {
    key: {
      kind: 'spot',
      position: [1.18, 1.18, -0.36],
      target: [-0.06, 0.08, 0.58],
      color: NIGHT_TOKENS['env-light-key'],
      intensity: 2.2,
    },
    ambient: {
      skyColor: NIGHT_TOKENS['env-light-ambient'],
      groundColor: NIGHT_TOKENS['env-desk'],
      intensity: 0.45,
    },
  },
};

export const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

export function applyMotionTokens(
  reduced: boolean,
  root: HTMLElement = document.documentElement,
): void {
  root.style.setProperty('--motion-press', reduced ? '0ms' : `${MOTION_TOKENS.pressMs}ms`);
  root.style.setProperty(
    '--motion-transition',
    reduced ? '0ms' : `${MOTION_TOKENS.transitionMs}ms`,
  );
  root.style.setProperty('--motion-invalid', reduced ? '0ms' : `${MOTION_TOKENS.invalidMs}ms`);
  root.style.setProperty('--motion-easing', MOTION_TOKENS.easing);
}

export function applyThemeTokens(
  theme: ThemeMode = 'day',
  root: HTMLElement = document.documentElement,
): void {
  const palette = THEME_PALETTES[theme];
  for (const name of TOKEN_NAMES) {
    root.style.setProperty(`--${name}`, palette[name]);
  }
  const reduced =
    root.dataset.reducedMotion === 'true'
      ? true
      : root.dataset.reducedMotion === 'false'
        ? false
        : typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia(REDUCED_MOTION_MEDIA_QUERY).matches;
  applyMotionTokens(reduced, root);
  const colorScheme = theme === 'night' ? 'dark' : 'only light';
  root.dataset.theme = theme;
  root.style.colorScheme = colorScheme;
  root.style.backgroundColor = palette['env-backdrop'];
  const colorSchemeMeta = root.ownerDocument?.querySelector('meta[name="color-scheme"]');
  if (colorSchemeMeta) {
    colorSchemeMeta.setAttribute('content', colorScheme);
  }
  const themeColorMeta = root.ownerDocument?.querySelector('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', palette['env-backdrop']);
  }
}
