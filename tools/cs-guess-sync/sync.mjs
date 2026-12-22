import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fetchLiquipediaPages, resolveLiquipediaRedirects } from './api.mjs';
import { parsePlayerPage, parseTeamPage } from './parsers.mjs';
import {
  parseHltvTop20Players,
  parseMajorInfobox,
  parseMajorParticipants,
} from './wikitext.mjs';

const ROOT = process.cwd();
const CONFIG_DIR = resolve(ROOT, 'tools', 'cs-guess-sync', 'config');
const DATA_DIR = resolve(ROOT, 'src', 'games', 'cs-guess', 'data');

const POOL_START_MAJOR_ID = 'stockholm-2021';
const SUBPOOL1_MIN_MAJORS = 3;
const SUBPOOL1_RECENT_K = 4;
const SUBPOOL2_MIN_MAJORS = 6;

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
    majorsSince2021: new Set(),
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
    majorsSince2021: new Set(),
    isOperatingCs2: false,
  };
  orgById.set(id, created);
  orgByAlias.set(key, id);
  return created;
}

const forceRefresh = process.argv.includes('--refresh');

console.log('Step 1: Fetching 25 Major pages and HLTV Top 20 index...');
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
const rawHltvPlayers = parseHltvTop20Players(hltvPage.content);
for (const title of rawHltvPlayers) {
  allRawParticipantTitles.add(title);
}

const dataAsOf = majorsOutput[majorsOutput.length - 1].id;
const poolStartIdx = majorsOutput.findIndex((m) => m.id === POOL_START_MAJOR_ID);
const recentMajorIds = new Set(
  majorsOutput.slice(-SUBPOOL1_RECENT_K).map((m) => m.id),
);

// Record post-2021 Major participation per org
for (let i = poolStartIdx; i < parsedMajors.length; i += 1) {
  const { cfg, teams } = parsedMajors[i];
  for (const t of teams) {
    const org = ensureOrg(t.team);
    if (org) {
      org.majorsSince2021.add(cfg.id);
    }
  }
}

// Identify candidate Subpool 1 teams (>= 3 Majors since 2021 & >= 1 in recent K=4)
const subpool1CandidateOrgs = [...orgById.values()].filter(
  (org) =>
    org.majorsSince2021.size >= SUBPOOL1_MIN_MAJORS &&
    [...org.majorsSince2021].some((mid) => recentMajorIds.has(mid)),
);

console.log(
  `Step 2: Fetching ${subpool1CandidateOrgs.length} candidate Subpool 1 team pages...`,
);
const teamPages = await fetchLiquipediaPages(
  subpool1CandidateOrgs.map((o) => o.page),
  { forceRefresh },
);

const teamRosterInfo = new Map();
const activeSubpool1MemberTitles = new Map(); // rawTitle -> { teamId, rosterRole }
const benchedSubpool1MemberTitles = new Set();

for (const org of subpool1CandidateOrgs) {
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
        activeSubpool1MemberTitles.set(s.pageTitle, {
          teamId: org.id,
          rosterRole: 'starter',
        });
      }
      // Take primary head coach (first coach listed)
      const headCoach = parsed.coaches[0];
      if (headCoach) {
        allRawParticipantTitles.add(headCoach.pageTitle);
        activeSubpool1MemberTitles.set(headCoach.pageTitle, {
          teamId: org.id,
          rosterRole: 'coach',
        });
      }
      for (const b of parsed.benched) {
        allRawParticipantTitles.add(b.pageTitle);
        benchedSubpool1MemberTitles.add(b.pageTitle);
      }
    }
  }
}

console.log(
  `Step 3: Resolving redirects for ${allRawParticipantTitles.size} unique player/coach titles...`,
);
const redirectMap = await resolveLiquipediaRedirects([...allRawParticipantTitles]);

const resolveCanonical = (rawTitle) => redirectMap.get(rawTitle) ?? rawTitle;

// Re-key active Subpool 1 memberships by canonical Liquipedia page title
const activeRosterByCanonical = new Map();
for (const [rawTitle, assignment] of activeSubpool1MemberTitles.entries()) {
  activeRosterByCanonical.set(resolveCanonical(rawTitle), assignment);
}
const benchedByCanonical = new Set(
  [...benchedSubpool1MemberTitles].map(resolveCanonical),
);
const hltvTop20Canonical = new Set(rawHltvPlayers.map(resolveCanonical));

// Compute exact career Major appearances and championships (deduplicated per Major per person)
const appearancesByCanonical = new Map(); // canonical -> Set<majorId>
const championshipsByCanonical = new Map(); // canonical -> Set<majorId>

for (const { cfg, teams } of parsedMajors) {
  const champOrg = ensureOrg(cfg.champion);
  for (const t of teams) {
    const teamOrg = ensureOrg(t.team);
    const isChampTeam = teamOrg && champOrg && teamOrg.id === champOrg.id;
    for (const mem of t.members) {
      if (!mem.played) continue;
      const canonical = resolveCanonical(mem.pageTitle);
      let appSet = appearancesByCanonical.get(canonical);
      if (!appSet) {
        appSet = new Set();
        appearancesByCanonical.set(canonical, appSet);
      }
      appSet.add(cfg.id);
      if (isChampTeam) {
        let champSet = championshipsByCanonical.get(canonical);
        if (!champSet) {
          champSet = new Set();
          championshipsByCanonical.set(canonical, champSet);
        }
        champSet.add(cfg.id);
      }
    }
  }
}

