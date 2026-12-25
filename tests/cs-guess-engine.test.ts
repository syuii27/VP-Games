import { describe, expect, it } from 'vitest';
import {
  applyRoundOutcomeToStats,
  buildDatasetIndex,
  buildDisambiguatedLabels,
  calculateAge,
  computeActivePool,
  computeEffectiveRecentCap,
  createEmptyStats,
  evaluateGuess,
  findHighlightRange,
  getWinRate,
  normalizeSearchText,
  parseCalendarDate,
  parseGameStats,
  parseSavedRound,
  restoreSavedRound,
  revealAnswer,
  searchCandidates,
  selectNextTargetId,
  startNewRound,
  STATUS_LABELS,
  submitGuess,
  TEAM_NONE_LABEL,
} from '../src/games/cs-guess/engine';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import { createSampleDataset } from './fixtures/csGuessFixture';

describe('date and age calculation', () => {
  it('validates leap years and calendar dates strictly', () => {
    expect(parseCalendarDate('2000-02-29')).toEqual({ year: 2000, month: 2, day: 29 });
    expect(parseCalendarDate('2021-02-29')).toBeNull();
    expect(parseCalendarDate('2024-13-01')).toBeNull();
    expect(parseCalendarDate('2024-04-31')).toBeNull();
  });

  it('handles Feb 29 birthdays turning older on Mar 1 in non-leap years', () => {
    expect(calculateAge('2000-02-29', '2023-02-28')).toBe(22);
    expect(calculateAge('2000-02-29', '2023-03-01')).toBe(23);
    expect(calculateAge('2000-02-29', '2024-02-28')).toBe(23);
    expect(calculateAge('2000-02-29', '2024-02-29')).toBe(24);
    expect(calculateAge('2000-02-29', '2024-03-01')).toBe(24);
  });
});

