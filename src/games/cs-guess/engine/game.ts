import { DEFAULT_POOL_CONFIG, type PoolConfig } from '../poolConfig';
import type { RosterDataset } from '../schema';
import {
  buildTargetSummaryRow,
  evaluateGuess,
  type GuessRow,
  type TargetSummaryRow,
} from './compare';
import { compareCalendarDates, formatLocalDate, isValidCalendarDate } from './date';
import {
  buildDatasetIndex,
  computeActivePool,
  computeEffectiveRecentCap,
  type ActivePoolResult,
  type DatasetIndex,
} from './pool';

export interface PreparedDataset {
  readonly activePool: ActivePoolResult;
  readonly index: DatasetIndex;
}

export type Rng = () => number;
export type RoundOutcome = 'playing' | 'won' | 'lost' | 'revealed';
export type TerminalRoundOutcome = Exclude<RoundOutcome, 'playing'>;

export interface SavedRound {
  readonly targetId: string;
  readonly guessIds: readonly string[];
  readonly startDate: string;
  readonly dataAsOf: string;
}

export type GuessDistribution = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface GameStats {
  readonly gamesPlayed: number;
  readonly gamesWon: number;
  readonly currentStreak: number;
  readonly maxStreak: number;
  readonly guessDistribution: GuessDistribution;
  readonly recentTargetIds: readonly string[];
}

export interface RoundState {
  readonly targetId: string;
  readonly guessIds: readonly string[];
  readonly rows: readonly GuessRow[];
  readonly startDate: string;
  readonly dataAsOf: string;
  readonly outcome: RoundOutcome;
  readonly targetSummary: TargetSummaryRow | null;
}

export type SubmitGuessErrorCode =
  | 'round-finished'
  | 'not-in-pool'
  | 'duplicate-guess';

export type SubmitGuessResult =
  | {
      readonly ok: true;
      readonly round: RoundState;
      readonly row: GuessRow;
      readonly saved: SavedRound | null;
    }
  | {
      readonly ok: false;
      readonly error: SubmitGuessErrorCode;
      readonly round: RoundState;
    };

export function createEmptyStats(): GameStats {
  return {
    gamesPlayed: 0,
    gamesWon: 0,
    currentStreak: 0,
    maxStreak: 0,
    guessDistribution: [0, 0, 0, 0, 0, 0, 0, 0],
    recentTargetIds: [],
  };
}

export function getWinRate(stats: GameStats): number {
  if (stats.gamesPlayed <= 0) {
    return 0;
  }
  return stats.gamesWon / stats.gamesPlayed;
}

function toSavedRound(round: RoundState): SavedRound | null {
  if (round.outcome !== 'playing') {
    return null;
  }
  return {
    targetId: round.targetId,
    guessIds: round.guessIds,
    startDate: round.startDate,
    dataAsOf: round.dataAsOf,
  };
}

export function selectNextTargetId(
  activePoolIds: readonly string[],
  recentTargetIds: readonly string[],
  configuredCap: number,
  rng: Rng,
  extraExcludeIds?: ReadonlySet<string>,
): string {
  if (activePoolIds.length === 0) {
    throw new Error('Cannot select a target from an empty active pool');
  }

  const effectiveCap = computeEffectiveRecentCap(
    configuredCap,
    activePoolIds.length,
  );
  const blocked =
    effectiveCap === 0
      ? new Set<string>()
      : new Set(recentTargetIds.slice(-effectiveCap));

  let eligible = activePoolIds.filter(
    (id) => !blocked.has(id) && !(extraExcludeIds?.has(id) ?? false),
  );
  if (eligible.length === 0) {
    eligible = activePoolIds.filter((id) => !blocked.has(id));
  }
  if (eligible.length === 0) {
    eligible = [...activePoolIds];
  }

  const raw = rng();
  const normalized = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const pickedIndex = Math.min(
    Math.floor(normalized * eligible.length),
    eligible.length - 1,
  );
  const targetId = eligible[pickedIndex];
  if (targetId === undefined) {
    throw new Error('Failed to pick target id from eligible candidates');
  }
  return targetId;
}

export function appendRecentTarget(
  recentTargetIds: readonly string[],
  targetId: string,
  configuredCap: number,
  activePoolSize: number,
): readonly string[] {
  const effectiveCap = computeEffectiveRecentCap(configuredCap, activePoolSize);
  if (effectiveCap === 0) {
    return [];
  }
  const deduped = recentTargetIds.filter((id) => id !== targetId);
  deduped.push(targetId);
  return deduped.slice(-effectiveCap);
}

