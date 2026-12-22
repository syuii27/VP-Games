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

  function safeGet(key: string): string | null {
    if (backend) {
      try {
        return backend.getItem(key);
      } catch {
        // Fall back to in-memory state for the current session.
      }
    }
    return memoryFallback.get(key) ?? null;
  }

  function safeSet(key: string, value: string): void {
    memoryFallback.set(key, value);
    if (backend) {
      try {
        backend.setItem(key, value);
      } catch {
        // Keep in-memory copy even if persistence throws.
      }
    }
  }

  function safeRemove(key: string): void {
    memoryFallback.delete(key);
    if (backend) {
      try {
        backend.removeItem(key);
      } catch {
        // Ignore removal failures when storage is locked down.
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
