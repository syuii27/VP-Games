import type { PoolConfig } from '../poolConfig';
import type { Country, MajorRecord, Player, RosterDataset, Team } from '../schema';

export type PoolLayerId =
  | 'L1_ACTIVE_TIER1'
  | 'L2_HONORS'
  | 'L3_MODERN_REGULARS'
  | 'L4_CNCS'
  | 'L5_TRIBUTE';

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
  readonly layerIds: Readonly<Record<PoolLayerId, ReadonlySet<string>>>;
  readonly matchedLayersByPlayerId: ReadonlyMap<string, readonly PoolLayerId[]>;
  readonly qualifyingTeamIds: ReadonlySet<string>;
  readonly topCoachTeamIds: ReadonlySet<string>;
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

function countUniqueInSet(
  values: readonly string[],
  allowed: ReadonlySet<string>,
): number {
  const seen = new Set<string>();
  let count = 0;
  for (const value of values) {
    if (allowed.has(value) && !seen.has(value)) {
      seen.add(value);
      count += 1;
    }
  }
  return count;
}

function createEmptyLayerIds(): Record<PoolLayerId, Set<string>> {
  return {
    L1_ACTIVE_TIER1: new Set(),
    L2_HONORS: new Set(),
    L3_MODERN_REGULARS: new Set(),
    L4_CNCS: new Set(),
    L5_TRIBUTE: new Set(),
  };
}