describe('5-layer orthogonal pool filtering and parameter reactivity', () => {
  it('applies all 5 orthogonal layers cleanly with default config', () => {
    const dataset = createSampleDataset();
    const pool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);

    // L1a qualifying teams: >= 3 in recent 4 AND >= 1 Stage 2/3 AND operating CS2
    expect(pool.qualifyingTeamIds.has('team-alpha')).toBe(true);
    expect(pool.qualifyingTeamIds.has('team-beta')).toBe(true);
    expect(pool.qualifyingTeamIds.has('team-low-n')).toBe(false);
    expect(pool.qualifyingTeamIds.has('team-stage1-only')).toBe(false);
    expect(pool.qualifyingTeamIds.has('team-stale-k')).toBe(false);
    expect(pool.qualifyingTeamIds.has('team-closed')).toBe(false);

    // L1b top coach teams: >= 2 Stage 3 in recent 4 AND operating CS2
    expect(pool.topCoachTeamIds.has('team-alpha')).toBe(true);
    expect(pool.topCoachTeamIds.has('team-beta')).toBe(false);

    // Layer 1: starters, top head coach, and recent bench/loan buffer
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-niko-ba')).toBe(true);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-coach-ua')).toBe(true);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-niko-dk')).toBe(true);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-bench-za')).toBe(true);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-loan-recent')).toBe(true);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-excluded-bench')).toBe(false);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-excluded-zero-major')).toBe(false);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-excluded-stale-bench')).toBe(false);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-excluded-beta-coach')).toBe(false);
    expect(pool.layerIds.L1_ACTIVE_TIER1.has('p-excluded-asst-coach')).toBe(false);

    // Layer 2: 2021+ honors, uncrowned 3+ HLTV Top 20s, & pre-2021 player champion longevity
    expect(pool.layerIds.L2_HONORS.has('p-awp-ru')).toBe(true);
    expect(pool.layerIds.L2_HONORS.has('p-retired-br')).toBe(true);
    expect(pool.layerIds.L2_HONORS.has('p-free-coach-ca')).toBe(true);
    expect(pool.layerIds.L2_HONORS.has('p-hof-longevity')).toBe(true);
    expect(pool.layerIds.L2_HONORS.has('p-hof-uncrowned')).toBe(true);
    expect(pool.layerIds.L2_HONORS.has('p-excluded-old-coach')).toBe(false);
    expect(pool.layerIds.L2_HONORS.has('p-excluded-old-vet')).toBe(false);

    // Layer 3: modern actual Top-16 regulars (>= 2 Top 16s; CS2 active OR >= 5 career player Majors)
    expect(pool.layerIds.L3_MODERN_REGULARS.has('p-twin-au-1')).toBe(true);
    expect(pool.layerIds.L3_MODERN_REGULARS.has('p-twin-au-2')).toBe(true);
    expect(pool.layerIds.L3_MODERN_REGULARS.has('p-excluded-closed')).toBe(false);

    // Layer 4: CNCS club Major players
    expect(pool.layerIds.L4_CNCS.has('p-vet-cn')).toBe(true);
    expect(pool.layerIds.L4_CNCS.has('p-echo-cn-alpha')).toBe(false);

    // Layer 5: namesake tribute & rare cultural icon strictly friberg & shroud
    expect([...pool.layerIds.L5_TRIBUTE]).toEqual(['friberg', 'shroud']);
    expect(pool.layerIds.L2_HONORS.has('friberg')).toBe(false);
    expect(pool.layerIds.L2_HONORS.has('shroud')).toBe(false);

    // Excluded candidates stay out of active pool
    expect(pool.playerIdSet.has('p-excluded-rookie')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-closed')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-bench')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-zero-major')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-stale-bench')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-old-vet')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-old-coach')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-beta-coach')).toBe(false);
    expect(pool.playerIdSet.has('p-excluded-asst-coach')).toBe(false);
  });

  it('reacts immediately when layer thresholds change', () => {
    const dataset = createSampleDataset();

    // Lowering minRecentTeamMajors to 2 admits team-low-n and its rookie
    const lowerTeamMin = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      minRecentTeamMajors: 2,
    });
    expect(lowerTeamMin.qualifyingTeamIds.has('team-low-n')).toBe(true);
    expect(lowerTeamMin.playerIdSet.has('p-excluded-rookie')).toBe(true);

    // Allowing Stage 1-only teams admits team-stage1-only
    const allowStage1 = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      minRecentStage23ForTeam: 0,
    });
    expect(allowStage1.qualifyingTeamIds.has('team-stage1-only')).toBe(true);

    // Lowering minStarterCareerPlayerMajors to 0 admits 0-Major L1a starters
    const allowZeroMajorStarter = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      minStarterCareerPlayerMajors: 0,
    });
    expect(allowZeroMajorStarter.playerIdSet.has('p-excluded-zero-major')).toBe(true);

    // Lowering benchMinRecentTop16PlayerMajors to 0 admits stale benched players with 2 CS2 Majors
    const allowStaleBench = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      benchMinRecentTop16PlayerMajors: 0,
    });
    expect(allowStaleBench.playerIdSet.has('p-excluded-stale-bench')).toBe(true);

    // Raising hofMinCareerMajorsWithPost2021 to 8 drops p-hof-longevity (7 Majors)
    const stricterHof = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      hofMinCareerMajorsWithPost2021: 8,
    });
    expect(stricterHof.playerIdSet.has('p-hof-longevity')).toBe(false);
    expect(stricterHof.playerIdSet.has('p-retired-br')).toBe(true);

    // Raising vetFallbackCareerPlayerMajors to 8 drops p-twin-au-1 (7 career, 0 CS2) while keeping p-twin-au-2 (2 CS2)
    const stricterVet = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      vetFallbackCareerPlayerMajors: 8,
    });
    expect(stricterVet.playerIdSet.has('p-twin-au-1')).toBe(false);
    expect(stricterVet.playerIdSet.has('p-twin-au-2')).toBe(true);

    // Raising cnMinPlayerMajors to 3 drops p-vet-cn (2 CN Majors)
    const stricterCn = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      cnMinPlayerMajors: 3,
    });
    expect(stricterCn.playerIdSet.has('p-vet-cn')).toBe(false);

    // Lowering vetMinTop16PlayerMajors to 1 admits p-excluded-closed (4 CS2 Majors, 1 Top 16)
    const looserTop16 = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      vetMinTop16PlayerMajors: 1,
    });
    expect(looserTop16.playerIdSet.has('p-excluded-closed')).toBe(true);

    // Raising hofMinTop20Count to 4 drops p-hof-uncrowned (3 Top 20s)
    const stricterTop20 = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      hofMinTop20Count: 4,
    });
    expect(stricterTop20.playerIdSet.has('p-hof-uncrowned')).toBe(false);

    // Clearing featuredPlayerIds drops friberg & shroud
    const noTribute = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      featuredPlayerIds: [],
    });
    expect(noTribute.playerIdSet.has('friberg')).toBe(false);
    expect(noTribute.playerIdSet.has('shroud')).toBe(false);

    // K=0 safely yields zero recent majors (avoids slice(-0) bug)
    const zeroK = computeActivePool(dataset, {
      ...DEFAULT_POOL_CONFIG,
      recentMajorsWindow: 0,
    });
    expect(zeroK.recentMajorIds).toEqual([]);
    expect(zeroK.qualifyingTeamIds.size).toBe(0);
    expect(zeroK.topCoachTeamIds.size).toBe(0);
  });
});

