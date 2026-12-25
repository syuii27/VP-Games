import type {
  GameActionResult,
  GameLifecycleTransition,
  GameRoomAdapter,
  RoomPhase,
} from '../../../multiplayer/protocol';
import {
  appendRecentTarget,
  buildDatasetIndex,
  buildTargetSummaryRow,
  computeActivePool,
  evaluateGuess,
  selectNextTargetId,
  type ActivePoolResult,
  type DatasetIndex,
  type GuessRow,
} from '../engine';
import { DEFAULT_POOL_CONFIG, type PoolConfig } from '../poolConfig';
import type { RosterDataset } from '../schema';
import type {
  CsGuessCellCompact,
  CsGuessMatchSummary,
  CsGuessMpAction,
  CsGuessMpFullState,
  CsGuessMpRoundFull,
  CsGuessMpSettings,
  CsGuessMpViewerState,
  CsGuessPlayerProgressView,
  CsGuessPlayerRoundFull,
  CsGuessPlayerScore,
  CsGuessRoundEndReason,
  CsGuessRoundHistoryEntry,
  CsGuessRoundView,
  CsGuessStandingEntry,
} from './types';

export const CS_GUESS_MP_GAME_ID = 'cs-guess';
export const CS_GUESS_MP_MIN_PLAYERS = 2;
export const CS_GUESS_MP_MAX_PLAYERS = 8;
export const CS_GUESS_MIN_SUBMIT_INTERVAL_MS = 300;

export const DEFAULT_CS_GUESS_MP_SETTINGS: CsGuessMpSettings = {
  roundDurationSec: 120,
  roundsTotal: 5,
};

export interface PreparedCsGuessAdapterContext {
  readonly dataset: RosterDataset;
  readonly config: PoolConfig;
  readonly activePool: ActivePoolResult;
  readonly index: DatasetIndex;
}

function toCompactCellRow(row: GuessRow): CsGuessCellCompact {
  return {
    nickname: row.nickname.status,
    team: row.team.status,
    country: row.country.status,
    age: row.age.status,
    role: row.role.status,
    majorChampionships: row.majorChampionships.status,
    majorAppearances: row.majorAppearances.status,
    status: row.status.status,
  };
}

function roundMetric(value: number): number {
  return Math.round(value * 100) / 100;
}

export function rankCsGuessStandings(
  participantIds: readonly string[],
  scores: Readonly<Record<string, CsGuessPlayerScore>>,
): readonly CsGuessStandingEntry[] {
  const uniqueIds = new Set<string>(participantIds);
  for (const id of Object.keys(scores)) {
    uniqueIds.add(id);
  }

  const entries: CsGuessStandingEntry[] = [...uniqueIds].map((playerId) => {
    const score = scores[playerId] ?? { wins: 0, winGuessSum: 0, winElapsedMsSum: 0 };
    return {
      playerId,
      wins: score.wins,
      avgWinGuesses: score.wins > 0 ? roundMetric(score.winGuessSum / score.wins) : null,
      avgWinElapsedMs: score.wins > 0 ? Math.round(score.winElapsedMsSum / score.wins) : null,
    };
  });

  entries.sort((a, b) => {
    if (b.wins !== a.wins) {
      return b.wins - a.wins;
    }
    if (a.wins > 0 && b.wins > 0) {
      const aGuesses = a.avgWinGuesses ?? Number.POSITIVE_INFINITY;
      const bGuesses = b.avgWinGuesses ?? Number.POSITIVE_INFINITY;
      if (aGuesses !== bGuesses) {
        return aGuesses - bGuesses;
      }
      const aElapsed = a.avgWinElapsedMs ?? Number.POSITIVE_INFINITY;
      const bElapsed = b.avgWinElapsedMs ?? Number.POSITIVE_INFINITY;
      if (aElapsed !== bElapsed) {
        return aElapsed - bElapsed;
      }
    }
    return 0;
  });

  return entries;
}

function resolveChampions(standings: readonly CsGuessStandingEntry[]): {
  readonly championId: string | null;
  readonly tiedChampionIds: readonly string[];
} {
  const first = standings[0];
  if (!first || first.wins <= 0) {
    return { championId: null, tiedChampionIds: [] };
  }
  const tied = standings.filter(
    (entry) =>
      entry.wins === first.wins &&
      entry.avgWinGuesses === first.avgWinGuesses &&
      entry.avgWinElapsedMs === first.avgWinElapsedMs,
  );
  return {
    championId: first.playerId,
    tiedChampionIds: tied.length > 1 ? tied.map((item) => item.playerId) : [],
  };
}