export function computeActivePool(
  dataset: RosterDataset,
  config: PoolConfig,
): ActivePoolResult {
  const startIndex = dataset.majors.findIndex(
    (major) => major.id === config.poolStartMajorId,
  );
  const cs2StartIndex = dataset.majors.findIndex(
    (major) => major.id === config.cs2StartMajorId,
  );
  const asOfIndex = dataset.majors.findIndex(
    (major) => major.id === dataset.meta.dataAsOf,
  );

  if (
    startIndex === -1 ||
    cs2StartIndex === -1 ||
    asOfIndex === -1 ||
    startIndex > asOfIndex ||
    cs2StartIndex < startIndex ||
    cs2StartIndex > asOfIndex
  ) {
    return {
      players: [],
      playerIds: [],
      playerIdSet: new Set(),
      layerIds: createEmptyLayerIds(),
      matchedLayersByPlayerId: new Map(),
      qualifyingTeamIds: new Set(),
      topCoachTeamIds: new Set(),
      recentMajorIds: [],
    };
  }

  const poolStartYear = dataset.majors[startIndex]!.year;
  const majorsUpToAsOf = dataset.majors.slice(0, asOfIndex + 1);
  const majorsSinceStartSet = new Set(
    dataset.majors.slice(startIndex, asOfIndex + 1).map((major) => major.id),
  );
  const cs2MajorSet = new Set(
    dataset.majors.slice(cs2StartIndex, asOfIndex + 1).map((major) => major.id),
  );
  const recentMajorIds =
    config.recentMajorsWindow <= 0
      ? []
      : majorsUpToAsOf
          .slice(-config.recentMajorsWindow)
          .map((major) => major.id);
  const recentMajorSet = new Set(recentMajorIds);
  const featuredPlayerIdSet = new Set(config.featuredPlayerIds);

  const qualifyingTeamIds = new Set<string>();
  const topCoachTeamIds = new Set<string>();

  for (const team of dataset.teams) {
    if (!team.isOperatingCs2) {
      continue;
    }
    const recentCount = countUniqueInSet(team.majorsSince2021, recentMajorSet);
    const recentStage23Count = countUniqueInSet(
      team.stage23MajorsSince2021,
      recentMajorSet,
    );
    const recentStage3Count = countUniqueInSet(
      team.stage3MajorsSince2021,
      recentMajorSet,
    );

    if (
      recentCount >= config.minRecentTeamMajors &&
      recentStage23Count >= config.minRecentStage23ForTeam
    ) {
      qualifyingTeamIds.add(team.id);
    }
    if (recentStage3Count >= config.minRecentStage3ForCoach) {
      topCoachTeamIds.add(team.id);
    }
  }

  const layerIds = createEmptyLayerIds();
  const matchedLayersByPlayerId = new Map<string, readonly PoolLayerId[]>();
  const players: Player[] = [];
  const playerIds: string[] = [];
  const playerIdSet = new Set<string>();

  for (const player of dataset.players) {
    const post2021Count = countUniqueInSet(
      player.majorsSince2021,
      majorsSinceStartSet,
    );
    const playerPost2021Count = countUniqueInSet(
      player.playerMajorsSince2021,
      majorsSinceStartSet,
    );
    const top16PlayerPost2021Count = countUniqueInSet(
      player.top16PlayerMajorsSince2021,
      majorsSinceStartSet,
    );
    const cs2PlayerCount = countUniqueInSet(
      player.playerMajorsSince2021,
      cs2MajorSet,
    );
    const recentTop16PlayerCount = countUniqueInSet(
      player.top16PlayerMajorsSince2021,
      recentMajorSet,
    );

    // Layer 1: Active Tier-1 Ecosystem (1a starters + 1b top head coaches + 1c recent bench/loan buffer)
    const inL1a =
      player.isActive &&
      (player.rosterRole === 'starter' || player.rosterRole === 'loan') &&
      player.teamId !== null &&
      qualifyingTeamIds.has(player.teamId) &&
      player.playerMajorAppearances >= config.minStarterCareerPlayerMajors;
    const inL1b =
      player.isActive &&
      player.rosterRole === 'coach' &&
      player.isHeadCoach &&
      player.teamId !== null &&
      topCoachTeamIds.has(player.teamId);
    const inL1c =
      player.isActive &&
      (player.rosterRole === 'bench' || player.rosterRole === 'loan') &&
      player.role !== 'Coach' &&
      cs2PlayerCount >= config.benchMinCs2PlayerMajors &&
      recentTop16PlayerCount >= config.benchMinRecentTop16PlayerMajors;

    // Layer 2: Honors & Hall of Fame (2a modern 2021+ honors + 2b 3+ HLTV Top 20s or post-2021 champion longevity)
    const inL2a =
      player.majorChampionshipIds.some((mid) => majorsSinceStartSet.has(mid)) ||
      player.hltvTop20Years.some((year) => year >= poolStartYear);
    const inL2b =
      player.hltvTop20Years.length >= config.hofMinTop20Count ||
      (player.playerMajorChampionships >= 1 &&
        post2021Count >= 1 &&
        player.majorAppearances >= config.hofMinCareerMajorsWithPost2021);

    // Layer 3: Modern Top-16 Regulars (post-2021 players reaching actual Top 16 at least vetMinTop16PlayerMajors times)
    const inL3 =
      playerPost2021Count >= config.vetMinPost2021PlayerMajors &&
      top16PlayerPost2021Count >= config.vetMinTop16PlayerMajors &&
      (cs2PlayerCount >= config.vetMinCs2PlayerMajors ||
        player.playerMajorAppearances >= config.vetFallbackCareerPlayerMajors);

    // Layer 4: CNCS Major Players (played >= 1 Valve Major as player for a Chinese club)
    const inL4 = player.cnMajorPlayerAppearances >= config.cnMinPlayerMajors;

    // Layer 5: Explicit Namesake Tribute & Cultural Icons (strictly friberg & shroud by default)
    const inL5 = featuredPlayerIdSet.has(player.id);

    const matched: PoolLayerId[] = [];
    if (inL1a || inL1b || inL1c) {
      matched.push('L1_ACTIVE_TIER1');
      layerIds.L1_ACTIVE_TIER1.add(player.id);
    }
    if (inL2a || inL2b) {
      matched.push('L2_HONORS');
      layerIds.L2_HONORS.add(player.id);
    }
    if (inL3) {
      matched.push('L3_MODERN_REGULARS');
      layerIds.L3_MODERN_REGULARS.add(player.id);
    }
    if (inL4) {
      matched.push('L4_CNCS');
      layerIds.L4_CNCS.add(player.id);
    }
    if (inL5) {
      matched.push('L5_TRIBUTE');
      layerIds.L5_TRIBUTE.add(player.id);
    }

    if (matched.length > 0) {
      matchedLayersByPlayerId.set(player.id, matched);
      players.push(player);
      playerIds.push(player.id);
      playerIdSet.add(player.id);
    }
  }

  return {
    players,
    playerIds,
    playerIdSet,
    layerIds,
    matchedLayersByPlayerId,
    qualifyingTeamIds,
    topCoachTeamIds,
    recentMajorIds,
  };
}
