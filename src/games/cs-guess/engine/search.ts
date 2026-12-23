import type { Player } from '../schema';
import { TEAM_NONE_LABEL } from './compare';
import type { DatasetIndex } from './pool';

export interface CandidateOption {
  readonly playerId: string;
  readonly nickname: string;
  readonly displayLabel: string;
}

export interface DisambiguationCollision {
  readonly label: string;
  readonly playerIds: readonly string[];
}

export interface SearchCandidatesOptions {
  readonly includeAllWhenEmpty?: boolean;
}

export interface HighlightRange {
  readonly start: number;
  readonly end: number;
}

/**
 * Normalizes text for case-insensitive, diacritic-insensitive matching (Unicode NFKD).
 */
export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Finds the UTF-16 slice [start, end) in `label` matching `query` using the same
 * case-insensitive, NFKD diacritic-insensitive, and space-tolerant rules as candidate search.
 */
export function findHighlightRange(
  label: string,
  query: string,
): HighlightRange | null {
  const normalizedQuery = normalizeSearchText(query);
  if (!normalizedQuery) {
    return null;
  }

  interface NormalizedCharEntry {
    readonly ch: string;
    readonly origStart: number;
    readonly origEnd: number;
  }

  const entries: NormalizedCharEntry[] = [];
  let cursor = 0;
  while (cursor < label.length) {
    const codePoint = label.codePointAt(cursor);
    if (codePoint === undefined) {
      break;
    }
    const unitLen = codePoint > 0xffff ? 2 : 1;
    const rawUnit = label.slice(cursor, cursor + unitLen);
    const cleaned = rawUnit
      .normalize('NFKD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
    for (const ch of cleaned) {
      entries.push({ ch, origStart: cursor, origEnd: cursor + unitLen });
    }
    cursor += unitLen;
  }

  const extendOverTrailingDiacritics = (end: number): number => {
    let next = end;
    while (next < label.length) {
      const cp = label.codePointAt(next);
      if (cp === undefined) {
        break;
      }
      const len = cp > 0xffff ? 2 : 1;
      if (!/\p{Diacritic}/u.test(label.slice(next, next + len))) {
        break;
      }
      next += len;
    }
    return next;
  };

  const normalizedLabel = entries.map((e) => e.ch).join('');
  const directIdx = normalizedLabel.indexOf(normalizedQuery);
  if (directIdx !== -1) {
    const first = entries[directIdx];
    const last = entries[directIdx + normalizedQuery.length - 1];
    if (first && last) {
      return {
        start: first.origStart,
        end: extendOverTrailingDiacritics(last.origEnd),
      };
    }
  }

  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  if (!compactQuery) {
    return null;
  }
  const compactEntries = entries.filter((e) => !/\s/.test(e.ch));
  const compactLabel = compactEntries.map((e) => e.ch).join('');
  const compactIdx = compactLabel.indexOf(compactQuery);
  if (compactIdx !== -1) {
    const first = compactEntries[compactIdx];
    const last = compactEntries[compactIdx + compactQuery.length - 1];
    if (first && last) {
      return {
        start: first.origStart,
        end: extendOverTrailingDiacritics(last.origEnd),
      };
    }
  }

  return null;
}

function getTeamShortLabel(player: Player, index: DatasetIndex): string {
  if (player.teamId === null) {
    return TEAM_NONE_LABEL;
  }
  const team = index.teamsById.get(player.teamId);
  if (!team) {
    throw new Error(`Unknown team id: "${player.teamId}"`);
  }
  return team.shortName;
}

function getCountryShortLabel(player: Player, index: DatasetIndex): string {
  const country = index.countriesByCode.get(player.nationality);
  if (!country) {
    throw new Error(`Unregistered country code: "${player.nationality}"`);
  }
  return country.shortName;
}

function getBirthYear(player: Player): string {
  return player.birthDate.slice(0, 4);
}

function areAllUnique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

/**
 * Builds deterministic disambiguated labels for a set of players:
 * - Unique normalized nickname: `nickname`
 * - Same nickname, distinct country: `nickname（countryShortName）`
 * - Same nickname and country: appends current team short name (or birth year if team collides)
 */
export function buildDisambiguatedLabels(
  players: readonly Player[],
  index: DatasetIndex,
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  const byNickname = new Map<string, Player[]>();

  for (const player of players) {
    const key = normalizeSearchText(player.nickname);
    const list = byNickname.get(key);
    if (list) {
      list.push(player);
    } else {
      byNickname.set(key, [player]);
    }
  }

  for (const group of byNickname.values()) {
    if (group.length === 1) {
      const only = group[0];
      if (only) {
        labels.set(only.id, only.nickname);
      }
      continue;
    }

    const byCountry = new Map<string, Player[]>();
    for (const player of group) {
      const countryShort = getCountryShortLabel(player, index);
      const list = byCountry.get(countryShort);
      if (list) {
        list.push(player);
      } else {
        byCountry.set(countryShort, [player]);
      }
    }

    for (const [countryShort, subGroup] of byCountry.entries()) {
      if (subGroup.length === 1) {
        const only = subGroup[0];
        if (only) {
          labels.set(only.id, `${only.nickname}（${countryShort}）`);
        }
        continue;
      }

      const teamLabels = subGroup.map((player) => getTeamShortLabel(player, index));
      if (areAllUnique(teamLabels)) {
        for (let i = 0; i < subGroup.length; i += 1) {
          const player = subGroup[i];
          const teamLabel = teamLabels[i];
          if (player && teamLabel !== undefined) {
            labels.set(player.id, `${player.nickname}（${countryShort}·${teamLabel}）`);
          }
        }
        continue;
      }

      const birthYears = subGroup.map((player) => getBirthYear(player));
      if (areAllUnique(birthYears)) {
        for (let i = 0; i < subGroup.length; i += 1) {
          const player = subGroup[i];
          const birthYear = birthYears[i];
          if (player && birthYear !== undefined) {
            labels.set(player.id, `${player.nickname}（${countryShort}·${birthYear}）`);
          }
        }
        continue;
      }

      for (let i = 0; i < subGroup.length; i += 1) {
        const player = subGroup[i];
        const teamLabel = teamLabels[i];
        const birthYear = birthYears[i];
        if (player && teamLabel !== undefined && birthYear !== undefined) {
          labels.set(
            player.id,
            `${player.nickname}（${countryShort}·${teamLabel}·${birthYear}）`,
          );
        }
      }
    }
  }

  return labels;
}

export function findDisambiguationCollisions(
  players: readonly Player[],
  index: DatasetIndex,
): readonly DisambiguationCollision[] {
  const labels = buildDisambiguatedLabels(players, index);
  const byNormalizedLabel = new Map<string, { display: string; ids: string[] }>();

  for (const player of players) {
    const display = labels.get(player.id) ?? player.nickname;
    const key = normalizeSearchText(display);
    const entry = byNormalizedLabel.get(key);
    if (entry) {
      entry.ids.push(player.id);
    } else {
      byNormalizedLabel.set(key, { display, ids: [player.id] });
    }
  }

  const collisions: DisambiguationCollision[] = [];
  for (const entry of byNormalizedLabel.values()) {
    if (entry.ids.length > 1) {
      collisions.push({ label: entry.display, playerIds: entry.ids });
    }
  }
  return collisions;
}

export function searchCandidates(
  query: string,
  pool: readonly Player[],
  guessedIds: ReadonlySet<string>,
  labels: ReadonlyMap<string, string>,
  options: SearchCandidatesOptions = {},
): readonly CandidateOption[] {
  const normalizedQuery = normalizeSearchText(query);
  const compactQuery = normalizedQuery.replace(/\s+/g, '');
  if (!normalizedQuery && !options.includeAllWhenEmpty) {
    return [];
  }

  const matches: Array<{
    readonly option: CandidateOption;
    readonly normalizedNickname: string;
    readonly rank: number;
  }> = [];

  for (const player of pool) {
    if (guessedIds.has(player.id)) {
      continue;
    }
    const normalizedNickname = normalizeSearchText(player.nickname);
    const compactNickname = normalizedNickname.replace(/\s+/g, '');
    if (
      normalizedQuery &&
      !normalizedNickname.includes(normalizedQuery) &&
      !compactNickname.includes(compactQuery)
    ) {
      continue;
    }

    let rank = 2;
    if (!normalizedQuery) {
      rank = 2;
    } else if (
      normalizedNickname === normalizedQuery ||
      compactNickname === compactQuery
    ) {
      rank = 0;
    } else if (
      normalizedNickname.startsWith(normalizedQuery) ||
      compactNickname.startsWith(compactQuery)
    ) {
      rank = 1;
    }

    matches.push({
      option: {
        playerId: player.id,
        nickname: player.nickname,
        displayLabel: labels.get(player.id) ?? player.nickname,
      },
      normalizedNickname,
      rank,
    });
  }

  matches.sort((a, b) => {
    if (a.rank !== b.rank) {
      return a.rank - b.rank;
    }
    const nickOrder = a.normalizedNickname.localeCompare(b.normalizedNickname);
    if (nickOrder !== 0) {
      return nickOrder;
    }
    return a.option.displayLabel.localeCompare(b.option.displayLabel);
  });

  return matches.map((item) => item.option);
}