describe('8-column guess evaluation', () => {
  it('evaluates exact match, unidirectional team history, regions, ages, majors, and status', () => {
    const dataset = createSampleDataset();
    const index = buildDatasetIndex(dataset);
    const nikoBa = index.playersById.get('p-niko-ba')!;
    const nikoDk = index.playersById.get('p-niko-dk')!;
    const awpRu = index.playersById.get('p-awp-ru')!;
    const benchZa = index.playersById.get('p-bench-za')!;
    const retiredBr = index.playersById.get('p-retired-br')!;
    const accentIl = index.playersById.get('p-accent-il')!;

    // Guess niko (DK, team-beta) against target NiKo (BA, team-alpha, teamHistory: [team-beta, team-legacy])
    // On 2025-05-01: nikoBa (1997-02-16) = 28, nikoDk (1998-05-14) = 26 -> diff +2 (close, up)
    const forward = evaluateGuess(nikoDk, nikoBa, index, '2025-05-01');
    expect(forward.isCorrect).toBe(false);
    expect(forward.nickname.status).toBe('miss');
    expect(forward.team.status).toBe('close'); // team-beta is in nikoBa.teamHistory
    expect(forward.team.shortValue).toBe('BET');
    expect(forward.country.status).toBe('close'); // DK & BA both in EU
    expect(forward.age).toEqual({ value: 26, status: 'close', direction: 'up' });
    expect(forward.role).toEqual({ value: 'Rifler', status: 'exact' });
    expect(forward.majorChampionships).toEqual({ value: 0, status: 'exact', direction: null });
    expect(forward.majorAppearances).toEqual({ value: 3, status: 'miss', direction: 'up' });
    expect(forward.status).toEqual({ isActive: true, value: STATUS_LABELS.active, status: 'exact' });

    // Reverse direction: guess NiKo (team-alpha) against target niko (team-beta, history: [team-stale])
    // team-alpha is NOT in nikoDk.teamHistory -> team must be miss (unidirectional!)
    const reverse = evaluateGuess(nikoBa, nikoDk, index, '2025-05-01');
    expect(reverse.team.status).toBe('miss');
    expect(reverse.age).toEqual({ value: 28, status: 'close', direction: 'down' });

    // Same current team takes precedence -> exact
    const sameTeam = evaluateGuess(awpRu, nikoBa, index, '2025-05-01');
    expect(sameTeam.team.status).toBe('exact');
    expect(sameTeam.country.status).toBe('miss'); // CIS vs EU
    expect(sameTeam.role.status).toBe('miss'); // AWPer vs Rifler
    expect(sameTeam.majorChampionships).toEqual({ value: 1, status: 'close', direction: 'down' });

    // Both teamless -> exact (green), matching literal attribute equality
    const bothTeamless = evaluateGuess(benchZa, retiredBr, index, '2025-05-01');
    expect(bothTeamless.team).toEqual({
      value: TEAM_NONE_LABEL,
      shortValue: TEAM_NONE_LABEL,
      status: 'exact',
    });
    expect(bothTeamless.status).toEqual({
      isActive: true,
      value: STATUS_LABELS.active,
      status: 'miss',
    });

    // Self-guess on a teamless player -> all 8 columns exact (green)
    const teamlessWin = evaluateGuess(retiredBr, retiredBr, index, '2025-05-01');
    expect(teamlessWin.isCorrect).toBe(true);
    expect(teamlessWin.team.status).toBe('exact');

    // AFRICA_ISRAEL region match (IL & ZA -> close)
    const sameAfricaIsrael = evaluateGuess(accentIl, benchZa, index, '2025-05-01');
    expect(sameAfricaIsrael.country.status).toBe('close');
    expect(sameAfricaIsrael.country.region).toBe('AFRICA_ISRAEL');

    // Exact self guess -> all green except team when teamless; with team -> all 8 exact
    const exactWin = evaluateGuess(nikoBa, nikoBa, index, '2025-05-01');
    expect(exactWin.isCorrect).toBe(true);
    expect(exactWin.nickname.status).toBe('exact');
    expect(exactWin.team.status).toBe('exact');
    expect(exactWin.country.status).toBe('exact');
    expect(exactWin.age.status).toBe('exact');
    expect(exactWin.role.status).toBe('exact');
    expect(exactWin.majorChampionships.status).toBe('exact');
    expect(exactWin.majorAppearances.status).toBe('exact');
    expect(exactWin.status.status).toBe('exact');
  });
});