export function startNewRound(
  dataset: RosterDataset,
  recentTargetIds: readonly string[],
  now: Date,
  rng: Rng,
  config: PoolConfig = DEFAULT_POOL_CONFIG,
  extraExcludeIds?: ReadonlySet<string>,
  prepared?: PreparedDataset,
): { readonly round: RoundState; readonly saved: SavedRound } {
  const activePool = prepared?.activePool ?? computeActivePool(dataset, config);
  const targetId = selectNextTargetId(
    activePool.playerIds,
    recentTargetIds,
    config.recentHistoryCap,
    rng,
    extraExcludeIds,
  );
  const startDate = formatLocalDate(now);
  const round: RoundState = {
    targetId,
    guessIds: [],
    rows: [],
    startDate,
    dataAsOf: dataset.meta.dataAsOf,
    outcome: 'playing',
    targetSummary: null,
  };
  return {
    round,
    saved: {
      targetId,
      guessIds: [],
      startDate,
      dataAsOf: dataset.meta.dataAsOf,
    },
  };
}

export function submitGuess(
  round: RoundState,
  guessId: string,
  dataset: RosterDataset,
  config: PoolConfig = DEFAULT_POOL_CONFIG,
  prepared?: PreparedDataset,
): SubmitGuessResult {
  if (round.outcome !== 'playing') {
    return { ok: false, error: 'round-finished', round };
  }

  const activePool = prepared?.activePool ?? computeActivePool(dataset, config);
  if (!activePool.playerIdSet.has(guessId)) {
    return { ok: false, error: 'not-in-pool', round };
  }

  if (round.guessIds.includes(guessId)) {
    return { ok: false, error: 'duplicate-guess', round };
  }

  const index = prepared?.index ?? buildDatasetIndex(dataset);
  const guessPlayer = index.playersById.get(guessId);
  const targetPlayer = index.playersById.get(round.targetId);
  if (!guessPlayer || !targetPlayer) {
    throw new Error('Round references unknown player id');
  }

  const row = evaluateGuess(guessPlayer, targetPlayer, index, round.startDate);
  const nextGuessIds = [...round.guessIds, guessId];
  const nextRows = [...round.rows, row];

  let nextOutcome: RoundOutcome = 'playing';
  if (row.isCorrect) {
    nextOutcome = 'won';
  } else if (nextGuessIds.length >= config.maxGuesses) {
    nextOutcome = 'lost';
  }

  const nextRound: RoundState = {
    ...round,
    guessIds: nextGuessIds,
    rows: nextRows,
    outcome: nextOutcome,
    targetSummary:
      nextOutcome === 'playing'
        ? null
        : buildTargetSummaryRow(targetPlayer, index, round.startDate),
  };

  return {
    ok: true,
    round: nextRound,
    row,
    saved: toSavedRound(nextRound),
  };
}

export function revealAnswer(
  round: RoundState,
  dataset: RosterDataset,
  prepared?: PreparedDataset,
): RoundState {
  if (round.outcome !== 'playing') {
    return round;
  }
  const index = prepared?.index ?? buildDatasetIndex(dataset);
  const targetPlayer = index.playersById.get(round.targetId);
  if (!targetPlayer) {
    throw new Error(`Unknown target id: "${round.targetId}"`);
  }
  return {
    ...round,
    outcome: 'revealed',
    targetSummary: buildTargetSummaryRow(targetPlayer, index, round.startDate),
  };
}

function incrementGuessBucket(
  distribution: GuessDistribution,
  guessCount: number,
): GuessDistribution {
  const bucketIndex = guessCount - 1;
  return [
    distribution[0] + (bucketIndex === 0 ? 1 : 0),
    distribution[1] + (bucketIndex === 1 ? 1 : 0),
    distribution[2] + (bucketIndex === 2 ? 1 : 0),
    distribution[3] + (bucketIndex === 3 ? 1 : 0),
    distribution[4] + (bucketIndex === 4 ? 1 : 0),
    distribution[5] + (bucketIndex === 5 ? 1 : 0),
    distribution[6] + (bucketIndex === 6 ? 1 : 0),
    distribution[7] + (bucketIndex === 7 ? 1 : 0),
  ];
}

