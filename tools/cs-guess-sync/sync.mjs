import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchLiquipediaPages, resolveLiquipediaRedirects } from './api.mjs';
import { parsePlayerPage, parseTeamPage } from './parsers.mjs';
import {
  extractMajorTop16Subpage,
  parseHltvTop20Entries,
  parseMajorInfobox,
  parseMajorParticipants,
  parseMajorTop16Teams,
} from './wikitext.mjs';

const ROOT = process.cwd();
const CONFIG_DIR = resolve(ROOT, 'tools', 'cs-guess-sync', 'config');
const DATA_DIR = resolve(ROOT, 'src', 'games', 'cs-guess', 'data');

// Default 5-layer thresholds mirrored from src/games/cs-guess/poolConfig.ts
const POOL_START_MAJOR_ID = 'stockholm-2021';
const CS2_START_MAJOR_ID = 'copenhagen-2024';
const RECENT_MAJORS_WINDOW = 4;
const MIN_RECENT_TEAM_MAJORS = 3;
const MIN_RECENT_STAGE23_FOR_TEAM = 1;
const MIN_STARTER_CAREER_PLAYER_MAJORS = 1;
const MIN_RECENT_STAGE3_FOR_COACH = 2;
const BENCH_MIN_CS2_PLAYER_MAJORS = 2;
const BENCH_MIN_RECENT_TOP16_PLAYER_MAJORS = 1;
const HOF_MIN_TOP20_COUNT = 3;
const HOF_MIN_CAREER_MAJORS_WITH_POST2021 = 7;
const VET_MIN_POST2021_PLAYER_MAJORS = 3;
const VET_MIN_TOP16_PLAYER_MAJORS = 2;
const VET_MIN_CS2_PLAYER_MAJORS = 1;
const VET_FALLBACK_CAREER_PLAYER_MAJORS = 5;
const CN_MIN_PLAYER_MAJORS = 1;
const FEATURED_PLAYER_IDS = new Set(['friberg', 'shroud']);

// Common Liquipedia {{TeamOpponent}} short template codes used on Major stage subpages
const LIQUIPEDIA_TEAM_TEMPLATE_CODES = {
  vit: 'team-vitality',
  tl: 'team-liquid',
  fnc: 'fnatic',
  imp: 'imperial-esports',
  'cph flames': 'copenhagen-flames',
  betboom: 'betboom-team',
  '1w': '1win-team',
};

// Broad team page fetch threshold so operating status and benched rosters stay accurate
const TEAM_FETCH_MIN_MAJORS_SINCE_2021 = 3;

const majorsConfig = JSON.parse(readFileSync(resolve(CONFIG_DIR, 'majors.json'), 'utf8'));
const orgsConfig = JSON.parse(readFileSync(resolve(CONFIG_DIR, 'orgs.json'), 'utf8'));
const overrides = JSON.parse(readFileSync(resolve(CONFIG_DIR, 'overrides.json'), 'utf8'));
const countriesData = JSON.parse(readFileSync(resolve(DATA_DIR, 'countries.json'), 'utf8'));

const validCountryCodes = new Set(countriesData.map((c) => c.code));

// Build org lookup tables (canonical name + aliases -> org record)
const orgByAlias = new Map();
const orgById = new Map();
for (const org of orgsConfig) {
  if (orgById.has(org.id)) continue;
  orgById.set(org.id, {
    id: org.id,
    name: org.name,
    shortName: org.shortName,
    page: org.page ?? org.name,
    aliases: [...org.aliases],
    isCnOrg: Boolean(org.isCnOrg),
    majorsSince2021: new Set(),
    stage23MajorsSince2021: new Set(),
    stage3MajorsSince2021: new Set(),
    isOperatingCs2: false,
  });
  orgByAlias.set(org.name.toLowerCase(), org.id);
  for (const alias of org.aliases) {
    orgByAlias.set(alias.toLowerCase(), org.id);
  }
}

