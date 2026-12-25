import type { CellStatus, GuessRow, TargetSummaryRow } from '../engine';

export type CsGuessRoundDurationSec = 90 | 120;
export type CsGuessRoundsTotal = 3 | 5 | 7;

export interface CsGuessMpSettings {
  readonly roundDurationSec: CsGuessRoundDurationSec;
  readonly roundsTotal: CsGuessRoundsTotal;
}

export type CsGuessPlayerRoundStatus =
  | 'playing'
  | 'won'
  | 'exhausted'
  | 'forfeited'
  | 'left';

export type CsGuessRoundEndReason = 'won' | 'all-out' | 'timeout';

export interface CsGuessCellCompact {
  readonly nickname: CellStatus;
  readonly team: CellStatus;
  readonly country: CellStatus;
  readonly age: CellStatus;
  readonly role: CellStatus;
  readonly majorChampionships: CellStatus;
  readonly majorAppearances: CellStatus;
  readonly status: CellStatus;
}

export interface CsGuessPlayerScore {
  readonly wins: number;
  readonly winGuessSum: number;
  readonly winElapsedMsSum: number;
}

export interface CsGuessPlayerRoundFull {
  readonly playerId: string;
  readonly guessIds: readonly string[];
  readonly rows: readonly GuessRow[];
  readonly status: CsGuessPlayerRoundStatus;
  readonly finishedAt: number | null;
  readonly lastSubmitAt: number | null;
}

export interface CsGuessMpRoundFull {
  readonly roundNumber: number;
  readonly targetId: string;
  readonly startDate: string;
  readonly startedAt: number;
  readonly deadlineAt: number;
  readonly playerIds: readonly string[];
  readonly progressByPlayer: Readonly<Record<string, CsGuessPlayerRoundFull>>;
  readonly endedAt: number | null;
  readonly endReason: CsGuessRoundEndReason | null;
  readonly winnerId: string | null;
  readonly targetSummary: TargetSummaryRow | null;
}

export interface CsGuessRoundHistoryEntry {
  readonly roundNumber: number;
  readonly endReason: CsGuessRoundEndReason;
  readonly winnerId: string | null;
  readonly winnerGuessCount: number | null;
  readonly winnerElapsedMs: number | null;
  readonly targetSummary: TargetSummaryRow;
}

export interface CsGuessStandingEntry {
  readonly playerId: string;
  readonly wins: number;
  readonly avgWinGuesses: number | null;
  readonly avgWinElapsedMs: number | null;
}

export interface CsGuessMatchSummary {
  readonly roundsPlayed: number;
  readonly roundsTotal: number;
  readonly earlyClinch: boolean;
  readonly championId: string | null;
  readonly tiedChampionIds: readonly string[];
  readonly standings: readonly CsGuessStandingEntry[];
}

export interface CsGuessMpFullState {
  readonly matchNumber: number;
  readonly roundNumber: number;
  readonly roundsTotal: number;
  readonly recentTargetIds: readonly string[];
  readonly participantIds: readonly string[];
  readonly scores: Readonly<Record<string, CsGuessPlayerScore>>;
  readonly currentRound: CsGuessMpRoundFull | null;
  readonly roundHistory: readonly CsGuessRoundHistoryEntry[];
  readonly matchSummary: CsGuessMatchSummary | null;
}

export type CsGuessMpAction =
  | { readonly kind: 'guess'; readonly playerId: string }
  | { readonly kind: 'forfeit' };

export interface CsGuessPlayerProgressView {
  readonly playerId: string;
  readonly guessCount: number;
  readonly status: CsGuessPlayerRoundStatus;
  readonly finishedAt: number | null;
  readonly elapsedMs: number | null;
  readonly grids: readonly CsGuessCellCompact[];
}

export interface CsGuessRoundView {
  readonly roundNumber: number;
  readonly startDate: string;
  readonly startedAt: number;
  readonly deadlineAt: number;
  readonly maxGuesses: number;
  readonly endedAt: number | null;
  readonly endReason: CsGuessRoundEndReason | null;
  readonly winnerId: string | null;
  readonly myStatus: CsGuessPlayerRoundStatus | null;
  readonly myGuessIds: readonly string[];
  readonly myRows: readonly GuessRow[];
  readonly players: readonly CsGuessPlayerProgressView[];
  /** Null while `endedAt === null` so the secret target cannot leak during active play. */
  readonly targetSummary: TargetSummaryRow | null;
  /** Populated only after round end for full group post-round review. */
  readonly revealedRowsByPlayer: Readonly<Record<string, readonly GuessRow[]>> | null;
}

export interface CsGuessMpViewerState {
  readonly matchNumber: number;
  readonly roundNumber: number;
  readonly roundsTotal: number;
  readonly standings: readonly CsGuessStandingEntry[];
  readonly currentRound: CsGuessRoundView | null;
  readonly roundHistory: readonly CsGuessRoundHistoryEntry[];
  readonly matchSummary: CsGuessMatchSummary | null;
}
