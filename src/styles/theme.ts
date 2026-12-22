import { applyThemeTokens, type ThemeMode } from './tokens';

const THEME_STORAGE_KEY = 'vp:theme:v1';

type ThemeListener = (theme: ThemeMode) => void;

const listeners = new Set<ThemeListener>();
let currentTheme: ThemeMode = 'day';

function readStoredTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'day';
  }
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'night' ? 'night' : 'day';
  } catch {
    return 'day';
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

export function initTheme(): ThemeMode {
  currentTheme = readStoredTheme();
  if (typeof document !== 'undefined') {
    applyThemeTokens(currentTheme);
  }
  return currentTheme;
}

export function getTheme(): ThemeMode {
  return currentTheme;
}

export function setTheme(next: ThemeMode): void {
  if (currentTheme === next && typeof document !== 'undefined' && document.documentElement.dataset.theme === next) {
    return;
  }
  currentTheme = next;
  writeStoredTheme(next);
  if (typeof document !== 'undefined') {
    applyThemeTokens(next);
  }
  for (const listener of listeners) {
    listener(next);
  }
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