function slugify(value) {
  return value
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function autoShortName(name) {
  const withoutParens = name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const base = withoutParens || name.trim();
  const cleaned = base
    .replace(/\b(Esports|eSports|e-Sports|Gaming|Team|Club|Clan)\b/gi, '')
    .replace(/^[-–—.\s]+|[-–—.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= 2 && cleaned.length <= 12) {
    return cleaned;
  }
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const acronym = words
      .map((w) => w.replace(/[^a-zA-Z0-9]/g, '')[0] ?? '')
      .join('')
      .toUpperCase();
    if (acronym.length >= 2 && acronym.length <= 6) {
      return acronym;
    }
  }
  return (cleaned || base).slice(0, 12);
}

function ensureOrg(rawTeamName) {
  const trimmed = rawTeamName.trim();
  const key = trimmed.toLowerCase();
  const knownId = orgByAlias.get(key);
  if (knownId) {
    return orgById.get(knownId);
  }
  const id = slugify(trimmed);
  if (!id) return null;
  if (orgById.has(id)) {
    const existing = orgById.get(id);
    if (
      existing.name.toLowerCase() !== key &&
      !existing.aliases.some((a) => a.toLowerCase() === key)
    ) {
      existing.aliases.push(trimmed);
    }
    orgByAlias.set(key, id);
    return existing;
  }
  const created = {
    id,
    name: trimmed,
    shortName: autoShortName(trimmed),
    page: trimmed,
    aliases: [],
    isCnOrg: false,
    majorsSince2021: new Set(),
    stage23MajorsSince2021: new Set(),
    stage3MajorsSince2021: new Set(),
    isOperatingCs2: false,
  };
  orgById.set(id, created);
  orgByAlias.set(key, id);
  return created;
}

function addToSetMap(map, key, value) {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(value);
}

const forceRefresh = process.argv.includes('--refresh');

console.log(`Step 1: Fetching ${majorsConfig.length} Major pages and HLTV Top 20 index...`);
const majorPageTitles = majorsConfig.map((m) => m.page);
const basePages = await fetchLiquipediaPages(
  [...majorPageTitles, 'HLTV/Top 20 Players'],
  { forceRefresh },
);

const majorsOutput = [];
const parsedMajors = [];
const allRawParticipantTitles = new Set();

for (const cfg of majorsConfig) {
  const page = basePages.get(cfg.page);
  if (!page || page.missing) {
    throw new Error(`Missing Major page: ${cfg.page}`);
  }
  const info = parseMajorInfobox(page.content);
  const teams = parseMajorParticipants(page.content);
  majorsOutput.push({
    id: cfg.id,
    name: info.name,
    year: info.year,
    startDate: info.startDate,
  });
  parsedMajors.push({ cfg, teams });
  for (const t of teams) {
    for (const m of t.members) {
      if (m.played) {
        allRawParticipantTitles.add(m.pageTitle);
      }
    }
  }
}

const hltvPage = basePages.get('HLTV/Top 20 Players');
if (!hltvPage || hltvPage.missing) {
  throw new Error('Missing HLTV/Top 20 Players page');
}
const rawHltvEntries = parseHltvTop20Entries(hltvPage.content);
for (const entry of rawHltvEntries) {
  allRawParticipantTitles.add(entry.pageTitle);
}

// Include explicit override pages so redirects resolve cleanly
const forcedIncludePages = [];
for (const [id, ov] of Object.entries(overrides.players ?? {})) {
  if (ov?.include) {
    const pageTitle = ov.page ?? id;
    allRawParticipantTitles.add(pageTitle);
    forcedIncludePages.push(pageTitle);
  }
}

const dataAsOf = majorsOutput[majorsOutput.length - 1].id;
const majorOrderIndex = new Map(majorsOutput.map((m, idx) => [m.id, idx]));
const poolStartIdx = majorOrderIndex.get(POOL_START_MAJOR_ID);
const cs2StartIdx = majorOrderIndex.get(CS2_START_MAJOR_ID);
if (poolStartIdx === undefined || cs2StartIdx === undefined) {
  throw new Error('Missing configured anchor Major IDs in majors.json');
}
const poolStartYear = majorsOutput[poolStartIdx].year;
const majorsSinceStartSet = new Set(majorsOutput.slice(poolStartIdx).map((m) => m.id));
const cs2MajorIds = new Set(majorsOutput.slice(cs2StartIdx).map((m) => m.id));
const recentMajorIds = new Set(
  majorsOutput.slice(-RECENT_MAJORS_WINDOW).map((m) => m.id),
);

// Record post-2021 Major participation, seed tiers, and actual Top-16 teams per Major
const top16SubpageByMajorId = new Map();
const participantOrgIdsByMajorId = new Map();

for (let i = poolStartIdx; i < parsedMajors.length; i += 1) {
  const { cfg, teams } = parsedMajors[i];
  const mainPage = basePages.get(cfg.page);
  const subpageTitle = cfg.top16Page ?? extractMajorTop16Subpage(mainPage.content, cfg.page);
  if (!subpageTitle) {
    throw new Error(`Could not determine Top-16 stage subpage for Major "${cfg.id}"`);
  }
  top16SubpageByMajorId.set(cfg.id, subpageTitle);

  const majorOrgIds = new Set();
  for (const t of teams) {
    const org = ensureOrg(t.team);
    if (!org) continue;
    majorOrgIds.add(org.id);
    org.majorsSince2021.add(cfg.id);
    if (t.seedTier >= 2) {
      org.stage23MajorsSince2021.add(cfg.id);
    }
    if (t.seedTier === 3) {
      org.stage3MajorsSince2021.add(cfg.id);
    }
  }
  participantOrgIdsByMajorId.set(cfg.id, majorOrgIds);
}

console.log(
  `Step 1b: Fetching ${top16SubpageByMajorId.size} post-2021 Major Top-16 stage subpages...`,
);
const top16Subpages = await fetchLiquipediaPages([...top16SubpageByMajorId.values()], {
  forceRefresh,
});

const actualTop16OrgIdsByMajorId = new Map();
for (const [majorId, subpageTitle] of top16SubpageByMajorId.entries()) {
  const page = top16Subpages.get(subpageTitle);
  if (!page || page.missing) {
    throw new Error(`Missing Top-16 stage subpage "${subpageTitle}" for Major "${majorId}"`);
  }
  const participantIds = participantOrgIdsByMajorId.get(majorId);
  const participantShortNameMap = new Map();
  for (const orgId of participantIds) {
    const org = orgById.get(orgId);
    if (org?.shortName) {
      participantShortNameMap.set(org.shortName.toLowerCase(), orgId);
    }
  }

  const rawTeams = parseMajorTop16Teams(page.content);
  const resolvedTop16 = new Set();
  const unresolved = [];

  for (const rawName of rawTeams) {
    const key = rawName.trim().toLowerCase();
    const mappedId =
      LIQUIPEDIA_TEAM_TEMPLATE_CODES[key] ??
      orgByAlias.get(key) ??
      participantShortNameMap.get(key) ??
      (participantIds.has(slugify(rawName)) ? slugify(rawName) : null);

    if (mappedId && participantIds.has(mappedId)) {
      resolvedTop16.add(mappedId);
    } else {
      unresolved.push(rawName);
    }
  }

  if (unresolved.length > 0 || resolvedTop16.size !== 16) {
    throw new Error(
      `Major "${majorId}" Top-16 parsing expected 16 valid teams, got ${resolvedTop16.size} (unresolved: [${unresolved.join(', ')}])`,
    );
  }

  actualTop16OrgIdsByMajorId.set(majorId, resolvedTop16);
}

const countInSet = (setA, setB) => {
  let count = 0;
  for (const item of setA) {
    if (setB.has(item)) count += 1;
  }
  return count;
};

// Fetch team pages for all recent-active post-2021 orgs so operating status, starters,
// head coaches, and benched rosters are authoritative across L1a, L1b, and L1c.
const fetchedCandidateOrgs = [...orgById.values()].filter((org) => {
  const recentCount = countInSet(org.majorsSince2021, recentMajorIds);
  const recentStage3Count = countInSet(org.stage3MajorsSince2021, recentMajorIds);
  return (
    (org.majorsSince2021.size >= TEAM_FETCH_MIN_MAJORS_SINCE_2021 && recentCount >= 1) ||
    recentCount >= MIN_RECENT_TEAM_MAJORS ||
    recentStage3Count >= MIN_RECENT_STAGE3_FOR_COACH
  );
});

console.log(`Step 2: Fetching ${fetchedCandidateOrgs.length} candidate team pages...`);
const teamPages = await fetchLiquipediaPages(
  fetchedCandidateOrgs.map((o) => o.page),
  { forceRefresh },
);

const teamRosterInfo = new Map();
const activeTeamMemberByRawTitle = new Map(); // rawTitle -> { teamId, rosterRole, isHeadCoach }
const benchedPlayerRawTitles = new Set(); // non-coach benched players on operating teams

for (const org of fetchedCandidateOrgs) {
  const page = teamPages.get(org.page);
  const parsed = page && !page.missing ? parseTeamPage(page.content) : null;
  const override = overrides.teams?.[org.id] ?? {};
  const isOperatingCs2 =
    override.isOperatingCs2 !== undefined
      ? override.isOperatingCs2
      : Boolean(parsed?.isOperatingCs2);
  org.isOperatingCs2 = isOperatingCs2;

  if (parsed) {
    teamRosterInfo.set(org.id, parsed);
    if (isOperatingCs2) {
      for (const s of parsed.starters) {
        allRawParticipantTitles.add(s.pageTitle);
        activeTeamMemberByRawTitle.set(s.pageTitle, {
          teamId: org.id,
          rosterRole: 'starter',
          isHeadCoach: false,
        });
      }
      // Primary head coach only (first coach listed in active Squad)
      const headCoach = parsed.coaches[0];
      if (headCoach) {
        allRawParticipantTitles.add(headCoach.pageTitle);
        activeTeamMemberByRawTitle.set(headCoach.pageTitle, {
          teamId: org.id,
          rosterRole: 'coach',
          isHeadCoach: true,
        });
      }
      for (const b of parsed.benched) {
        allRawParticipantTitles.add(b.pageTitle);
        if (!b.isCoach) {
          benchedPlayerRawTitles.add(b.pageTitle);
        }
      }
    }
  }
}

const qualifyingL1TeamIds = new Set();
const topCoachTeamIds = new Set();
for (const org of orgById.values()) {
  if (!org.isOperatingCs2) continue;
  const recentCount = countInSet(org.majorsSince2021, recentMajorIds);
  const recentStage23Count = countInSet(org.stage23MajorsSince2021, recentMajorIds);
  const recentStage3Count = countInSet(org.stage3MajorsSince2021, recentMajorIds);

  if (
    recentCount >= MIN_RECENT_TEAM_MAJORS &&
    recentStage23Count >= MIN_RECENT_STAGE23_FOR_TEAM
  ) {
    qualifyingL1TeamIds.add(org.id);
  }
  if (recentStage3Count >= MIN_RECENT_STAGE3_FOR_COACH) {
    topCoachTeamIds.add(org.id);
  }
}

console.log(
  `Step 3: Resolving redirects for ${allRawParticipantTitles.size} unique player/coach titles...`,
);
const redirectMap = await resolveLiquipediaRedirects([...allRawParticipantTitles]);
const resolveCanonical = (rawTitle) => redirectMap.get(rawTitle) ?? rawTitle;

const activeRosterByCanonical = new Map();
for (const [rawTitle, assignment] of activeTeamMemberByRawTitle.entries()) {
  activeRosterByCanonical.set(resolveCanonical(rawTitle), assignment);
}
const benchedByCanonical = new Set(
  [...benchedPlayerRawTitles].map(resolveCanonical),
);
const forcedIncludeCanonicals = new Set(forcedIncludePages.map(resolveCanonical));

const hltvTop20YearsByCanonical = new Map(); // canonical -> Set<number>
for (const { pageTitle, year } of rawHltvEntries) {
  addToSetMap(hltvTop20YearsByCanonical, resolveCanonical(pageTitle), year);
}

// Compute exact career and post-2021 Major facts (deduplicated per Major per person)
const appearancesByCanonical = new Map();
const playerAppearancesByCanonical = new Map();
const majorsSince2021ByCanonical = new Map();
const playerMajorsSince2021ByCanonical = new Map();
const top16PlayerMajorsSince2021ByCanonical = new Map();
const championshipsByCanonical = new Map();
const playerChampionshipsByCanonical = new Map();
const cnPlayerMajorsByCanonical = new Map();

for (let i = 0; i < parsedMajors.length; i += 1) {
  const { cfg, teams } = parsedMajors[i];
  const isPost2021 = i >= poolStartIdx;
  const champOrg = ensureOrg(cfg.champion);
  const actualTop16OrgIds = actualTop16OrgIdsByMajorId.get(cfg.id);

  for (const t of teams) {
    const teamOrg = ensureOrg(t.team);
    const isChampTeam = Boolean(teamOrg && champOrg && teamOrg.id === champOrg.id);
    const isCnClub = Boolean(teamOrg?.isCnOrg);
    const isActualTop16 = Boolean(
      isPost2021 && teamOrg && actualTop16OrgIds?.has(teamOrg.id),
    );

    for (const mem of t.members) {
      if (!mem.played) continue;
      const canonical = resolveCanonical(mem.pageTitle);

      addToSetMap(appearancesByCanonical, canonical, cfg.id);
      if (isPost2021) {
        addToSetMap(majorsSince2021ByCanonical, canonical, cfg.id);
      }

      if (!mem.isCoach) {
        addToSetMap(playerAppearancesByCanonical, canonical, cfg.id);
        if (isPost2021) {
          addToSetMap(playerMajorsSince2021ByCanonical, canonical, cfg.id);
          if (isActualTop16) {
            addToSetMap(top16PlayerMajorsSince2021ByCanonical, canonical, cfg.id);
          }
        }
        if (isCnClub) {
          addToSetMap(cnPlayerMajorsByCanonical, canonical, cfg.id);
        }
      }

      if (isChampTeam) {
        addToSetMap(championshipsByCanonical, canonical, cfg.id);
        if (!mem.isCoach) {
          addToSetMap(playerChampionshipsByCanonical, canonical, cfg.id);
        }
      }
    }
  }
}

// Discover candidate set across all 5 layers (including L1c bench pre-candidates)
const candidateCanonicals = new Set();

// L1a starters & L1b top head coaches
for (const [canonical, assignment] of activeRosterByCanonical.entries()) {
  if (assignment.rosterRole === 'starter' && qualifyingL1TeamIds.has(assignment.teamId)) {
    const careerPlayerApps = playerAppearancesByCanonical.get(canonical)?.size ?? 0;
    if (careerPlayerApps >= MIN_STARTER_CAREER_PLAYER_MAJORS) {
      candidateCanonicals.add(canonical);
    }
  } else if (
    assignment.rosterRole === 'coach' &&
    assignment.isHeadCoach &&
    topCoachTeamIds.has(assignment.teamId)
  ) {
    candidateCanonicals.add(canonical);
  }
}

// Gather all canonicals that appear in any Major, HLTV Top 20, or benched list
const allKnownCanonicals = new Set([
  ...appearancesByCanonical.keys(),
  ...hltvTop20YearsByCanonical.keys(),
  ...benchedByCanonical,
  ...forcedIncludeCanonicals,
]);

for (const canonical of allKnownCanonicals) {
  const apps = appearancesByCanonical.get(canonical) ?? new Set();
  const playerApps = playerAppearancesByCanonical.get(canonical) ?? new Set();
  const post2021 = majorsSince2021ByCanonical.get(canonical) ?? new Set();
  const playerPost2021 = playerMajorsSince2021ByCanonical.get(canonical) ?? new Set();
  const top16Player = top16PlayerMajorsSince2021ByCanonical.get(canonical) ?? new Set();
  const cs2PlayerCount = countInSet(playerPost2021, cs2MajorIds);
  const recentTop16PlayerCount = countInSet(top16Player, recentMajorIds);
  const champs = championshipsByCanonical.get(canonical) ?? new Set();
  const playerChamps = playerChampionshipsByCanonical.get(canonical) ?? new Set();
  const cnPlayerCount = cnPlayerMajorsByCanonical.get(canonical)?.size ?? 0;
  const top20Years = [...(hltvTop20YearsByCanonical.get(canonical) ?? [])];

  // L1c pre-candidate (final bench/loan/active check happens after parsing player page)
  const l1cNumeric =
    cs2PlayerCount >= BENCH_MIN_CS2_PLAYER_MAJORS &&
    recentTop16PlayerCount >= BENCH_MIN_RECENT_TOP16_PLAYER_MAJORS;

  // L2a modern honors (2021+)
  const l2a =
    [...champs].some((mid) => majorsSinceStartSet.has(mid)) ||
    top20Years.some((y) => y >= poolStartYear);

  // L2b Hall of Fame (3+ career HLTV Top 20s OR pre-2021 player champion with post-2021 longevity)
  const l2b =
    top20Years.length >= HOF_MIN_TOP20_COUNT ||
    (playerChamps.size >= 1 &&
      post2021.size >= 1 &&
      apps.size >= HOF_MIN_CAREER_MAJORS_WITH_POST2021);

  // L3 modern Top-16 regulars
  const l3 =
    playerPost2021.size >= VET_MIN_POST2021_PLAYER_MAJORS &&
    top16Player.size >= VET_MIN_TOP16_PLAYER_MAJORS &&
    (cs2PlayerCount >= VET_MIN_CS2_PLAYER_MAJORS ||
      playerApps.size >= VET_FALLBACK_CAREER_PLAYER_MAJORS);

  // L4 CNCS club Major players
  const l4 = cnPlayerCount >= CN_MIN_PLAYER_MAJORS;

  // L5 explicit tribute / cultural icon override include
  const l5 = forcedIncludeCanonicals.has(canonical);

  if (l1cNumeric || l2a || l2b || l3 || l4 || l5) {
    candidateCanonicals.add(canonical);
  }
}

console.log(
  `Step 4: Fetching ${candidateCanonicals.size} candidate player/coach pages...`,
);
const playerPages = await fetchLiquipediaPages([...candidateCanonicals], {
  forceRefresh,
});

const sortMajors = (setOrArr) =>
  [...setOrArr].sort(
    (a, b) => (majorOrderIndex.get(a) ?? 0) - (majorOrderIndex.get(b) ?? 0),
  );

const playersOutput = [];
const auditWarnings = [];
const referencedTeamIds = new Set(fetchedCandidateOrgs.map((o) => o.id));
// Keep all post-2021 Major teams in teams.json so poolConfig threshold tuning works cleanly
for (const org of orgById.values()) {
  if (org.majorsSince2021.size > 0) {
    referencedTeamIds.add(org.id);
  }
}

const layerStats = {
  L1a_STARTERS: 0,
  L1b_HEAD_COACHES: 0,
  L1c_RECENT_BENCH: 0,
  L2a_MODERN_HONORS: 0,
  L2b_EARLY_HOF: 0,
  L3_MODERN_REGULARS: 0,
  L4_CNCS: 0,
  L5_TRIBUTE: 0,
};
let droppedNonBenchPreCandidates = 0;

for (const canonical of [...candidateCanonicals].sort((a, b) => a.localeCompare(b))) {
  const page = playerPages.get(canonical);
  if (!page || page.missing) {
    const missingId = slugify(canonical);
    if (overrides.players?.[missingId]?.exclude) continue;
    // Only warn if this person would actually belong to L1a/L1b/L2/L3/L4/L5 (not an unbenched L1c check)
    const roster = activeRosterByCanonical.get(canonical);
    const inL1 =
      roster &&
      ((roster.rosterRole === 'starter' &&
        qualifyingL1TeamIds.has(roster.teamId) &&
        (playerAppearancesByCanonical.get(canonical)?.size ?? 0) >=
          MIN_STARTER_CAREER_PLAYER_MAJORS) ||
        (roster.rosterRole === 'coach' &&
          roster.isHeadCoach &&
          topCoachTeamIds.has(roster.teamId)));
    const inOther =
      (championshipsByCanonical.get(canonical)?.size ?? 0) > 0 ||
      (hltvTop20YearsByCanonical.get(canonical)?.size ?? 0) > 0 ||
      (cnPlayerMajorsByCanonical.get(canonical)?.size ?? 0) >= CN_MIN_PLAYER_MAJORS ||
      forcedIncludeCanonicals.has(canonical) ||
      benchedByCanonical.has(canonical);
    if (inL1 || inOther) {
      auditWarnings.push(`MISSING_PAGE: ${canonical}`);
    }
    continue;
  }

  const parsed = parsePlayerPage(page.content, canonical);
  if (!parsed) {
    auditWarnings.push(`NO_INFOBOX: ${canonical}`);
    continue;
  }

  const id = slugify(canonical);
  const ov = overrides.players?.[id] ?? {};
  if (ov.exclude || (parsed.isPureManager && !ov.include)) continue;

  const roster = activeRosterByCanonical.get(canonical);
  let isActive = ov.isActive !== undefined ? ov.isActive : parsed.isActive;
  let teamId = null;
  let rosterRole = null;
  let isHeadCoach = false;
  let role = ov.role ?? parsed.role;
  let matchedPresentEntry = null;

  if (roster && ov.teamId === undefined) {
    isActive = true;
    teamId = roster.teamId;
    rosterRole = roster.rosterRole;
    isHeadCoach = roster.isHeadCoach;
    if (roster.rosterRole === 'coach') {
      role = 'Coach';
    } else {
      if (role === 'Coach') {
        role = 'Rifler';
      }
      const presentLoanOnSameTeam = parsed.presentEntries.some(
        (e) =>
          !e.isNonOfficial &&
          !e.isBenchedOrInactive &&
          e.note.includes('loan') &&
          ensureOrg(e.teamName)?.id === roster.teamId,
      );
      if (presentLoanOnSameTeam) {
        rosterRole = 'loan';
      }
    }
  } else if (ov.teamId !== undefined || ov.rosterRole !== undefined) {
    teamId = ov.teamId ?? null;
    rosterRole = ov.rosterRole ?? null;
    isHeadCoach = ov.isHeadCoach ?? (rosterRole === 'coach' && teamId !== null);
  } else if (isActive) {
    const presentActive = parsed.presentEntries.find(
      (e) => !e.isNonOfficial && !e.isBenchedOrInactive,
    );
    const presentBench =
      benchedByCanonical.has(canonical) ||
      parsed.presentEntries.some((e) => e.isBenchedOrInactive);

    if (presentBench && !presentActive) {
      teamId = null;
      rosterRole = 'bench';
    } else if (presentActive) {
      matchedPresentEntry = presentActive;
      const org = ensureOrg(presentActive.teamName);
      if (org) {
        teamId = org.id;
        if (presentActive.note.includes('coach') || role === 'Coach') {
          rosterRole = 'coach';
          role = 'Coach';
          // If we fetched this team's authoritative roster page and this person is NOT
          // coaches[0], they are an assistant/secondary coach rather than head coach.
          isHeadCoach =
            !teamRosterInfo.has(org.id) &&
            !presentActive.note.includes('assistant');
        } else if (presentActive.note.includes('loan')) {
          rosterRole = 'loan';
        } else {
          rosterRole = 'starter';
        }
      }
    } else if (parsed.teamRaw) {
      const org = ensureOrg(parsed.teamRaw);
      if (org) {
        teamId = org.id;
        rosterRole = role === 'Coach' ? 'coach' : 'starter';
        if (rosterRole === 'coach') {
          isHeadCoach = !teamRosterInfo.has(org.id);
        }
      }
    } else {
      teamId = null;
      rosterRole = null;
    }
  } else {
    teamId = null;
    rosterRole = null;
  }

  if (!isActive) {
    teamId = null;
    rosterRole = null;
    isHeadCoach = false;
  }
  if (rosterRole === 'bench' || rosterRole === null) {
    teamId = null;
    isHeadCoach = false;
  }
  if (rosterRole === 'coach') {
    role = 'Coach';
  }
  if ((rosterRole === 'starter' || rosterRole === 'loan') && role === 'Coach') {
    role = 'Rifler';
  }
  if (ov.isHeadCoach !== undefined) {
    isHeadCoach = ov.isHeadCoach;
  }
  if (rosterRole !== 'coach' || teamId === null || !isActive) {
    isHeadCoach = false;
  }

  const majorChampionshipIds = sortMajors(
    ov.majorChampionshipIds ?? championshipsByCanonical.get(canonical) ?? [],
  );
  const majorChampionships = ov.majorChampionships ?? majorChampionshipIds.length;
  const playerMajorChampionships =
    ov.playerMajorChampionships ??
    playerChampionshipsByCanonical.get(canonical)?.size ??
    0;
  const majorAppearances =
    ov.majorAppearances ?? appearancesByCanonical.get(canonical)?.size ?? 0;
  const playerMajorAppearances =
    ov.playerMajorAppearances ??
    playerAppearancesByCanonical.get(canonical)?.size ??
    0;
  const majorsSince2021 = sortMajors(
    ov.majorsSince2021 ?? majorsSince2021ByCanonical.get(canonical) ?? [],
  );
  const playerMajorsSince2021 = sortMajors(
    ov.playerMajorsSince2021 ?? playerMajorsSince2021ByCanonical.get(canonical) ?? [],
  );
  const top16PlayerMajorsSince2021 = sortMajors(
    ov.top16PlayerMajorsSince2021 ??
      top16PlayerMajorsSince2021ByCanonical.get(canonical) ??
      [],
  );
  const cnMajorPlayerAppearances =
    ov.cnMajorPlayerAppearances ??
    cnPlayerMajorsByCanonical.get(canonical)?.size ??
    0;
  const hltvTop20Years = (
    ov.hltvTop20Years ?? [...(hltvTop20YearsByCanonical.get(canonical) ?? [])]
  ).sort((a, b) => a - b);

  // Evaluate exact 5-layer membership under default rules to filter out non-benched L1c pre-candidates
  const cs2PlayerCount = playerMajorsSince2021.filter((mid) => cs2MajorIds.has(mid)).length;
  const recentTop16PlayerCount = top16PlayerMajorsSince2021.filter((mid) =>
    recentMajorIds.has(mid),
  ).length;
  const matchL1a =
    isActive &&
    (rosterRole === 'starter' || rosterRole === 'loan') &&
    teamId !== null &&
    qualifyingL1TeamIds.has(teamId) &&
    playerMajorAppearances >= MIN_STARTER_CAREER_PLAYER_MAJORS;
  const matchL1b =
    isActive &&
    rosterRole === 'coach' &&
    isHeadCoach &&
    teamId !== null &&
    topCoachTeamIds.has(teamId);
  const matchL1c =
    isActive &&
    (rosterRole === 'bench' || rosterRole === 'loan') &&
    role !== 'Coach' &&
    cs2PlayerCount >= BENCH_MIN_CS2_PLAYER_MAJORS &&
    recentTop16PlayerCount >= BENCH_MIN_RECENT_TOP16_PLAYER_MAJORS;
  const matchL2a =
    majorChampionshipIds.some((mid) => majorsSinceStartSet.has(mid)) ||
    hltvTop20Years.some((y) => y >= poolStartYear);
  const matchL2b =
    hltvTop20Years.length >= HOF_MIN_TOP20_COUNT ||
    (playerMajorChampionships >= 1 &&
      majorsSince2021.length >= 1 &&
      majorAppearances >= HOF_MIN_CAREER_MAJORS_WITH_POST2021);
  const matchL3 =
    playerMajorsSince2021.length >= VET_MIN_POST2021_PLAYER_MAJORS &&
    top16PlayerMajorsSince2021.length >= VET_MIN_TOP16_PLAYER_MAJORS &&
    (cs2PlayerCount >= VET_MIN_CS2_PLAYER_MAJORS ||
      playerMajorAppearances >= VET_FALLBACK_CAREER_PLAYER_MAJORS);
  const matchL4 = cnMajorPlayerAppearances >= CN_MIN_PLAYER_MAJORS;
  const matchL5 = FEATURED_PLAYER_IDS.has(id);

  if (
    !matchL1a &&
    !matchL1b &&
    !matchL1c &&
    !matchL2a &&
    !matchL2b &&
    !matchL3 &&
    !matchL4 &&
    !matchL5
  ) {
    droppedNonBenchPreCandidates += 1;
    continue;
  }

  if (matchL1a) layerStats.L1a_STARTERS += 1;
  if (matchL1b) layerStats.L1b_HEAD_COACHES += 1;
  if (matchL1c) layerStats.L1c_RECENT_BENCH += 1;
  if (matchL2a) layerStats.L2a_MODERN_HONORS += 1;
  if (matchL2b) layerStats.L2b_EARLY_HOF += 1;
  if (matchL3) layerStats.L3_MODERN_REGULARS += 1;
  if (matchL4) layerStats.L4_CNCS += 1;
  if (matchL5) layerStats.L5_TRIBUTE += 1;

  const nickname = ov.nickname ?? parsed.nickname;
  const birthDate = ov.birthDate ?? parsed.birthDate;
  const nationality = ov.nationality ?? parsed.countryCode;

  if (!birthDate) {
    auditWarnings.push(`MISSING_BIRTHDATE: ${id} (${canonical})`);
  }
  if (!nationality || !validCountryCodes.has(nationality)) {
    auditWarnings.push(`BAD_COUNTRY: ${id} (${canonical}) raw="${parsed.countryRaw}"`);
  }

  const historyIds = new Set();
  for (const h of parsed.historyEntries) {
    const org = ensureOrg(h.teamName);
    if (!org) continue;
    if (org.id === teamId) continue;
    historyIds.add(org.id);
    referencedTeamIds.add(org.id);
  }
  if (teamId) {
    referencedTeamIds.add(teamId);
  }

  if (parsed.isHybridAwpRifle && !ov.role) {
    auditWarnings.push(
      `HYBRID_ROLE: ${id} (${nickname}) roles=[${parsed.roleTokens.join(',')}] -> chosen=${role}`,
    );
  }
  if (parsed.statusRaw === 'inactive' && ov.isActive === undefined) {
    auditWarnings.push(
      `INACTIVE_STATUS: ${id} (${nickname}) -> isActive=${isActive} rosterRole=${rosterRole}`,
    );
  }
  if (
    rosterRole === 'coach' &&
    matchedPresentEntry?.note.includes('assistant') &&
    isHeadCoach
  ) {
    auditWarnings.push(`ASSISTANT_AS_HEAD_COACH: ${id} (${nickname})`);
  }

  playersOutput.push({
    id,
    nickname,
    nationality: nationality ?? 'UNMAPPED',
    birthDate: birthDate ?? 'MISSING',
    role,
    rosterRole,
    isHeadCoach,
    teamId,
    teamHistory: [...historyIds].sort(),
    majorChampionships,
    majorChampionshipIds,
    playerMajorChampionships,
    majorAppearances,
    playerMajorAppearances,
    majorsSince2021,
    playerMajorsSince2021,
    top16PlayerMajorsSince2021,
    cnMajorPlayerAppearances,
    isActive,
    hltvTop20Years,
  });
}

// Build final teamsOutput sorted by id
const teamsOutput = [...referencedTeamIds]
  .map((tid) => orgById.get(tid))
  .filter(Boolean)
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((org) => ({
    id: org.id,
    name: org.name,
    shortName: org.shortName,
    aliases: [...new Set(org.aliases)].sort(),
    majorsSince2021: sortMajors(org.majorsSince2021),
    stage23MajorsSince2021: sortMajors(org.stage23MajorsSince2021),
    stage3MajorsSince2021: sortMajors(org.stage3MajorsSince2021),
    isOperatingCs2: org.isOperatingCs2,
  }));

writeFileSync(
  resolve(DATA_DIR, 'meta.json'),
  `${JSON.stringify({ dataAsOf }, null, 2)}\n`,
);
writeFileSync(
  resolve(DATA_DIR, 'majors.json'),
  `${JSON.stringify(majorsOutput, null, 2)}\n`,
);
writeFileSync(
  resolve(DATA_DIR, 'teams.json'),
  `${JSON.stringify(teamsOutput, null, 2)}\n`,
);
writeFileSync(
  resolve(DATA_DIR, 'players.json'),
  `${JSON.stringify(playersOutput, null, 2)}\n`,
);

console.log('\n=== Sync Summary ===');
console.log(`dataAsOf: ${dataAsOf}`);
console.log(`Majors: ${majorsOutput.length}`);
console.log(
  `Teams: ${teamsOutput.length} (L1a active tier-1: ${qualifyingL1TeamIds.size}, L1b top-coach: ${topCoachTeamIds.size}, operating fetched: ${fetchedCandidateOrgs.filter((o) => o.isOperatingCs2).length}/${fetchedCandidateOrgs.length})`,
);
console.log(
  `Players: ${playersOutput.length} (coaches: ${playersOutput.filter((p) => p.role === 'Coach').length}, dropped non-bench L1c pre-candidates: ${droppedNonBenchPreCandidates})`,
);
console.log('Layer hits (overlapping counts):', layerStats);
console.log(`Warnings (${auditWarnings.length}):`);
for (const w of auditWarnings) {
  console.log('  ' + w);
}
