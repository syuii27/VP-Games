import type { Country, Player, PlayerRole, Region, Team } from '../schema';
import { calculateAge } from './date';
import type { DatasetIndex } from './pool';

export type CellStatus = 'exact' | 'close' | 'miss';
export type NumericDirection = 'up' | 'down' | null;

export const TEAM_NONE_LABEL = '无队伍';

export const STATUS_LABELS = {
  active: '现役',
  retired: '退役',
} as const;

export const REGION_LABELS: Readonly<Record<Region, string>> = {
  EU: '欧洲',
  CIS: '独联体',
  APAC: '亚太',
  OCE: '大洋洲',
  NA: '北美',
  SA: '南美',
  AFRICA_ISRAEL: '非洲和以色列',
};

export interface TextCellEvaluation {
  readonly value: string;
  readonly shortValue: string;
  readonly status: CellStatus;
}

export interface NumericCellEvaluation {
  readonly value: number;
  readonly status: CellStatus;
  readonly direction: NumericDirection;
}

export interface CountryCellEvaluation extends TextCellEvaluation {
  readonly code: string;
  readonly region: Region;
}

export interface RoleCellEvaluation {
  readonly value: PlayerRole;
  readonly status: CellStatus;
}

export interface StatusCellEvaluation {
  readonly isActive: boolean;
  readonly value: string;
  readonly status: CellStatus;
}

export interface GuessRow {
  readonly playerId: string;
  readonly isCorrect: boolean;
  readonly nickname: TextCellEvaluation;
  readonly team: TextCellEvaluation;
  readonly country: CountryCellEvaluation;
  readonly age: NumericCellEvaluation;
  readonly role: RoleCellEvaluation;
  readonly majorChampionships: NumericCellEvaluation;
  readonly majorAppearances: NumericCellEvaluation;
  readonly status: StatusCellEvaluation;
}

export interface TargetSummaryRow {
  readonly playerId: string;
  readonly nickname: string;
  readonly teamName: string;
  readonly teamShortName: string;
  readonly countryCode: string;
  readonly countryName: string;
  readonly countryShortName: string;
  readonly region: Region;
  readonly age: number;
  readonly role: PlayerRole;
  readonly majorChampionships: number;
  readonly majorAppearances: number;
  readonly isActive: boolean;
  readonly statusLabel: string;
}

function getCountryOrThrow(code: string, index: DatasetIndex): Country {
  const country = index.countriesByCode.get(code);
  if (!country) {
    throw new Error(`Unregistered country code: "${code}"`);
  }
  return country;
}

function getTeamOrNull(teamId: string | null, index: DatasetIndex): Team | null {
  if (teamId === null) {
    return null;
  }
  const team = index.teamsById.get(teamId);
  if (!team) {
    throw new Error(`Unknown team id: "${teamId}"`);
  }
  return team;
}

function evaluateNumeric(
  guessedValue: number,
  targetValue: number,
  closeThreshold: number,
): NumericCellEvaluation {
  const diff = targetValue - guessedValue;
  if (diff === 0) {
    return { value: guessedValue, status: 'exact', direction: null };
  }
  const direction: NumericDirection = diff > 0 ? 'up' : 'down';
  const status: CellStatus = Math.abs(diff) <= closeThreshold ? 'close' : 'miss';
  return { value: guessedValue, status, direction };
}

function evaluateTeam(
  guess: Player,
  target: Player,
  index: DatasetIndex,
): TextCellEvaluation {
  const guessedTeam = getTeamOrNull(guess.teamId, index);
  const value = guessedTeam ? guessedTeam.name : TEAM_NONE_LABEL;
  const shortValue = guessedTeam ? guessedTeam.shortName : TEAM_NONE_LABEL;

  // Both teamless evaluates to miss (gray), never exact (green).
  if (guess.teamId === null) {
    return { value, shortValue, status: 'miss' };
  }

  // Current same team takes precedence over history.
  if (target.teamId !== null && guess.teamId === target.teamId) {
    return { value, shortValue, status: 'exact' };
  }

  // Unidirectional history match: only check whether guess's current team is in target's history.
  if (target.teamHistory.includes(guess.teamId)) {
    return { value, shortValue, status: 'close' };
  }

  return { value, shortValue, status: 'miss' };
}

function evaluateCountry(
  guess: Player,
  target: Player,
  index: DatasetIndex,
): CountryCellEvaluation {
  const guessCountry = getCountryOrThrow(guess.nationality, index);
  const targetCountry = getCountryOrThrow(target.nationality, index);

  let status: CellStatus = 'miss';
  if (guess.nationality === target.nationality) {
    status = 'exact';
  } else if (guessCountry.region === targetCountry.region) {
    status = 'close';
  }

  return {
    code: guessCountry.code,
    region: guessCountry.region,
    value: guessCountry.name,
    shortValue: guessCountry.shortName,
    status,
  };
}

export function evaluateGuess(
  guess: Player,
  target: Player,
  index: DatasetIndex,
  startDate: string,
): GuessRow {
  const isCorrect = guess.id === target.id;
  const guessAge = calculateAge(guess.birthDate, startDate);
  const targetAge = calculateAge(target.birthDate, startDate);

  return {
    playerId: guess.id,
    isCorrect,
    nickname: {
      value: guess.nickname,
      shortValue: guess.nickname,
      status: isCorrect ? 'exact' : 'miss',
    },
    team: evaluateTeam(guess, target, index),
    country: evaluateCountry(guess, target, index),
    age: evaluateNumeric(guessAge, targetAge, 3),
    role: {
      value: guess.role,
      status: guess.role === target.role ? 'exact' : 'miss',
    },
    majorChampionships: evaluateNumeric(
      guess.majorChampionships,
      target.majorChampionships,
      1,
    ),
    majorAppearances: evaluateNumeric(
      guess.majorAppearances,
      target.majorAppearances,
      1,
    ),
    status: {
      isActive: guess.isActive,
      value: guess.isActive ? STATUS_LABELS.active : STATUS_LABELS.retired,
      status: guess.isActive === target.isActive ? 'exact' : 'miss',
    },
  };
}

export function buildTargetSummaryRow(
  target: Player,
  index: DatasetIndex,
  startDate: string,
): TargetSummaryRow {
  const team = getTeamOrNull(target.teamId, index);
  const country = getCountryOrThrow(target.nationality, index);

  return {
    playerId: target.id,
    nickname: target.nickname,
    teamName: team ? team.name : TEAM_NONE_LABEL,
    teamShortName: team ? team.shortName : TEAM_NONE_LABEL,
    countryCode: country.code,
    countryName: country.name,
    countryShortName: country.shortName,
    region: country.region,
    age: calculateAge(target.birthDate, startDate),
    role: target.role,
    majorChampionships: target.majorChampionships,
    majorAppearances: target.majorAppearances,
    isActive: target.isActive,
    statusLabel: target.isActive ? STATUS_LABELS.active : STATUS_LABELS.retired,
  };
}
