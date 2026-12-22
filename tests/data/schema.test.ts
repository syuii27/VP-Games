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

  it('rejects invalid calendar dates and cross-field player invariants', () => {
    const badLeapDate = createSampleDataset();
    badLeapDate.players[0]!.birthDate = '2021-02-29';
    expect(validateRosterDataset(badLeapDate).ok).toBe(false);

    const tooManyTrophies = createSampleDataset();
    tooManyTrophies.players[0]!.majorChampionships = 99;
    expect(validateRosterDataset(tooManyTrophies).ok).toBe(false);

    const retiredWithTeam = createSampleDataset();
    retiredWithTeam.players[6]!.teamId = 'team-alpha';
    expect(validateRosterDataset(retiredWithTeam).ok).toBe(false);

    const benchWithTeam = createSampleDataset();
    benchWithTeam.players[5]!.teamId = 'team-alpha';
    expect(validateRosterDataset(benchWithTeam).ok).toBe(false);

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

  it('rejects non-ascending majors, unknown dataAsOf, and out-of-window team majors', () => {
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
      teamId: null,
      teamHistory: ['team-legacy'],
      majorChampionships: 0,
      majorAppearances: 6,
      isActive: false,
      hasHltvTop20: false,
    });
    const result = validateRosterDataset(dataset);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((e) => e.includes('disambiguation: collision'))).toBe(true);
    }
  });

  it('rejects empty or undersized active pool configurations', () => {
    const dataset = createSampleDataset();
    const emptyPoolResult = validateRosterDataset(dataset, {
      ...DEFAULT_POOL_CONFIG,
      minTeamMajorsSince2021: 99,
      minCareerMajorsForLegends: 99,
    });
    // Still has trophy winners / HLTV top 20 unless cleared; test truly empty pool:
    const noLegends = createSampleDataset();
    for (const p of noLegends.players) {
      p.majorChampionships = 0;
      p.hasHltvTop20 = false;
      p.majorAppearances = 0;
    }
    const trulyEmpty = validateRosterDataset(noLegends, {
      ...DEFAULT_POOL_CONFIG,
      minTeamMajorsSince2021: 99,
    });
    expect(trulyEmpty.ok).toBe(false);
    if (!trulyEmpty.ok) {
      expect(trulyEmpty.errors.some((e) => e.includes('empty pool'))).toBe(true);
    }

    expect(emptyPoolResult.ok).toBe(false);
    if (!emptyPoolResult.ok) {
      expect(emptyPoolResult.errors.some((e) => e.includes('below minimum'))).toBe(true);
    }
  });
});