/**
 * Pure match termination evaluator isolated so alternate formats (e.g. first-to-N wins)
 * can be added without modifying round mechanics.
 */
export function evaluateCsGuessMatchCompletion(input: {
  readonly roundNumber: number;
  readonly roundsTotal: number;
  readonly standings: readonly CsGuessStandingEntry[];
  readonly activeParticipantCount: number;
}): { readonly finished: boolean; readonly earlyClinch: boolean } {
  const remainingRounds = Math.max(0, input.roundsTotal - input.roundNumber);
  if (remainingRounds === 0) {
    return { finished: true, earlyClinch: false };
  }
  if (input.activeParticipantCount >= 2 && input.standings.length >= 2) {
    const top1Wins = input.standings[0]?.wins ?? 0;
    const top2Wins = input.standings[1]?.wins ?? 0;
    if (top1Wins > top2Wins + remainingRounds) {
      return { finished: true, earlyClinch: true };
    }
  }
  return { finished: false, earlyClinch: false };
}

function buildMatchSummary(
  state: CsGuessMpFullState,
  earlyClinch: boolean,
): CsGuessMatchSummary {
  const standings = rankCsGuessStandings(state.participantIds, state.scores);
  const { championId, tiedChampionIds } = resolveChampions(standings);
  return {
    roundsPlayed: state.roundNumber,
    roundsTotal: state.roundsTotal,
    earlyClinch,
    championId,
    tiedChampionIds,
    standings,
  };
}

function isEveryoneFinished(round: CsGuessMpRoundFull): boolean {
  return round.playerIds.every((pid) => {
    const progress = round.progressByPlayer[pid];
    return !progress || progress.status !== 'playing';
  });
}

function finalizeRound(
  state: CsGuessMpFullState,
  round: CsGuessMpRoundFull,
  context: PreparedCsGuessAdapterContext,
  input: {
    readonly endReason: CsGuessRoundEndReason;
    readonly winnerId: string | null;
    readonly now: number;
  },
): GameLifecycleTransition<CsGuessMpFullState> {
  const targetPlayer = context.index.playersById.get(round.targetId);
  if (!targetPlayer) {
    throw new Error(`Unknown target id in multiplayer round: "${round.targetId}"`);
  }
  const targetSummary = buildTargetSummaryRow(targetPlayer, context.index, round.startDate);

  let nextScores = state.scores;
  let winnerGuessCount: number | null = null;
  let winnerElapsedMs: number | null = null;

  if (input.endReason === 'won' && input.winnerId !== null) {
    const winnerProgress = round.progressByPlayer[input.winnerId];
    winnerGuessCount = winnerProgress ? winnerProgress.guessIds.length : 1;
    winnerElapsedMs = Math.max(0, input.now - round.startedAt);
    const prev = state.scores[input.winnerId] ?? {
      wins: 0,
      winGuessSum: 0,
      winElapsedMsSum: 0,
    };
    nextScores = {
      ...state.scores,
      [input.winnerId]: {
        wins: prev.wins + 1,
        winGuessSum: prev.winGuessSum + winnerGuessCount,
        winElapsedMsSum: prev.winElapsedMsSum + winnerElapsedMs,
      },
    };
  }

  const endedRound: CsGuessMpRoundFull = {
    ...round,
    endedAt: input.now,
    endReason: input.endReason,
    winnerId: input.winnerId,
    targetSummary,
  };

  const historyEntry: CsGuessRoundHistoryEntry = {
    roundNumber: round.roundNumber,
    endReason: input.endReason,
    winnerId: input.winnerId,
    winnerGuessCount,
    winnerElapsedMs,
    targetSummary,
  };

  const nextRecentTargetIds = appendRecentTarget(
    state.recentTargetIds,
    round.targetId,
    context.config.recentHistoryCap,
    context.activePool.playerIds.length,
  );

  const standings = rankCsGuessStandings(state.participantIds, nextScores);
  const completion = evaluateCsGuessMatchCompletion({
    roundNumber: state.roundNumber,
    roundsTotal: state.roundsTotal,
    standings,
    activeParticipantCount: Math.max(round.playerIds.length, state.participantIds.length),
  });

  const nextBaseState: CsGuessMpFullState = {
    ...state,
    recentTargetIds: nextRecentTargetIds,
    scores: nextScores,
    currentRound: endedRound,
    roundHistory: [...state.roundHistory, historyEntry],
    matchSummary: null,
  };

  const nextPhase: RoomPhase = completion.finished ? 'match_end' : 'round_end';
  const finalState: CsGuessMpFullState = completion.finished
    ? {
        ...nextBaseState,
        matchSummary: buildMatchSummary(nextBaseState, completion.earlyClinch),
      }
    : nextBaseState;

  const noticeMessage =
    input.endReason === 'won'
      ? `第 ${round.roundNumber} 局结束，已有玩家抢先猜中！`
      : input.endReason === 'timeout'
        ? `第 ${round.roundNumber} 局时间到，无人猜中。`
        : `第 ${round.roundNumber} 局全员出局，无人猜中。`;

  return {
    state: finalState,
    nextPhase,
    notice: {
      code: completion.finished ? 'match-ended' : 'round-ended',
      message: noticeMessage,
    },
  };
}

