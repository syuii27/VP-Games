import {
  createEmptyStats,
  parseGameStats,
  parseSavedRound,
  type GameStats,
  type SavedRound,
} from './engine';

export const STATS_STORAGE_KEY = 'vp:cs-guess:stats:v1';
export const SAVE_STORAGE_KEY = 'vp:cs-guess:save:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CsGuessStorage {
  loadStats(): GameStats;
  saveStats(stats: GameStats): void;
  loadSavedRound(): SavedRound | null;
  saveRound(saved: SavedRound | null): void;
}

function getDefaultBackend(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const probeKey = 'vp:cs-guess:__probe__';
    window.localStorage.setItem(probeKey, '1');
    window.localStorage.removeItem(probeKey);
    return window.localStorage;
  } catch {
    return null;
  }
}

// Shared session-scoped in-memory fallback used by default storage instances
// so round progress and stats survive home <-> game remounts when localStorage is unavailable.
const defaultMemoryFallback = new Map<string, string>();
const defaultDegradedKeys = new Set<string>();

/**
 * Wraps localStorage access in try/catch and transparently degrades to an
 * in-memory map when storage is unavailable or quota-restricted.
 */
export function createCsGuessStorage(backend?: StorageLike | null): CsGuessStorage {
  const useDefaultSessionStore = backend === undefined;
  const resolvedBackend = useDefaultSessionStore ? getDefaultBackend() : backend;
  const memoryFallback = useDefaultSessionStore
    ? defaultMemoryFallback
    : new Map<string, string>();
  const degradedKeys = useDefaultSessionStore ? defaultDegradedKeys : new Set<string>();

  function safeGet(key: string): string | null {
    if (degradedKeys.has(key)) {
      return memoryFallback.get(key) ?? null;
    }
    if (resolvedBackend) {
      try {
        return resolvedBackend.getItem(key);
      } catch {
        degradedKeys.add(key);
      }
    }
    return memoryFallback.get(key) ?? null;
  }

  function safeSet(key: string, value: string): void {
    memoryFallback.set(key, value);
    if (resolvedBackend) {
      try {
        resolvedBackend.setItem(key, value);
        degradedKeys.delete(key);
        return;
      } catch {
        // Keep in-memory copy authoritative once writes fail (e.g. QuotaExceededError).
        degradedKeys.add(key);
      }
    }
  }

  function safeRemove(key: string): void {
    memoryFallback.delete(key);
    if (resolvedBackend) {
      try {
        resolvedBackend.removeItem(key);
        degradedKeys.delete(key);
        return;
      } catch {
        degradedKeys.add(key);
      }
    }
  }

  return {
    loadStats(): GameStats {
      const raw = safeGet(STATS_STORAGE_KEY);
      if (!raw) {
        return createEmptyStats();
      }
      try {
        const parsed = parseGameStats(JSON.parse(raw));
        return parsed ?? createEmptyStats();
      } catch {
        return createEmptyStats();
      }
    },

    saveStats(stats: GameStats): void {
      safeSet(STATS_STORAGE_KEY, JSON.stringify(stats));
    },

    loadSavedRound(): SavedRound | null {
      const raw = safeGet(SAVE_STORAGE_KEY);
      if (!raw) {
        return null;
      }
      try {
        return parseSavedRound(JSON.parse(raw));
      } catch {
        return null;
      }
    },

    saveRound(saved: SavedRound | null): void {
      if (saved === null) {
        safeRemove(SAVE_STORAGE_KEY);
        return;
      }
      safeSet(SAVE_STORAGE_KEY, JSON.stringify(saved));
    },
  };
}