describe('search normalization and multi-tier disambiguation', () => {
  it('normalizes case and Unicode NFKD diacritics and highlights matching slices', () => {
    expect(normalizeSearchText('Éclair')).toBe('eclair');
    expect(normalizeSearchText('  NiKo ')).toBe('niko');
    expect(findHighlightRange('Éclair（以色列）', 'eclair')).toEqual({
      start: 0,
      end: 6,
    });
    expect(findHighlightRange('e\u0301clair', 'e')).toEqual({
      start: 0,
      end: 2,
    });
    expect(findHighlightRange('NiKo（波黑）', 'ik')).toEqual({
      start: 1,
      end: 3,
    });
    expect(findHighlightRange('f0rest', 'f0 re')).toEqual({
      start: 0,
      end: 4,
    });
    expect(findHighlightRange('SniperX', '')).toBeNull();
    expect(findHighlightRange('SniperX', 'zzz')).toBeNull();
  });

  it('disambiguates by country, then team shortName, then birth year', () => {
    const dataset = createSampleDataset();
    const index = buildDatasetIndex(dataset);
    const pool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);
    const labels = buildDisambiguatedLabels(pool.players, index);

    // Unique nickname
    expect(labels.get('p-awp-ru')).toBe('SniperX');
    // Same nickname across countries
    expect(labels.get('p-niko-ba')).toBe('NiKo（波黑）');
    expect(labels.get('p-niko-dk')).toBe('niko（丹麦）');
    // Same nickname & country, different teams
    expect(labels.get('p-vet-cn')).toBe('Echo（中国大陆·LWN）');
    expect(labels.get('p-echo-cn-alpha')).toBe('Echo（中国大陆·ALP）');
    // Same nickname & country, both teamless -> birth year
    expect(labels.get('p-twin-au-1')).toBe('Spark（澳大利亚·1994）');
    expect(labels.get('p-twin-au-2')).toBe('Spark（澳大利亚·1999）');
  });

  it('searches only active unguessed candidates with diacritic-insensitive matching', () => {
    const dataset = createSampleDataset();
    const index = buildDatasetIndex(dataset);
    const pool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);
    const labels = buildDisambiguatedLabels(pool.players, index);

    // Diacritic-insensitive search
    const eclairResults = searchCandidates('eclair', pool.players, new Set(), labels);
    expect(eclairResults.map((c) => c.playerId)).toEqual(['p-accent-il']);

    // Already-guessed player is filtered out
    const nikoFiltered = searchCandidates(
      'niko',
      pool.players,
      new Set(['p-niko-ba']),
      labels,
    );
    expect(nikoFiltered.map((c) => c.displayLabel)).toEqual(['niko（丹麦）']);

    // Excluded player never appears in active pool search
    const excluded = searchCandidates('RookieMN', pool.players, new Set(), labels);
    expect(excluded).toEqual([]);
  });
});

