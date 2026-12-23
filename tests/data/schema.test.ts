import { describe, expect, it } from 'vitest';
import { DEFAULT_POOL_CONFIG } from '../../src/games/cs-guess/poolConfig';
import { validateRosterDataset } from '../../src/games/cs-guess/schema';
import { createSampleDataset } from '../fixtures/csGuessFixture';

describe('cs-guess dataset schema and integrity validation', () => {
  it('accepts a valid dataset and computes active pool meeting minimum size', () => {
    const result = validateRosterDataset(createSampleDataset(), DEFAULT_POOL_CONFIG);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.activePool.players.length).toBeGreaterThanOrEqual(
        DEFAULT_POOL_CONFIG.minActivePoolSize,
      );
      expect(result.activePool.playerIdSet.has('p-excluded-rookie')).toBe(false);
      expect(result.activePool.playerIdSet.has('p-excluded-old-vet')).toBe(false);
    }
  });

  it('rejects missing required fields and invalid enums', () => {
    const missingField = createSampleDataset() as unknown as Record<string, unknown>;
    delete missingField.meta;
    expect(validateRosterDataset(missingField).ok).toBe(false);

    const badRole = createSampleDataset();
    (badRole.players[0] as unknown as Record<string, unknown>).role = 'IGL';
    const roleResult = validateRosterDataset(badRole);
    expect(roleResult.ok).toBe(false);

    const badRegion = createSampleDataset();
    (badRegion.countries[0] as unknown as Record<string, unknown>).region = 'ANTARCTICA';
    expect(validateRosterDataset(badRegion).ok).toBe(false);
  });

  it('rejects invalid calendar dates and cross-field player/team invariants', () => {
    const badLeapDate = createSampleDataset();
    badLeapDate.players[0]!.birthDate = '2021-02-29';
    expect(validateRosterDataset(badLeapDate).ok).toBe(false);

    const tooManyTrophies = createSampleDataset();
    tooManyTrophies.players[0]!.majorChampionships = 99;
    expect(validateRosterDataset(tooManyTrophies).ok).toBe(false);

    const trophyIdMismatch = createSampleDataset();
    trophyIdMismatch.players[1]!.majorChampionshipIds = [];
    expect(validateRosterDataset(trophyIdMismatch).ok).toBe(false);

    const top16NotInPlayerMajors = createSampleDataset();
    top16NotInPlayerMajors.players[3]!.top16PlayerMajorsSince2021 = ['austin-2025'];
    expect(validateRosterDataset(top16NotInPlayerMajors).ok).toBe(false);

    const cnExceedsPlayerApps = createSampleDataset();
    cnExceedsPlayerApps.players[7]!.cnMajorPlayerAppearances = 99;
    expect(validateRosterDataset(cnExceedsPlayerApps).ok).toBe(false);

    const unsortedTop20 = createSampleDataset();
    unsortedTop20.players[0]!.hltvTop20Years = [2024, 2021];
    expect(validateRosterDataset(unsortedTop20).ok).toBe(false);

    const teamStage3NotInStage23 = createSampleDataset();
    teamStage3NotInStage23.teams[1]!.stage3MajorsSince2021 = ['paris-2023'];
    expect(validateRosterDataset(teamStage3NotInStage23).ok).toBe(false);

    const duplicateHeadCoach = createSampleDataset();
    duplicateHeadCoach.players[21]!.isHeadCoach = true;
    const dupHeadRes = validateRosterDataset(duplicateHeadCoach);
    expect(dupHeadRes.ok).toBe(false);
    if (!dupHeadRes.ok) {
      expect(dupHeadRes.errors.some((e) => e.includes('duplicate head coach'))).toBe(true);
    }

    const retiredWithTeam = createSampleDataset();
    retiredWithTeam.players[6]!.teamId = 'team-alpha';
    expect(validateRosterDataset(retiredWithTeam).ok).toBe(false);

    const benchWithTeam = createSampleDataset();
    benchWithTeam.players[5]!.teamId = 'team-alpha';
    expect(validateRosterDataset(benchWithTeam).ok).toBe(false);

    const loanWithoutTeam = createSampleDataset();
    loanWithoutTeam.players[12]!.teamId = null;
    expect(validateRosterDataset(loanWithoutTeam).ok).toBe(false);

    const historyContainsCurrentTeam = createSampleDataset();
    historyContainsCurrentTeam.players[0]!.teamHistory.push('team-alpha');
    expect(validateRosterDataset(historyContainsCurrentTeam).ok).toBe(false);
  });

  it('rejects unregistered country codes and dangling team references', () => {
    const badCountry = createSampleDataset();
    badCountry.players[0]!.nationality = 'XX';
    const countryResult = validateRosterDataset(badCountry);
    expect(countryResult.ok).toBe(false);
    if (!countryResult.ok) {
      expect(countryResult.errors.some((e) => e.includes('unregistered country code'))).toBe(
        true,
      );
    }

    const badTeam = createSampleDataset();
    badTeam.players[0]!.teamId = 'nonexistent-team';
    const teamResult = validateRosterDataset(badTeam);
    expect(teamResult.ok).toBe(false);
    if (!teamResult.ok) {
      expect(teamResult.errors.some((e) => e.includes('unknown team id'))).toBe(true);
    }

    const badHistory = createSampleDataset();
    badHistory.players[0]!.teamHistory.push('nonexistent-history-team');
    expect(validateRosterDataset(badHistory).ok).toBe(false);
  });

  it('rejects non-ascending majors, unknown dataAsOf, and out-of-window team/player majors', () => {
    const unsortedMajors = createSampleDataset();
    const swapped = unsortedMajors.majors[1]!;
    unsortedMajors.majors[1] = unsortedMajors.majors[2]!;
    unsortedMajors.majors[2] = swapped;
    expect(validateRosterDataset(unsortedMajors).ok).toBe(false);

    const unknownAsOf = createSampleDataset();
    unknownAsOf.meta.dataAsOf = 'unknown-2099';
    expect(validateRosterDataset(unknownAsOf).ok).toBe(false);

    const pre2021Major = createSampleDataset();
    pre2021Major.teams[0]!.majorsSince2021.push('katowice-2019');
    expect(validateRosterDataset(pre2021Major).ok).toBe(false);

    const pre2021PlayerMajor = createSampleDataset();
    pre2021PlayerMajor.players[0]!.majorsSince2021.push('katowice-2019');
    expect(validateRosterDataset(pre2021PlayerMajor).ok).toBe(false);
  });

  it('rejects unresolvable disambiguation collisions', () => {
    const dataset = createSampleDataset();
    dataset.players.push({
      id: 'p-twin-au-collision',
      nickname: 'Spark',
      nationality: 'AU',
      birthDate: '1994-11-30', // same nickname, same country, both teamless, same birth year 1994
      role: 'Rifler',
      rosterRole: null,
      isHeadCoach: false,
      teamId: null,
      teamHistory: ['team-legacy'],
      majorChampionships: 0,
      majorChampionshipIds: [],
      playerMajorChampionships: 0,
      majorAppearances: 6,
      playerMajorAppearances: 6,
      majorsSince2021: ['stockholm-2021', 'antwerp-2022', 'paris-2023'],
      playerMajorsSince2021: ['stockholm-2021', 'antwerp-2022', 'paris-2023'],
      top16PlayerMajorsSince2021: ['antwerp-2022', 'paris-2023'],
      cnMajorPlayerAppearances: 0,
      isActive: false,
      hltvTop20Years: [],
    });
    const result = validateRosterDataset(dataset);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('disambiguation: collision'))).toBe(true);
    }
  });

  it('rejects empty or undersized active pool configurations', () => {
    const dataset = createSampleDataset();
    const undersizedResult = validateRosterDataset(dataset, {
      ...DEFAULT_POOL_CONFIG,
      minRecentTeamMajors: 99,
      minRecentStage3ForCoach: 99,
      benchMinCs2PlayerMajors: 99,
      hofMinTop20Count: 99,
      hofMinCareerMajorsWithPost2021: 99,
      vetMinPost2021PlayerMajors: 99,
      cnMinPlayerMajors: 99,
      featuredPlayerIds: [],
    });
    expect(undersizedResult.ok).toBe(false);
    if (!undersizedResult.ok) {
      expect(undersizedResult.errors.some((e) => e.includes('below minimum'))).toBe(true);
    }

    const noHonors = createSampleDataset();
    for (const p of noHonors.players) {
      p.majorChampionships = 0;
      p.majorChampionshipIds = [];
      p.playerMajorChampionships = 0;
      p.hltvTop20Years = [];
      p.cnMajorPlayerAppearances = 0;
    }
    const trulyEmpty = validateRosterDataset(noHonors, {
      ...DEFAULT_POOL_CONFIG,
      minRecentTeamMajors: 99,
      minRecentStage3ForCoach: 99,
      benchMinCs2PlayerMajors: 99,
      vetMinPost2021PlayerMajors: 99,
      cnMinPlayerMajors: 99,
      featuredPlayerIds: [],
    });
    expect(trulyEmpty.ok).toBe(false);
    if (!trulyEmpty.ok) {
      expect(trulyEmpty.errors.some((e) => e.includes('empty pool'))).toBe(true);
    }
  });
});
