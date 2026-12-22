import { describe, expect, it } from 'vitest';
import { createEmptyStats } from '../src/games/cs-guess/engine';
import {
  createCsGuessStorage,
  SAVE_STORAGE_KEY,
  STATS_STORAGE_KEY,
  type StorageLike,
} from '../src/games/cs-guess/storage';

function createMemoryBackend(): StorageLike & { readonly store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('cs-guess localStorage adapter', () => {
  it('persists and loads stats and unfinished saves under versioned keys', () => {
    const backend = createMemoryBackend();
    const storage = createCsGuessStorage(backend);

    const stats = {
      ...createEmptyStats(),
      gamesPlayed: 3,
      gamesWon: 2,
      currentStreak: 2,
      maxStreak: 2,
      guessDistribution: [0, 1, 1, 0, 0, 0, 0, 0] as const,
      recentTargetIds: ['zywoo', 'niko'],
    };
    storage.saveStats(stats);
    expect(backend.store.has(STATS_STORAGE_KEY)).toBe(true);
    expect(storage.loadStats()).toEqual(stats);

    const saved = {
      targetId: 'zywoo',
      guessIds: ['niko'],
      startDate: '2026-12-22',
      dataAsOf: 'singapore-2026',
    };
    storage.saveRound(saved);
    expect(backend.store.has(SAVE_STORAGE_KEY)).toBe(true);
    expect(storage.loadSavedRound()).toEqual(saved);

    storage.saveRound(null);
    expect(backend.store.has(SAVE_STORAGE_KEY)).toBe(false);
    expect(storage.loadSavedRound()).toBeNull();
  });

  it('discards corrupt JSON payloads without throwing and keeps valid stats intact', () => {
    const backend = createMemoryBackend();
    const storage = createCsGuessStorage(backend);

    const validStats = {
      ...createEmptyStats(),
      gamesPlayed: 5,
      gamesWon: 4,
      currentStreak: 1,
      maxStreak: 3,
      guessDistribution: [0, 1, 2, 1, 0, 0, 0, 0] as const,
    };
    storage.saveStats(validStats);
    backend.store.set(SAVE_STORAGE_KEY, '{corrupt json');

    expect(storage.loadSavedRound()).toBeNull();
    expect(storage.loadStats()).toEqual(validStats);

    backend.store.set(STATS_STORAGE_KEY, JSON.stringify({ gamesPlayed: 1, gamesWon: 9 }));
    expect(storage.loadStats()).toEqual(createEmptyStats());
  });

  it('degrades gracefully to in-memory storage when localStorage throws or is absent', () => {
    const brokenBackend: StorageLike = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };

    const storage = createCsGuessStorage(brokenBackend);
    const saved = {
      targetId: 'fallen',
      guessIds: [],
      startDate: '2026-12-22',
      dataAsOf: 'singapore-2026',
    };

    expect(() => storage.saveRound(saved)).not.toThrow();
    expect(storage.loadSavedRound()).toEqual(saved);
    expect(() => storage.saveRound(null)).not.toThrow();
    expect(storage.loadSavedRound()).toBeNull();
  });

  it('prefers in-memory fallback over stale localStorage when write throws QuotaExceededError', () => {
    const store = new Map<string, string>();
    const quotaBackend: StorageLike = {
      getItem: (key) => store.get(key) ?? null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    const oldSave = {
      targetId: 'niko',
      guessIds: [],
      startDate: '2026-12-21',
      dataAsOf: 'singapore-2026',
    };
    store.set(SAVE_STORAGE_KEY, JSON.stringify(oldSave));

    const storage = createCsGuessStorage(quotaBackend);
    expect(storage.loadSavedRound()).toEqual(oldSave);

    const nextSave = {
      targetId: 'zywoo',
      guessIds: ['niko'],
      startDate: '2026-12-22',
      dataAsOf: 'singapore-2026',
    };
    storage.saveRound(nextSave);
    expect(storage.loadSavedRound()).toEqual(nextSave);

    storage.saveRound(null);
    expect(storage.loadSavedRound()).toBeNull();
  });

  it('retains default in-memory fallback across separate default storage instances in one session', () => {
    const first = createCsGuessStorage();
    const saved = {
      targetId: 'zywoo',
      guessIds: ['niko'],
      startDate: '2026-12-22',
      dataAsOf: 'singapore-2026',
    };
    const stats = {
      ...createEmptyStats(),
      gamesPlayed: 1,
      gamesWon: 1,
      currentStreak: 1,
      maxStreak: 1,
      guessDistribution: [0, 1, 0, 0, 0, 0, 0, 0] as const,
      recentTargetIds: ['zywoo'],
    };

    try {
      first.saveRound(saved);
      first.saveStats(stats);

      const remounted = createCsGuessStorage();
      expect(remounted.loadSavedRound()).toEqual(saved);
      expect(remounted.loadStats()).toEqual(stats);
    } finally {
      first.saveRound(null);
      first.saveStats(createEmptyStats());
    }
  });
});
