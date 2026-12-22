import type { PoolConfig } from '../poolConfig';
import type { Country, MajorRecord, Player, RosterDataset, Team } from '../schema';

export interface DatasetIndex {
  readonly majorsById: ReadonlyMap<string, MajorRecord>;
  readonly countriesByCode: ReadonlyMap<string, Country>;
  readonly teamsById: ReadonlyMap<string, Team>;
  readonly playersById: ReadonlyMap<string, Player>;
}

export interface ActivePoolResult {
  readonly players: readonly Player[];
  readonly playerIds: readonly string[];
  readonly playerIdSet: ReadonlySet<string>;
  readonly subpool1Ids: ReadonlySet<string>;
  readonly subpool2Ids: ReadonlySet<string>;
  readonly qualifyingTeamIds: ReadonlySet<string>;
  readonly recentMajorIds: readonly string[];
}

export function buildDatasetIndex(dataset: RosterDataset): DatasetIndex {
  const majorsById = new Map<string, MajorRecord>();
  for (const major of dataset.majors) {
    majorsById.set(major.id, major);
  }

  const countriesByCode = new Map<string, Country>();
  for (const country of dataset.countries) {
    countriesByCode.set(country.code, country);
  }

  const teamsById = new Map<string, Team>();
  for (const team of dataset.teams) {
    teamsById.set(team.id, team);
  }

  const playersById = new Map<string, Player>();
  for (const player of dataset.players) {
    playersById.set(player.id, player);
  }

  return {
    majorsById,
    countriesByCode,
    teamsById,
    playersById,
  };
}

export function computeEffectiveRecentCap(
  configuredCap: number,
  activePoolSize: number,
): number {
  if (activePoolSize <= 1 || configuredCap <= 0) {
    return 0;
  }
  return Math.min(configuredCap, activePoolSize - 1);
}

export function computeActivePool(
  dataset: RosterDataset,
  config: PoolConfig,
): ActivePoolResult {
  const startIndex = dataset.majors.findIndex(
    (major) => major.id === config.poolStartMajorId,
  );
  const asOfIndex = dataset.majors.findIndex(
    (major) => major.id === dataset.meta.dataAsOf,
  );

  if (startIndex === -1 || asOfIndex === -1 || startIndex > asOfIndex) {
    return {
      players: [],
      playerIds: [],
      playerIdSet: new Set(),
      subpool1Ids: new Set(),
      subpool2Ids: new Set(),
      qualifyingTeamIds: new Set(),
      recentMajorIds: [],
    };
  }

  const majorsUpToAsOf = dataset.majors.slice(0, asOfIndex + 1);
  const majorsSinceStartSet = new Set(
    dataset.majors.slice(startIndex, asOfIndex + 1).map((major) => major.id),
  );
  const recentMajorIds =
    config.recentMajorsWindow <= 0
      ? []
      : majorsUpToAsOf
          .slice(-config.recentMajorsWindow)
          .map((major) => major.id);
  const recentMajorSet = new Set(recentMajorIds);

  const qualifyingTeamIds = new Set<string>();
  for (const team of dataset.teams) {
    if (!team.isOperatingCs2) {
      continue;
    }
    let countSinceStart = 0;
    let hasRecentAppearance = false;
    const seenMajorIds = new Set<string>();
    for (const majorId of team.majorsSince2021) {
      if (seenMajorIds.has(majorId)) {
        continue;
      }
      seenMajorIds.add(majorId);
      if (majorsSinceStartSet.has(majorId)) {
        countSinceStart += 1;
      }
      if (recentMajorSet.has(majorId)) {
        hasRecentAppearance = true;
      }
    }
    if (countSinceStart >= config.minTeamMajorsSince2021 && hasRecentAppearance) {
      qualifyingTeamIds.add(team.id);
    }
  }

  const subpool1Ids = new Set<string>();
  const subpool2Ids = new Set<string>();
  const players: Player[] = [];
  const playerIds: string[] = [];
  const playerIdSet = new Set<string>();

  for (const player of dataset.players) {
    const inSubpool1 =
      player.isActive &&
      player.teamId !== null &&
      qualifyingTeamIds.has(player.teamId) &&
      (player.rosterRole === 'starter' || player.rosterRole === 'coach');

    if (inSubpool1) {
      subpool1Ids.add(player.id);
      players.push(player);
      playerIds.push(player.id);
      playerIdSet.add(player.id);
      continue;
    }

    const inSubpool2 =
      player.majorChampionships >= 1 ||
      player.hasHltvTop20 ||
      player.majorAppearances >= config.minCareerMajorsForLegends;

    if (inSubpool2) {
      subpool2Ids.add(player.id);
      players.push(player);
      playerIds.push(player.id);
      playerIdSet.add(player.id);
    }
  }

  return {
    players,
    playerIds,
    playerIdSet,
    subpool1Ids,
    subpool2Ids,
    qualifyingTeamIds,
    recentMajorIds,
  };
}