export function applyRoundOutcomeToStats(
  stats: GameStats,
  outcome: TerminalRoundOutcome,
  guessCount: number,
  targetId: string,
  activePoolSize: number,
  configuredCap: number = DEFAULT_POOL_CONFIG.recentHistoryCap,
): GameStats {
  const recentTargetIds = appendRecentTarget(
    stats.recentTargetIds,
    targetId,
    configuredCap,
    activePoolSize,
  );

  if (outcome === 'won') {
    const nextStreak = stats.currentStreak + 1;
    return {
      gamesPlayed: stats.gamesPlayed + 1,
      gamesWon: stats.gamesWon + 1,
      currentStreak: nextStreak,
      maxStreak: Math.max(stats.maxStreak, nextStreak),
      guessDistribution: incrementGuessBucket(stats.guessDistribution, guessCount),
      recentTargetIds,
    };
  }

  return {
    gamesPlayed: stats.gamesPlayed + 1,
    gamesWon: stats.gamesWon,
    currentStreak: 0,
    maxStreak: stats.maxStreak,
    guessDistribution: stats.guessDistribution,
    recentTargetIds,
  };
}

export function restoreSavedRound(
  saved: SavedRound,
  dataset: RosterDataset,
  config: PoolConfig = DEFAULT_POOL_CONFIG,
  prepared?: PreparedDataset,
): RoundState | null {
  if (saved.dataAsOf !== dataset.meta.dataAsOf) {
    return null;
  }
  if (!isValidCalendarDate(saved.startDate)) {
    return null;
  }
  if (saved.guessIds.length >= config.maxGuesses) {
    return null;
  }

  const activePool = prepared?.activePool ?? computeActivePool(dataset, config);
  if (!activePool.playerIdSet.has(saved.targetId)) {
    return null;
  }

  const seenGuesses = new Set<string>();
  for (const guessId of saved.guessIds) {
    if (
      guessId === saved.targetId ||
      seenGuesses.has(guessId) ||
      !activePool.playerIdSet.has(guessId)
    ) {
      return null;
    }
    seenGuesses.add(guessId);
  }

  const index = prepared?.index ?? buildDatasetIndex(dataset);
  const targetPlayer = index.playersById.get(saved.targetId);
  if (!targetPlayer || compareCalendarDates(saved.startDate, targetPlayer.birthDate) < 0) {
    return null;
  }

  const rows: GuessRow[] = [];
  for (const guessId of saved.guessIds) {
    const guessPlayer = index.playersById.get(guessId);
    if (!guessPlayer || compareCalendarDates(saved.startDate, guessPlayer.birthDate) < 0) {
      return null;
    }
    rows.push(evaluateGuess(guessPlayer, targetPlayer, index, saved.startDate));
  }

  return {
    targetId: saved.targetId,
    guessIds: [...saved.guessIds],
    rows,
    startDate: saved.startDate,
    dataAsOf: saved.dataAsOf,
    outcome: 'playing',
    targetSummary: null,
  };
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function parseSavedRound(raw: unknown): SavedRound | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.targetId !== 'string' ||
    obj.targetId.length === 0 ||
    typeof obj.startDate !== 'string' ||
    typeof obj.dataAsOf !== 'string' ||
    obj.dataAsOf.length === 0 ||
    !Array.isArray(obj.guessIds) ||
    !obj.guessIds.every((id): id is string => typeof id === 'string' && id.length > 0)
  ) {
    return null;
  }
  return {
    targetId: obj.targetId,
    guessIds: [...obj.guessIds],
    startDate: obj.startDate,
    dataAsOf: obj.dataAsOf,
  };
}

export function parseGameStats(raw: unknown): GameStats | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    !isNonNegativeInt(obj.gamesPlayed) ||
    !isNonNegativeInt(obj.gamesWon) ||
    obj.gamesWon > obj.gamesPlayed ||
    !isNonNegativeInt(obj.currentStreak) ||
    !isNonNegativeInt(obj.maxStreak) ||
    obj.currentStreak > obj.maxStreak ||
    obj.maxStreak > obj.gamesWon ||
    !Array.isArray(obj.guessDistribution) ||
    obj.guessDistribution.length !== 8 ||
    !obj.guessDistribution.every(isNonNegativeInt) ||
    obj.guessDistribution.reduce((sum, n) => sum + n, 0) !== obj.gamesWon ||
    !Array.isArray(obj.recentTargetIds) ||
    !obj.recentTargetIds.every((id): id is string => typeof id === 'string' && id.length > 0)
  ) {
    return null;
  }
  const dist = obj.guessDistribution as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return {
    gamesPlayed: obj.gamesPlayed,
    gamesWon: obj.gamesWon,
    currentStreak: obj.currentStreak,
    maxStreak: obj.maxStreak,
    guessDistribution: [
      dist[0],
      dist[1],
      dist[2],
      dist[3],
      dist[4],
      dist[5],
      dist[6],
      dist[7],
    ],
    recentTargetIds: [...obj.recentTargetIds],
  };
}
