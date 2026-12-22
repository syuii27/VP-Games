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

/**
 * Wraps localStorage access in try/catch and transparently degrades to an
 * in-memory map when storage is unavailable or quota-restricted.
 */
export function createCsGuessStorage(
  backend: StorageLike | null = getDefaultBackend(),
): CsGuessStorage {
  const memoryFallback = new Map<string, string>();
  const degradedKeys = new Set<string>();

  function safeGet(key: string): string | null {
    if (degradedKeys.has(key)) {
      return memoryFallback.get(key) ?? null;
    }
    if (backend) {
      try {
        return backend.getItem(key);
      } catch {
        degradedKeys.add(key);
      }
    }
    return memoryFallback.get(key) ?? null;
  }

  function safeSet(key: string, value: string): void {
    memoryFallback.set(key, value);
    if (backend) {
      try {
        backend.setItem(key, value);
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
    if (backend) {
      try {
        backend.removeItem(key);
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
