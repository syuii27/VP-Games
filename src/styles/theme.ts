import { applyThemeTokens, type ThemeMode } from './tokens';

export const THEME_STORAGE_KEY = 'vp:theme:v1';
export const SYSTEM_DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

type ThemeListener = (theme: ThemeMode) => void;

const listeners = new Set<ThemeListener>();
let currentTheme: ThemeMode = 'day';
let hasManualOverride = false;
let systemMediaQuery: MediaQueryList | null = null;

export function resolveInitialTheme(
  stored: string | null,
  prefersDark: boolean,
): ThemeMode {
  if (stored === 'day' || stored === 'night') {
    return stored;
  }
  return prefersDark ? 'night' : 'day';
}

function readStoredTheme(): ThemeMode | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'day' || raw === 'night' ? raw : null;
  } catch {
    return null;
  }
}

function writeStoredTheme(theme: ThemeMode): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures (private mode / quota); keep in-memory state.
  }
}

function readSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(SYSTEM_DARK_MEDIA_QUERY).matches;
}

function notifyThemeListeners(next: ThemeMode): void {
  for (const listener of listeners) {
    listener(next);
  }
}

function handleSystemColorSchemeChange(event: MediaQueryListEvent): void {
  if (hasManualOverride || readStoredTheme() !== null) {
    return;
  }
  const next: ThemeMode = event.matches ? 'night' : 'day';
  if (next === currentTheme) {
    return;
  }
  currentTheme = next;
  if (typeof document !== 'undefined') {
    applyThemeTokens(next);
  }
  notifyThemeListeners(next);
}

function ensureSystemThemeListener(): void {
  if (
    systemMediaQuery !== null ||
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return;
  }
  systemMediaQuery = window.matchMedia(SYSTEM_DARK_MEDIA_QUERY);
  systemMediaQuery.addEventListener('change', handleSystemColorSchemeChange);
}

export function initTheme(): ThemeMode {
  const stored = readStoredTheme();
  hasManualOverride = stored !== null;
  currentTheme = resolveInitialTheme(stored, readSystemPrefersDark());
  if (typeof document !== 'undefined') {
    applyThemeTokens(currentTheme);
  }
  ensureSystemThemeListener();
  return currentTheme;
}

export function getTheme(): ThemeMode {
  return currentTheme;
}

export function setTheme(next: ThemeMode): void {
  hasManualOverride = true;
  writeStoredTheme(next);
  if (
    currentTheme === next &&
    typeof document !== 'undefined' &&
    document.documentElement.dataset.theme === next
  ) {
    return;
  }
  currentTheme = next;
  if (typeof document !== 'undefined') {
    applyThemeTokens(next);
  }
  notifyThemeListeners(next);
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = currentTheme === 'day' ? 'night' : 'day';
  setTheme(next);
  return next;
}

export function subscribeTheme(listener: ThemeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
