import {
  cleanWikiLinkTarget,
  decodeHtmlEntities,
  extractSection,
  extractTemplates,
  parseTemplateArgs,
  stripHtmlComments,
  stripRefsAndFormatting,
} from './wikitext.mjs';

export const COUNTRY_NAME_TO_CODE = {
  albania: 'AL',
  austria: 'AT',
  'bosnia and herzegovina': 'BA',
  bosnia: 'BA',
  belgium: 'BE',
  bulgaria: 'BG',
  switzerland: 'CH',
  cyprus: 'CY',
  'czech republic': 'CZ',
  czechia: 'CZ',
  germany: 'DE',
  denmark: 'DK',
  estonia: 'EE',
  spain: 'ES',
  finland: 'FI',
  france: 'FR',
  'united kingdom': 'GB',
  uk: 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  greece: 'GR',
  croatia: 'HR',
  hungary: 'HU',
  ireland: 'IE',
  iceland: 'IS',
  italy: 'IT',
  lithuania: 'LT',
  luxembourg: 'LU',
  latvia: 'LV',
  montenegro: 'ME',
  'north macedonia': 'MK',
  macedonia: 'MK',
  malta: 'MT',
  netherlands: 'NL',
  norway: 'NO',
  poland: 'PL',
  portugal: 'PT',
  romania: 'RO',
  serbia: 'RS',
  sweden: 'SE',
  slovenia: 'SI',
  slovakia: 'SK',
  turkey: 'TR',
  'türkiye': 'TR',
  kosovo: 'XK',
  armenia: 'AM',
  azerbaijan: 'AZ',
  belarus: 'BY',
  georgia: 'GE',
  kyrgyzstan: 'KG',
  kazakhstan: 'KZ',
  moldova: 'MD',
  russia: 'RU',
  ukraine: 'UA',
  uzbekistan: 'UZ',
  'united arab emirates': 'AE',
  uae: 'AE',
  china: 'CN',
  'hong kong': 'HK',
  indonesia: 'ID',
  india: 'IN',
  iran: 'IR',
  jordan: 'JO',
  japan: 'JP',
  'south korea': 'KR',
  korea: 'KR',
  lebanon: 'LB',
  mongolia: 'MN',
  macau: 'MO',
  macao: 'MO',
  malaysia: 'MY',
  philippines: 'PH',
  'saudi arabia': 'SA',
  singapore: 'SG',
  thailand: 'TH',
  taiwan: 'TW',
  'chinese taipei': 'TW',
  vietnam: 'VN',
  australia: 'AU',
  'new zealand': 'NZ',
  canada: 'CA',
  guatemala: 'GT',
  mexico: 'MX',
  'united states': 'US',
  usa: 'US',
  argentina: 'AR',
  brazil: 'BR',
  chile: 'CL',
  colombia: 'CO',
  ecuador: 'EC',
  peru: 'PE',
  paraguay: 'PY',
  uruguay: 'UY',
  venezuela: 'VE',
  algeria: 'DZ',
  egypt: 'EG',
  israel: 'IL',
  morocco: 'MA',
  tunisia: 'TN',
  'south africa': 'ZA',
};

const NON_OFFICIAL_TH_ROLES = [
  'stand-in',
  'standin',
  'trial',
  'streamer',
  'content',
  'analyst',
  'manager',
  'org',
  'founder',
  'owner',
  'executive',
  'ambassador',
  'substitute',
  'sub',
  'performance',
  'mental',
  'director',
  'caster',
  'talent',
];

export function resolveCountryCode(rawCountry) {
  const cleaned = stripRefsAndFormatting(rawCountry).toLowerCase().trim();
  if (!cleaned || cleaned === 'xx') return null;
  if (COUNTRY_NAME_TO_CODE[cleaned]) {
    return COUNTRY_NAME_TO_CODE[cleaned];
  }
  const upper = cleaned.toUpperCase();
  if (/^[A-Z]{2}$/.test(upper)) {
    return upper === 'UK' ? 'GB' : upper;
  }
  return null;
}

/**
 * Parses a Liquipedia team page to check if CS2 division is active and extract
 * its active starters, active head coach, and inactive/benched players.
 */