// Discover complete candidate set (Subpool 1 active 5+1 + Subpool 2 champions/Top20/>=6 Majors)
const candidateCanonicals = new Set();
for (const canonical of activeRosterByCanonical.keys()) {
  candidateCanonicals.add(canonical);
}
for (const [canonical, champSet] of championshipsByCanonical.entries()) {
  if (champSet.size >= 1) candidateCanonicals.add(canonical);
}
for (const canonical of hltvTop20Canonical) {
  candidateCanonicals.add(canonical);
}
for (const [canonical, appSet] of appearancesByCanonical.entries()) {
  if (appSet.size >= SUBPOOL2_MIN_MAJORS) candidateCanonicals.add(canonical);
}

console.log(
  `Step 4: Fetching ${candidateCanonicals.size} candidate player/coach pages...`,
);
const playerPages = await fetchLiquipediaPages([...candidateCanonicals], {
  forceRefresh,
});

const playersOutput = [];
const auditWarnings = [];
const referencedTeamIds = new Set(
  subpool1CandidateOrgs.map((o) => o.id),
);
// Also keep all post-2021 Major teams in teams.json so lowering N/K works cleanly
for (const org of orgById.values()) {
  if (org.majorsSince2021.size > 0) {
    referencedTeamIds.add(org.id);
  }
}

for (const canonical of [...candidateCanonicals].sort((a, b) => a.localeCompare(b))) {
  const page = playerPages.get(canonical);
  if (!page || page.missing) {
    auditWarnings.push(`MISSING_PAGE: ${canonical}`);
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

  const nickname = ov.nickname ?? parsed.nickname;
  const birthDate = ov.birthDate ?? parsed.birthDate;
  const nationality = ov.nationality ?? parsed.countryCode;

  if (!birthDate) {
    auditWarnings.push(`MISSING_BIRTHDATE: ${id} (${canonical})`);
  }
  if (!nationality || !validCountryCodes.has(nationality)) {
    auditWarnings.push(`BAD_COUNTRY: ${id} (${canonical}) raw="${parsed.countryRaw}"`);
  }

  const sub1 = activeRosterByCanonical.get(canonical);
  let isActive = ov.isActive !== undefined ? ov.isActive : parsed.isActive;
  let teamId = null;
  let rosterRole = null;
  let role = ov.role ?? parsed.role;

  if (sub1 && ov.teamId === undefined) {
    isActive = true;
    teamId = sub1.teamId;
    rosterRole = sub1.rosterRole;
    if (sub1.rosterRole === 'coach') {
      role = 'Coach';
    } else if (role === 'Coach') {
      role = 'Rifler';
    }
  } else if (ov.teamId !== undefined || ov.rosterRole !== undefined) {
    teamId = ov.teamId ?? null;
    rosterRole = ov.rosterRole ?? null;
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
      const org = ensureOrg(presentActive.teamName);
      if (org) {
        teamId = org.id;
        rosterRole =
          presentActive.note.includes('coach') || role === 'Coach'
            ? 'coach'
            : 'starter';
        if (rosterRole === 'coach') role = 'Coach';
      }
    } else if (parsed.teamRaw) {
      const org = ensureOrg(parsed.teamRaw);
      if (org) {
        teamId = org.id;
        rosterRole = role === 'Coach' ? 'coach' : 'starter';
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
  }
  if (rosterRole === 'bench' || rosterRole === null) {
    teamId = null;
  }
  if (rosterRole === 'coach') {
    role = 'Coach';
  }
  if (rosterRole === 'starter' && role === 'Coach') {
    role = 'Rifler';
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

  const majorAppearances =
    ov.majorAppearances ?? appearancesByCanonical.get(canonical)?.size ?? 0;
  const majorChampionships =
    ov.majorChampionships ?? championshipsByCanonical.get(canonical)?.size ?? 0;
  const hasHltvTop20 = ov.hasHltvTop20 ?? hltvTop20Canonical.has(canonical);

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

  playersOutput.push({
    id,
    nickname,
    nationality: nationality ?? 'UNMAPPED',
    birthDate: birthDate ?? 'MISSING',
    role,
    rosterRole,
    teamId,
    teamHistory: [...historyIds].sort(),
    majorChampionships,
    majorAppearances,
    isActive,
    hasHltvTop20,
  });
}

// Build final teamsOutput sorted by id
const majorOrderIndex = new Map(majorsOutput.map((m, idx) => [m.id, idx]));
const teamsOutput = [...referencedTeamIds]
  .map((tid) => orgById.get(tid))
  .filter(Boolean)
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((org) => ({
    id: org.id,
    name: org.name,
    shortName: org.shortName,
    aliases: [...new Set(org.aliases)].sort(),
    majorsSince2021: [...org.majorsSince2021].sort(
      (a, b) => (majorOrderIndex.get(a) ?? 0) - (majorOrderIndex.get(b) ?? 0),
    ),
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
console.log(`Teams: ${teamsOutput.length} (operating Subpool 1: ${subpool1CandidateOrgs.filter((o) => o.isOperatingCs2).length}/${subpool1CandidateOrgs.length})`);
console.log(`Players: ${playersOutput.length}`);
console.log(`Warnings (${auditWarnings.length}):`);
for (const w of auditWarnings) {
  console.log('  ' + w);
}