describe('round lifecycle, anti-repeat, stats, and save restoration', () => {
  it('caps anti-repeat queue at min(configuredCap, activePoolSize - 1) without deadlocking', () => {
    expect(computeEffectiveRecentCap(20, 5)).toBe(4);
    expect(computeEffectiveRecentCap(20, 1)).toBe(0);

    const tinyPool = ['a', 'b', 'c'];
    const target = selectNextTargetId(tinyPool, ['a', 'b', 'c'], 20, () => 0);
    // effectiveCap = 2 -> blocks last 2 ('b', 'c'), leaves 'a'
    expect(target).toBe('a');
  });

  it('plays a round to win, rejects duplicates and out-of-pool guesses, and updates stats', () => {
    const dataset = createSampleDataset();
    const pool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);
    const now = new Date(2025, 4, 1); // local 2025-05-01
    const { round: initial, saved } = startNewRound(
      dataset,
      [],
      now,
      () => 0, // picks first player in active pool: p-niko-ba
      DEFAULT_POOL_CONFIG,
    );
    expect(initial.targetId).toBe('p-niko-ba');
    expect(initial.startDate).toBe('2025-05-01');
    expect(saved.dataAsOf).toBe('austin-2025');

    // Out-of-pool guess rejected
    const outOfPool = submitGuess(initial, 'p-excluded-rookie', dataset, DEFAULT_POOL_CONFIG);
    expect(outOfPool.ok).toBe(false);
    if (!outOfPool.ok) {
      expect(outOfPool.error).toBe('not-in-pool');
    }

    // Valid wrong guess
    const g1 = submitGuess(initial, 'p-niko-dk', dataset, DEFAULT_POOL_CONFIG);
    expect(g1.ok).toBe(true);
    if (!g1.ok) return;
    expect(g1.round.outcome).toBe('playing');
    expect(g1.saved?.guessIds).toEqual(['p-niko-dk']);

    // Duplicate guess rejected
    const dup = submitGuess(g1.round, 'p-niko-dk', dataset, DEFAULT_POOL_CONFIG);
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.error).toBe('duplicate-guess');
    }

    // Winning guess on step 2
    const g2 = submitGuess(g1.round, 'p-niko-ba', dataset, DEFAULT_POOL_CONFIG);
    expect(g2.ok).toBe(true);
    if (!g2.ok) return;
    expect(g2.round.outcome).toBe('won');
    expect(g2.saved).toBeNull(); // completed game clears unfinished save
    expect(g2.round.targetSummary?.playerId).toBe('p-niko-ba');

    // Post-finish guess rejected
    const afterWin = submitGuess(g2.round, 'p-awp-ru', dataset, DEFAULT_POOL_CONFIG);
    expect(afterWin.ok).toBe(false);
    if (!afterWin.ok) {
      expect(afterWin.error).toBe('round-finished');
    }

    const statsAfterWin = applyRoundOutcomeToStats(
      createEmptyStats(),
      'won',
      g2.round.guessIds.length,
      g2.round.targetId,
      pool.players.length,
      DEFAULT_POOL_CONFIG.recentHistoryCap,
    );
    expect(statsAfterWin.gamesPlayed).toBe(1);
    expect(statsAfterWin.gamesWon).toBe(1);
    expect(statsAfterWin.currentStreak).toBe(1);
    expect(statsAfterWin.maxStreak).toBe(1);
    expect(statsAfterWin.guessDistribution).toEqual([0, 1, 0, 0, 0, 0, 0, 0]);
    expect(statsAfterWin.recentTargetIds).toEqual(['p-niko-ba']);
    expect(getWinRate(statsAfterWin)).toBe(1);
  });

  it('handles 8-guess loss and revealAnswer with full target summary and streak reset', () => {
    const dataset = createSampleDataset();
    const pool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);
    const now = new Date(2025, 4, 1);
    const { round: initial } = startNewRound(dataset, [], now, () => 0, DEFAULT_POOL_CONFIG);

    // Reveal mid-game
    const revealed = revealAnswer(initial, dataset);
    expect(revealed.outcome).toBe('revealed');
    expect(revealed.targetSummary?.nickname).toBe('NiKo');
    expect(revealed.targetSummary?.age).toBe(28);

    // Apply win then reveal loss -> streak resets, maxStreak kept
    let stats = applyRoundOutcomeToStats(
      createEmptyStats(),
      'won',
      1,
      'p-niko-ba',
      pool.players.length,
    );
    stats = applyRoundOutcomeToStats(
      stats,
      'revealed',
      0,
      'p-awp-ru',
      pool.players.length,
    );
    expect(stats.gamesPlayed).toBe(2);
    expect(stats.gamesWon).toBe(1);
    expect(stats.currentStreak).toBe(0);
    expect(stats.maxStreak).toBe(1);

    // 8 wrong guesses -> lost
    let current = initial;
    const wrongIds = pool.playerIds.filter((id) => id !== current.targetId).slice(0, 8);
    expect(wrongIds.length).toBe(8);
    for (const id of wrongIds) {
      const res = submitGuess(current, id, dataset, DEFAULT_POOL_CONFIG);
      expect(res.ok).toBe(true);
      if (res.ok) {
        current = res.round;
      }
    }
    expect(current.outcome).toBe('lost');
    expect(current.targetSummary?.playerId).toBe(initial.targetId);
  });

  it('restores valid saves with locked startDate and discards stale or invalid saves', () => {
    const dataset = createSampleDataset();

    // Locked startDate = 2023-02-28 (before leap-day player's Mar 1 birthday -> age 22, not 23)
    const restored = restoreSavedRound(
      {
        targetId: 'p-niko-ba',
        guessIds: ['p-awp-ru'],
        startDate: '2023-02-28',
        dataAsOf: 'austin-2025',
      },
      dataset,
      DEFAULT_POOL_CONFIG,
    );
    expect(restored).not.toBeNull();
    expect(restored?.rows[0]?.age.value).toBe(22);

    // Mismatched dataAsOf -> discarded
    expect(
      restoreSavedRound(
        {
          targetId: 'p-niko-ba',
          guessIds: [],
          startDate: '2025-05-01',
          dataAsOf: 'copenhagen-2024',
        },
        dataset,
      ),
    ).toBeNull();

    // Target no longer in active pool -> discarded
    expect(
      restoreSavedRound(
        {
          targetId: 'p-excluded-rookie',
          guessIds: [],
          startDate: '2025-05-01',
          dataAsOf: 'shanghai-2024',
        },
        dataset,
      ),
    ).toBeNull();

    // Runtime storage parsers accept valid payloads and reject malformed ones
    expect(
      parseSavedRound({
        targetId: 'p-niko-ba',
        guessIds: ['p-niko-dk'],
        startDate: '2025-05-01',
        dataAsOf: 'austin-2025',
      }),
    ).not.toBeNull();
    expect(parseSavedRound({ targetId: '' })).toBeNull();

    expect(parseGameStats(createEmptyStats())).toEqual(createEmptyStats());
    expect(
      parseGameStats({
        ...createEmptyStats(),
        gamesPlayed: 1,
        gamesWon: 2, // impossible: won > played
      }),
    ).toBeNull();
    expect(
      parseGameStats({
        ...createEmptyStats(),
        gamesPlayed: 2,
        gamesWon: 1,
        guessDistribution: [0, 0, 0, 0, 0, 0, 0, 0], // sum !== gamesWon
      }),
    ).toBeNull();
    // startDate preceding target birthDate -> discarded
    expect(
      restoreSavedRound(
        {
          targetId: 'p-niko-ba',
          guessIds: [],
          startDate: '1990-01-01',
          dataAsOf: 'austin-2025',
        },
        dataset,
      ),
    ).toBeNull();
  });
});