export function parseTeamPage(wikitext) {
  const clean = stripHtmlComments(wikitext);
  const infoboxes = extractTemplates(clean, ['Infobox team']);
  let disbanded = false;
  let hasCs2Flag = true;
  if (infoboxes.length > 0) {
    const { named } = parseTemplateArgs(infoboxes[0].body);
    const disbandedField = stripRefsAndFormatting(named.disbanded ?? '');
    if (disbandedField && !/re-?entered|returned/i.test(disbandedField)) {
      // Check if CS2 specifically is marked disbanded or whole org disbanded
      if (!/csgo/i.test(disbandedField) || /cs2/i.test(disbandedField)) {
        disbanded = true;
      }
    }
    if (named.cs2 !== undefined && named.cs2.toLowerCase() === 'n') {
      hasCs2Flag = false;
    }
  }

  const rosterSection = extractSection(clean, 'Player Roster');
  const squads = extractTemplates(rosterSection, ['Squad']);

  const starters = [];
  const coaches = [];
  const benched = [];

  for (const squad of squads) {
    const { named } = parseTemplateArgs(squad.body);
    const status = (named.status ?? '').toLowerCase();
    if (status !== 'active' && status !== 'inactive') continue;

    // Look for {{Person|...}} inside the Squad block
    const persons = extractTemplates(squad.body, ['Person']);
    for (const person of persons) {
      const pArgs = parseTemplateArgs(person.body);
      const id = decodeHtmlEntities(pArgs.named.id ?? pArgs.positional[0] ?? '');
      if (!id) continue;
      const pageTitle = cleanWikiLinkTarget(pArgs.named.link ?? id);
      const roleRaw = stripRefsAndFormatting(pArgs.named.role ?? '').toLowerCase();
      const isAssistantOrAnalyst =
        roleRaw.includes('assistant') ||
        roleRaw.includes('analyst') ||
        roleRaw.includes('manager') ||
        roleRaw.includes('director') ||
        roleRaw.includes('performance') ||
        roleRaw.includes('mental') ||
        roleRaw.includes('streamer') ||
        roleRaw.includes('content');
      if (isAssistantOrAnalyst) continue;

      const isCoach = roleRaw.includes('coach');
      const isInactiveEntry =
        status === 'inactive' ||
        roleRaw.includes('inactive') ||
        roleRaw.includes('bench');

      if (isInactiveEntry) {
        benched.push({ nickname: id, pageTitle, isCoach });
      } else if (isCoach) {
        coaches.push({ nickname: id, pageTitle });
      } else {
        starters.push({ nickname: id, pageTitle });
      }
    }
  }

  // Treat CS2 division as operating when not disbanded and at least 1 active starter remains
  // (handles post-Major roster shuffle windows cleanly while excluding disbanded divisions).
  const isOperatingCs2 = !disbanded && hasCs2Flag && starters.length >= 1;

  return {
    isOperatingCs2,
    disbanded,
    starters,
    coaches,
    benched,
  };
}

const PLACEHOLDER_TEAM_PATTERNS = [
  /^\?/,
  /^tbd$/i,
  /^none$/i,
  /^free agent$/i,
  /^orgless$/i,
  /^sponsorless$/i,
  /^looking for org/i,
  /^no team$/i,
  /^unaffiliated$/i,
];

function isPlaceholderTeamName(name) {
  return PLACEHOLDER_TEAM_PATTERNS.some((pattern) => pattern.test(name.trim()));
}

/**
 * Extracts formal club history from `|team_history=` (`{{TH|dates|Team|optionalRole}}`).
 */
export function parseTeamHistoryField(rawHistory) {
  if (!rawHistory) {
    return { entries: [], presentEntries: [] };
  }
  let text = stripHtmlComments(rawHistory);

  // If the history explicitly splits CS 1.6 / Source from CS:GO / CS2, keep from CS:GO onward.
  const csgoHeader =
    /'''Counter[- ]Strike:\s*Global Offensive:?'''|'''Counter[- ]Strike 2:?'''/i.exec(text);
  if (csgoHeader) {
    text = text.slice(csgoHeader.index);
  }

  // Stop before trailing non-CS sections (e.g. Broadcasting, Organization, Management, VALORANT).
  const nonCsSection =
    /'''(?:Organization|Broadcasting|Management|Talent|Other|VALORANT):?'''/i.exec(text);
  if (nonCsSection) {
    text = text.slice(0, nonCsSection.index);
  }

  const thTemplates = extractTemplates(text, ['TH', 'TeamHistory']);
  const entries = [];
  const presentEntries = [];

  for (const tpl of thTemplates) {
    const { positional, named } = parseTemplateArgs(tpl.body);
    const dates = stripRefsAndFormatting(named.dates ?? positional[0] ?? '');
    const rawTeam = named.team ?? positional[1] ?? '';
    const note = stripRefsAndFormatting(named.role ?? positional[2] ?? '').toLowerCase();

    const teamName = stripRefsAndFormatting(cleanWikiLinkTarget(rawTeam));
    if (!teamName || isPlaceholderTeamName(teamName)) continue;

    const isPresent = /present/i.test(dates);
    const isBenchedOrInactive =
      note.includes('inactive') || note.includes('bench');
    const isNonOfficial = NON_OFFICIAL_TH_ROLES.some((kw) => note.includes(kw));

    if (isPresent) {
      presentEntries.push({
        teamName,
        note,
        isBenchedOrInactive,
        isNonOfficial,
      });
    }

    if (!isNonOfficial) {
      entries.push({
        teamName,
        note,
        isPresent,
        isBenchedOrInactive,
      });
    }
  }

  return { entries, presentEntries };
}

/**
 * Parses a Liquipedia player/coach `{{Infobox player}}` block.
 */
