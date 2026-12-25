import { describe, expect, it } from 'vitest';
import { CS_GUESS_DATASET } from '../../src/games/cs-guess/data';
import { DEFAULT_POOL_CONFIG } from '../../src/games/cs-guess/poolConfig';
import { validateRosterDataset } from '../../src/games/cs-guess/schema';

describe('official singapore-2026 cs-guess roster dataset', () => {
  it('passes full schema, referential integrity, disambiguation, and 5-layer pool bounds', () => {
    const result = validateRosterDataset(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    if (!result.ok) {
      throw new Error(`Official dataset validation failed:\n${result.errors.join('\n')}`);
    }
    expect(result.dataset.meta.dataAsOf).toBe('singapore-2026');
    expect(result.dataset.majors.length).toBe(25);
    expect(result.activePool.qualifyingTeamIds.size).toBe(19);
    expect(result.activePool.topCoachTeamIds.size).toBe(9);
    expect(result.activePool.players.length).toBeGreaterThanOrEqual(220);
    expect(result.activePool.players.length).toBeLessThanOrEqual(235);
    expect(
      result.activePool.players.every((p) => p.majorAppearances >= 1),
    ).toBe(true);
    expect(
      result.activePool.players.filter((p) => p.role === 'Coach').length,
    ).toBeLessThanOrEqual(28);
    expect(result.activePool.layerIds.L4_CNCS.size).toBeGreaterThanOrEqual(25);
    expect([...result.activePool.layerIds.L5_TRIBUTE]).toEqual(['friberg', 'shroud']);
  });

  it('includes expected modern stars, benched/loaned players, legends, CNCS players, and friberg', () => {
    const result = validateRosterDataset(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.activePool.players.map((p) => [p.id, p]));

    // Core stars & factual audits
    expect(byId.get('zywoo')?.majorChampionships).toBe(3);
    expect(byId.get('fallen')?.majorChampionships).toBe(3);
    expect(byId.get('molodoy')?.majorChampionships).toBe(1);
    expect(byId.get('niko')?.majorChampionships).toBe(1);
    expect(byId.get('zonic')?.majorChampionships).toBe(6);
    expect(byId.get('dupreeh')?.isActive).toBe(false);
    expect(byId.get('s1mple')?.role).toBe('AWPer');
    expect(byId.get('cadian')?.role).toBe('AWPer');
    expect(byId.get('coldzera')?.role).toBe('Rifler');
    expect(byId.get('nbk')?.teamId).toBe('phantom-esports');
    expect(byId.get('nicoodoz')?.teamId).toBe('phantom-esports');
    expect(byId.get('ax1le')?.teamId).toBe('1win-team');
    expect(byId.get('fame')?.teamId).toBe('1win-team');
    expect(byId.get('xtqzzz')?.teamHistory).not.toContain('esl-france');

    // Assistant coaches are distinguished from head coaches
    expect(byId.get('sycrone')?.isHeadCoach).toBe(true);
    expect(byId.get('xyp9x')?.isHeadCoach).toBe(false);
    expect(byId.get('zhoking')?.isHeadCoach).toBe(true);
    expect(byId.get('attacker')?.isHeadCoach).toBe(false);

    // Org alias consolidation (Team Envy)
    expect(byId.get('maka')?.teamId).toBe('team-envy');
    expect(byId.get('lucky-french-player')?.teamId).toBe('team-envy');
    expect(byId.get('graviti')?.teamId).toBe('team-envy');

    // Target recognizability coverage across all 5 layers
    const mustInclude = [
      // L1c recent bench & loan buffer
      'skullz',
      'icy',
      'nota',
      'n1ssim',
      'moseyuh',
      'broky',
      // L2b HoF (including uncrowned 3+ HLTV Top 20 GuardiaN & Stewie2K via objective rule)
      'f0rest',
      'get-right',
      'kennys',
      'olofmeister',
      'guardian',
      'stewie2k',
      'taz',
      'dev1ce',
      // L3 modern actual Top-16 regulars (2+ actual Top 16 appearances since 2021)
      'degster',
      'ultimate',
      'osee',
      'hades',
      'nafany',
      'interz',
      'nexa',
      'sdy',
      'ex3rcice',
      'belchonokk',
      'alex666',
      'headtr1ck',
      'jks',
      'saadzin',
      'fl4mus',
      'chelo',
      // L4 CNCS Major players (legends + active LVG/TYLOO/RA + foreign CN-club stars)
      'captainmo',
      'dd',
      'westmelon',
      'z4kr',
      'starry',
      'emiliaqaq',
      'c4llm3su3',
      'zhoking',
      'attacker',
      'bntet',
      'xccurate',
      'kaze',
      // L5 namesake tribute & rare cultural icon
      'friberg',
      'shroud',
    ];
    for (const id of mustInclude) {
      expect(byId.has(id), `Expected "${id}" in active pool`).toBe(true);
    }
    expect(result.activePool.layerIds.L2_HONORS.has('stewie2k')).toBe(true);
    expect(result.activePool.layerIds.L2_HONORS.has('guardian')).toBe(true);
    expect(result.activePool.layerIds.L5_TRIBUTE.has('stewie2k')).toBe(false);
    expect(byId.get('guardian')?.role).toBe('AWPer');
    expect(byId.get('shroud')?.isActive).toBe(false);
    expect(byId.get('dank1ng')?.isActive).toBe(true);
    expect(byId.get('dank1ng')?.rosterRole).toBe('bench');
    expect(byId.get('auman')?.isActive).toBe(true);
  });

  it('excludes obscure pre-2021 veterans, early non-playing coaches, and tail-team coaches', () => {
    const result = validateRosterDataset(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const mustExclude = [
      'chrisj',
      'seized',
      'nico',
      'pashabiceps',
      'zeus',
      'skadoodle',
      'tarik',
      'carn',
      'moman',
      'vuggo',
      'valens',
      'devilwalk',
      'fifflaren',
      'pita',
      'kane',
      'gum',
      'flashie',
      'problem',
      'splawik',
      'sk0r',
      'br0',
      'history',
      'floppy',
      'jottaaa',
      // Excluded by L1a >= 1 career Major floor and L1c recent-K Top-16 window
      'gtw',
      'hen1',
      'nawwk',
      'exit',
      'ztr',
    ];
    for (const id of mustExclude) {
      expect(
        result.activePool.playerIdSet.has(id),
        `Expected "${id}" excluded from active pool`,
      ).toBe(false);
    }
  });
});