export function createCsGuessMultiplayerAdapter(
  dataset: RosterDataset,
  config: PoolConfig = DEFAULT_POOL_CONFIG,
  prepared?: { readonly activePool: ActivePoolResult; readonly index: DatasetIndex },
): GameRoomAdapter<
  CsGuessMpFullState,
  CsGuessMpViewerState,
  CsGuessMpSettings,
  CsGuessMpAction
> {
  const context: PreparedCsGuessAdapterContext = {
    dataset,
    config,
    activePool: prepared?.activePool ?? computeActivePool(dataset, config),
    index: prepared?.index ?? buildDatasetIndex(dataset),
  };

  return {
    gameId: CS_GUESS_MP_GAME_ID,
    minPlayers: CS_GUESS_MP_MIN_PLAYERS,
    maxPlayers: CS_GUESS_MP_MAX_PLAYERS,

    getDataAsOf(): string {
      return context.dataset.meta.dataAsOf;
    },

    getDefaultSettings(): CsGuessMpSettings {
      return DEFAULT_CS_GUESS_MP_SETTINGS;
    },

    parseSettings(raw: unknown, fallback: CsGuessMpSettings): CsGuessMpSettings | null {
      if (typeof raw !== 'object' || raw === null) {
        return null;
      }
      const obj = raw as Record<string, unknown>;
      const duration =
        obj.roundDurationSec === undefined ? fallback.roundDurationSec : obj.roundDurationSec;
      const rounds = obj.roundsTotal === undefined ? fallback.roundsTotal : obj.roundsTotal;
      if (duration !== 90 && duration !== 120) {
        return null;
      }
      if (rounds !== 3 && rounds !== 5 && rounds !== 7) {
        return null;
      }
      return {
        roundDurationSec: duration,
        roundsTotal: rounds,
      };
    },

    parseAction(raw: unknown): CsGuessMpAction | null {
      if (typeof raw !== 'object' || raw === null) {
        return null;
      }
      const obj = raw as Record<string, unknown>;
      if (obj.kind === 'forfeit') {
        return { kind: 'forfeit' };
      }
      if (
        obj.kind === 'guess' &&
        typeof obj.playerId === 'string' &&
        obj.playerId.length > 0 &&
        obj.playerId.length <= 128
      ) {
        return { kind: 'guess', playerId: obj.playerId };
      }
      return null;
    },

    createInitialState(settings: CsGuessMpSettings): CsGuessMpFullState {
      return {
        matchNumber: 0,
        roundNumber: 0,
        roundsTotal: settings.roundsTotal,
        recentTargetIds: [],
        participantIds: [],
        scores: {},
        currentRound: null,
        roundHistory: [],
        matchSummary: null,
      };
    },

    startRound(state, input) {
      const targetId = selectNextTargetId(
        context.activePool.playerIds,
        state.recentTargetIds,
        context.config.recentHistoryCap,
        input.rng,
      );

      const nextMatchNumber = input.resetMatch ? state.matchNumber + 1 : Math.max(1, state.matchNumber);
      const nextRoundNumber = input.resetMatch ? 1 : state.roundNumber + 1;
      const nextRoundsTotal = input.resetMatch ? input.settings.roundsTotal : state.roundsTotal;
      const baseScores: Record<string, CsGuessPlayerScore> = input.resetMatch ? {} : { ...state.scores };
      const participantSet = new Set<string>(input.resetMatch ? [] : state.participantIds);

      const progressByPlayer: Record<string, CsGuessPlayerRoundFull> = {};
      for (const pid of input.playerIds) {
        participantSet.add(pid);
        if (!baseScores[pid]) {
          baseScores[pid] = { wins: 0, winGuessSum: 0, winElapsedMsSum: 0 };
        }
        progressByPlayer[pid] = {
          playerId: pid,
          guessIds: [],
          rows: [],
          status: 'playing',
          finishedAt: null,
          lastSubmitAt: null,
        };
      }

      const deadlineAt = input.now + input.settings.roundDurationSec * 1000;
      const round: CsGuessMpRoundFull = {
        roundNumber: nextRoundNumber,
        targetId,
        startDate: input.startDate,
        startedAt: input.now,
        deadlineAt,
        playerIds: [...input.playerIds],
        progressByPlayer,
        endedAt: null,
        endReason: null,
        winnerId: null,
        targetSummary: null,
      };

      const nextState: CsGuessMpFullState = {
        matchNumber: nextMatchNumber,
        roundNumber: nextRoundNumber,
        roundsTotal: nextRoundsTotal,
        // Always keep cross-match recentTargetIds so consecutive matches avoid repeats.
        recentTargetIds: state.recentTargetIds,
        participantIds: [...participantSet],
        scores: baseScores,
        currentRound: round,
        roundHistory: input.resetMatch ? [] : state.roundHistory,
        matchSummary: null,
      };

      return { state: nextState, deadlineAt };
    },

    applyAction(state, input): GameActionResult<CsGuessMpFullState> {
      const round = state.currentRound;
      if (!round || round.endedAt !== null) {
        return { ok: false, code: 'round-finished', message: '本小局已结束。' };
      }
      const progress = round.progressByPlayer[input.playerId];
      if (!progress) {
        return { ok: false, code: 'not-in-round', message: '你当前处于观战席，本局结束后可上桌。' };
      }
      if (progress.status !== 'playing') {
        return { ok: false, code: 'already-finished', message: '你本轮作答已结束，请等待本局结算。' };
      }

      if (input.action.kind === 'forfeit') {
        const updatedProgress: CsGuessPlayerRoundFull = {
          ...progress,
          status: 'forfeited',
          finishedAt: input.now,
        };
        const updatedRound: CsGuessMpRoundFull = {
          ...round,
          progressByPlayer: {
            ...round.progressByPlayer,
            [input.playerId]: updatedProgress,
          },
        };
        if (isEveryoneFinished(updatedRound)) {
          return {
            ok: true,
            ...finalizeRound(state, updatedRound, context, {
              endReason: 'all-out',
              winnerId: null,
              now: input.now,
            }),
          };
        }
        return {
          ok: true,
          state: { ...state, currentRound: updatedRound },
          nextPhase: 'playing',
        };
      }

      if (
        progress.lastSubmitAt !== null &&
        input.now - progress.lastSubmitAt < CS_GUESS_MIN_SUBMIT_INTERVAL_MS
      ) {
        return { ok: false, code: 'rate-limited', message: '提交过快，请稍后再试。' };
      }

      const guessId = input.action.playerId;
      if (!context.activePool.playerIdSet.has(guessId)) {
        return { ok: false, code: 'not-in-pool', message: '该选手不在当前候选池中。' };
      }
      if (progress.guessIds.includes(guessId)) {
        return { ok: false, code: 'duplicate-guess', message: '本局已猜过该选手。' };
      }

      const guessPlayer = context.index.playersById.get(guessId);
      const targetPlayer = context.index.playersById.get(round.targetId);
      if (!guessPlayer || !targetPlayer) {
        throw new Error('Multiplayer round references unknown player id');
      }

      const row = evaluateGuess(guessPlayer, targetPlayer, context.index, round.startDate);
      const nextGuessIds = [...progress.guessIds, guessId];
      const nextRows = [...progress.rows, row];
      const exhausted = !row.isCorrect && nextGuessIds.length >= context.config.maxGuesses;

      const updatedProgress: CsGuessPlayerRoundFull = {
        ...progress,
        guessIds: nextGuessIds,
        rows: nextRows,
        status: row.isCorrect ? 'won' : exhausted ? 'exhausted' : 'playing',
        finishedAt: row.isCorrect || exhausted ? input.now : null,
        lastSubmitAt: input.now,
      };
      const updatedRound: CsGuessMpRoundFull = {
        ...round,
        progressByPlayer: {
          ...round.progressByPlayer,
          [input.playerId]: updatedProgress,
        },
      };

      if (row.isCorrect) {
        return {
          ok: true,
          ...finalizeRound(state, updatedRound, context, {
            endReason: 'won',
            winnerId: input.playerId,
            now: input.now,
          }),
        };
      }

      if (exhausted && isEveryoneFinished(updatedRound)) {
        return {
          ok: true,
          ...finalizeRound(state, updatedRound, context, {
            endReason: 'all-out',
            winnerId: null,
            now: input.now,
          }),
        };
      }

      return {
        ok: true,
        state: { ...state, currentRound: updatedRound },
        nextPhase: 'playing',
      };
    },

    onPlayerLeftPlaying(state, input): GameLifecycleTransition<CsGuessMpFullState> {
      const round = state.currentRound;
      if (!round || round.endedAt !== null) {
        return { state, nextPhase: 'round_end' };
      }
      const progress = round.progressByPlayer[input.playerId];
      if (!progress || progress.status !== 'playing') {
        return { state, nextPhase: 'playing' };
      }

      const updatedRound: CsGuessMpRoundFull = {
        ...round,
        progressByPlayer: {
          ...round.progressByPlayer,
          [input.playerId]: {
            ...progress,
            status: 'left',
            finishedAt: input.now,
          },
        },
      };

      if (isEveryoneFinished(updatedRound)) {
        return finalizeRound(state, updatedRound, context, {
          endReason: 'all-out',
          winnerId: null,
          now: input.now,
        });
      }

      return {
        state: { ...state, currentRound: updatedRound },
        nextPhase: 'playing',
      };
    },

    onRoundTimeout(state, input): GameLifecycleTransition<CsGuessMpFullState> {
      const round = state.currentRound;
      if (!round || round.endedAt !== null) {
        return { state, nextPhase: state.matchSummary ? 'match_end' : 'round_end' };
      }
      return finalizeRound(state, round, context, {
        endReason: 'timeout',
        winnerId: null,
        now: input.now,
      });
    },

    endMatchEarly(state): CsGuessMpFullState {
      return {
        ...state,
        matchSummary: buildMatchSummary(state, false),
      };
    },

    resetToLobby(state): CsGuessMpFullState {
      return {
        ...state,
        roundNumber: 0,
        participantIds: [],
        scores: {},
        currentRound: null,
        roundHistory: [],
        matchSummary: null,
      };
    },

    projectForViewer(state, viewerId): CsGuessMpViewerState {
      const standings = rankCsGuessStandings(state.participantIds, state.scores);
      const round = state.currentRound;

      let currentRoundView: CsGuessRoundView | null = null;
      if (round) {
        const isRevealed = round.endedAt !== null;
        const myProgress = viewerId ? (round.progressByPlayer[viewerId] ?? null) : null;

        const players: CsGuessPlayerProgressView[] = round.playerIds.map((pid) => {
          const prog = round.progressByPlayer[pid];
          if (!prog) {
            return {
              playerId: pid,
              guessCount: 0,
              status: 'left',
              finishedAt: null,
              elapsedMs: null,
              grids: [],
            };
          }
          return {
            playerId: pid,
            guessCount: prog.guessIds.length,
            status: prog.status,
            finishedAt: prog.finishedAt,
            elapsedMs:
              prog.finishedAt !== null ? Math.max(0, prog.finishedAt - round.startedAt) : null,
            grids: prog.rows.map(toCompactCellRow),
          };
        });

        let revealedRowsByPlayer: Record<string, readonly GuessRow[]> | null = null;
        if (isRevealed) {
          revealedRowsByPlayer = {};
          for (const pid of round.playerIds) {
            revealedRowsByPlayer[pid] = round.progressByPlayer[pid]?.rows ?? [];
          }
        }

        currentRoundView = {
          roundNumber: round.roundNumber,
          startDate: round.startDate,
          startedAt: round.startedAt,
          deadlineAt: round.deadlineAt,
          maxGuesses: context.config.maxGuesses,
          endedAt: round.endedAt,
          endReason: round.endReason,
          winnerId: round.winnerId,
          myStatus: myProgress?.status ?? null,
          myGuessIds: myProgress ? myProgress.guessIds : [],
          myRows: myProgress ? myProgress.rows : [],
          players,
          targetSummary: isRevealed ? round.targetSummary : null,
          revealedRowsByPlayer,
        };
      }

      return {
        matchNumber: state.matchNumber,
        roundNumber: state.roundNumber,
        roundsTotal: state.roundsTotal,
        standings,
        currentRound: currentRoundView,
        roundHistory: state.roundHistory,
        matchSummary: state.matchSummary,
      };
    },
  };
}