export function parsePlayerPage(wikitext, fallbackTitle) {
  const clean = stripHtmlComments(wikitext);
  const infoboxes = extractTemplates(clean, ['Infobox player']);
  if (infoboxes.length === 0) {
    return null;
  }

  const { named } = parseTemplateArgs(infoboxes[0].body);
  const nickname = stripRefsAndFormatting(named.id ?? fallbackTitle);

  const rawBirth = named.birth_date ?? named.birthdate ?? '';
  let birthDate = null;
  const isoMatch = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(stripRefsAndFormatting(rawBirth));
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    birthDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  } else {
    const tplMatch = /\{\{birth date[^|]*\|(\d{4})\|(\d{1,2})\|(\d{1,2})/i.exec(rawBirth);
    if (tplMatch) {
      const [, y, m, d] = tplMatch;
      birthDate = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
    }
  }

  const countryCode =
    resolveCountryCode(named.country ?? '') ??
    resolveCountryCode(named.country2 ?? '');
  const statusRaw = stripRefsAndFormatting(named.status ?? '').toLowerCase();
  const teamRaw = stripRefsAndFormatting(cleanWikiLinkTarget(named.team ?? ''));
  const rolesRaw = stripRefsAndFormatting(named.roles ?? '').toLowerCase();
  const roleTokens = rolesRaw
    .split(/[,/|]/)
    .map((t) => t.trim())
    .filter(Boolean);

  const yearsActive = stripRefsAndFormatting(named.years_active ?? '').toLowerCase();
  const yearsCoach = stripRefsAndFormatting(named.years_active_coach ?? '').toLowerCase();
  const yearsOther = stripRefsAndFormatting(
    named.years_active_talent ??
      named.years_active_manage ??
      named.years_active_org ??
      named.years_active_analyst ??
      '',
  ).toLowerCase();

  const { entries: historyEntries, presentEntries } = parseTeamHistoryField(
    named.team_history ?? '',
  );

  const hasPlayingOrCoachingPresent =
    yearsActive.includes('present') || yearsCoach.includes('present');
  const hasAnyYearsField = Boolean(yearsActive || yearsCoach || yearsOther);
  const onlyNonOfficialPresent =
    presentEntries.length > 0 &&
    presentEntries.every((e) => e.isNonOfficial);

  const hasPresentBench = presentEntries.some(
    (e) => !e.isNonOfficial && e.isBenchedOrInactive,
  );

  // Determine active vs retired (competing or coaching vs retired/moved to talent or org)
  let isActive = statusRaw === 'active';
  if (isActive && hasAnyYearsField && !hasPlayingOrCoachingPresent && !hasPresentBench) {
    isActive = false;
  }
  if (isActive && onlyNonOfficialPresent && !hasPlayingOrCoachingPresent) {
    isActive = false;
  }
  if (statusRaw === 'inactive') {
    isActive = presentEntries.some((e) => e.isBenchedOrInactive);
  }
  if (
    statusRaw === 'retired' ||
    statusRaw === 'banned' ||
    statusRaw === 'deceased' ||
    statusRaw === 'passed away'
  ) {
    isActive = false;
  }

  const lastYearOf = (str) => {
    const matches = str.match(/\b(19|20)\d{2}\b/g);
    if (!matches) return 0;
    return Math.max(...matches.map(Number));
  };

  const isPureManager =
    !yearsActive &&
    !yearsCoach &&
    roleTokens.length > 0 &&
    roleTokens.every((t) => t === 'manager' || t === 'org' || t === 'analyst' || t === 'gm');

  // Determine primary role: Rifler | AWPer | Coach
  const isActiveCoachByYears =
    yearsCoach.includes('present') && !yearsActive.includes('present');
  const isRetiredCoachByYears =
    !isActive &&
    Boolean(yearsCoach) &&
    lastYearOf(yearsCoach) > lastYearOf(yearsActive);

  const hasRifleRole = roleTokens.some((t) =>
    t === 'rifle' ||
    t === 'rifler' ||
    t === 'entry' ||
    t === 'lurk' ||
    t === 'lurker' ||
    t === 'support',
  );
  const hasAwpRole = roleTokens.some(
    (t) => t === 'awp' || t === 'awper' || t === 'sniper',
  );

  const retiredAsPlayerAfterCoaching =
    !isActive &&
    Boolean(yearsActive) &&
    Boolean(yearsCoach) &&
    lastYearOf(yearsActive) > lastYearOf(yearsCoach);

  let role = 'Rifler';
  if (
    !retiredAsPlayerAfterCoaching &&
    (roleTokens[0] === 'coach' ||
      isActiveCoachByYears ||
      isRetiredCoachByYears ||
      (roleTokens.includes('coach') && !hasRifleRole && !hasAwpRole && !roleTokens.includes('igl')))
  ) {
    role = 'Coach';
  } else if (
    roleTokens[0] === 'awp' ||
    roleTokens[0] === 'awper' ||
    roleTokens[0] === 'sniper' ||
    (hasAwpRole && !hasRifleRole)
  ) {
    role = 'AWPer';
  }

  const isHybridAwpRifle = hasAwpRole && hasRifleRole;

  return {
    nickname,
    birthDate,
    countryRaw: stripRefsAndFormatting(named.country ?? ''),
    countryCode,
    statusRaw,
    isActive,
    isPureManager,
    teamRaw: teamRaw || null,
    role,
    roleTokens,
    isHybridAwpRifle,
    historyEntries,
    presentEntries,
  };
}
