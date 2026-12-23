/**
 * Lightweight MediaWiki balanced-brace template parser for Liquipedia wikitext.
 */

export function stripHtmlComments(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '');
}

export function decodeHtmlEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8288;/g, '')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/\u2060/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripRefsAndFormatting(text) {
  return decodeHtmlEntities(
    text
      .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '')
      .replace(/<ref\b[^>]*\/>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/?[^>]+>/g, '')
      .replace(/'''?/g, ''),
  );
}

/**
 * Extracts all top-level or nested template invocations matching `names`
 * (case-insensitive) as `{ name, raw, body }`.
 */
export function extractTemplates(text, targetNames) {
  const nameSet = new Set(targetNames.map((n) => n.toLowerCase()));
  const results = [];
  let i = 0;

  while (i < text.length - 1) {
    if (text[i] === '{' && text[i + 1] === '{') {
      const start = i;
      let depth = 0;
      let j = i;
      while (j < text.length - 1) {
        if (text[j] === '{' && text[j + 1] === '{') {
          depth += 1;
          j += 2;
        } else if (text[j] === '}' && text[j + 1] === '}') {
          depth -= 1;
          j += 2;
          if (depth === 0) break;
        } else {
          j += 1;
        }
      }
      if (depth === 0) {
        const inner = text.slice(start + 2, j - 2);
        const pipeIdx = findTopLevelChar(inner, '|');
        const rawName = (pipeIdx === -1 ? inner : inner.slice(0, pipeIdx)).trim();
        if (nameSet.has(rawName.toLowerCase())) {
          const body = pipeIdx === -1 ? '' : inner.slice(pipeIdx + 1);
          results.push({ name: rawName, raw: text.slice(start, j), body });
          i = j;
          continue;
        }
      }
    }
    i += 1;
  }

  return results;
}

function findTopLevelChar(str, targetChar) {
  let braceDepth = 0;
  let bracketDepth = 0;
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === '{' && str[i + 1] === '{') {
      braceDepth += 1;
      i += 1;
    } else if (str[i] === '}' && str[i + 1] === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      i += 1;
    } else if (str[i] === '[' && str[i + 1] === '[') {
      bracketDepth += 1;
      i += 1;
    } else if (str[i] === ']' && str[i + 1] === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      i += 1;
    } else if (braceDepth === 0 && bracketDepth === 0 && str[i] === targetChar) {
      return i;
    }
  }
  return -1;
}

/**
 * Splits a template body into positional args (`positional[]`) and named args (`named{}`).
 * Keys in `named` are lowercased.
 */
export function parseTemplateArgs(body) {
  const parts = [];
  let braceDepth = 0;
  let bracketDepth = 0;
  let start = 0;

  for (let i = 0; i < body.length; i += 1) {
    if (body[i] === '{' && body[i + 1] === '{') {
      braceDepth += 1;
      i += 1;
    } else if (body[i] === '}' && body[i + 1] === '}') {
      braceDepth = Math.max(0, braceDepth - 1);
      i += 1;
    } else if (body[i] === '[' && body[i + 1] === '[') {
      bracketDepth += 1;
      i += 1;
    } else if (body[i] === ']' && body[i + 1] === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      i += 1;
    } else if (braceDepth === 0 && bracketDepth === 0 && body[i] === '|') {
      parts.push(body.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(body.slice(start));

  const positional = [];
  const named = {};
  for (const part of parts) {
    const eqIdx = findTopLevelChar(part, '=');
    if (eqIdx !== -1) {
      const key = part.slice(0, eqIdx).trim().toLowerCase();
      const val = part.slice(eqIdx + 1).trim();
      if (key) {
        named[key] = val;
        continue;
      }
    }
    positional.push(part.trim());
  }
  return { positional, named };
}

export function extractSection(wikitext, headingTitle) {
  const clean = stripHtmlComments(wikitext);
  const escaped = headingTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`==\\s*${escaped}\\s*==([\\s\\S]*?)(?=\\n==[^=]|$)`, 'i');
  const match = pattern.exec(clean);
  return match ? match[1] : '';
}

export function cleanWikiLinkTarget(raw) {
  const trimmed = raw.trim();
  const linkMatch = /^\[\[([^|\]]+)(?:\|[^\]]*)?\]\]$/.exec(trimmed);
  const target = linkMatch ? linkMatch[1] : trimmed;
  return decodeHtmlEntities(target.replace(/_/g, ' '));
}

function isTruthyFlag(val) {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  return lower === 'true' || lower === '1' || lower === 'yes' || lower === 'y';
}

function isFalsyFlag(val) {
  if (!val) return false;
  const lower = val.trim().toLowerCase();
  return lower === 'false' || lower === '0' || lower === 'no' || lower === 'n';
}

function classifyParticipantSeedTier(heading) {
  const lower = heading.toLowerCase();
  if (/\blegends?\b|\belimination\b|\bstage\s*3\b/.test(lower)) return 3;
  if (/\bchallengers?\b|\bstage\s*2\b/.test(lower)) return 2;
  if (/\bcontenders?\b|\bopening\b|\bstage\s*1\b/.test(lower)) return 1;
  return 0;
}

function splitSectionBySubheadings(section) {
  const headingPattern = /^={3,4}\s*([^=\n]+?)\s*={3,4}/gm;
  const matches = [...section.matchAll(headingPattern)];
  if (matches.length === 0) {
    return [{ heading: '', seedTier: 0, body: section }];
  }

  const chunks = [];
  const leading = section.slice(0, matches[0].index);
  if (leading.trim()) {
    chunks.push({ heading: '', seedTier: 0, body: leading });
  }

  for (let i = 0; i < matches.length; i += 1) {
    const match = matches[i];
    const start = match.index + match[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index : section.length;
    const heading = match[1].trim();
    chunks.push({
      heading,
      seedTier: classifyParticipantSeedTier(heading),
      body: section.slice(start, end),
    });
  }

  return chunks;
}

/**
 * Parses a Major page's `==Participants==` section into an array of
 * `{ team, seedTier, members: [{ nickname, pageTitle, isCoach, isSub, played }] }`.
 * `seedTier`: 3 = Legends / Elimination / Stage 3 (Top 8), 2 = Challengers / Stage 2 (9-16),
 * 1 = Contenders / Opening / Stage 1, 0 = unlabeled / pre-2021.
 */
export function parseMajorParticipants(wikitext) {
  const section = extractSection(wikitext, 'Participants');
  const chunks = splitSectionBySubheadings(section);
  const teams = [];

  for (const chunk of chunks) {
    // Format 1 (2025 Budapest onward): {{Opponent|TeamName|players={{Persons|{{Person|...}}...}}}}
    const opponents = extractTemplates(chunk.body, ['Opponent']);
    if (opponents.length > 0) {
      for (const opp of opponents) {
        const { positional, named } = parseTemplateArgs(opp.body);
        if (isTruthyFlag(named.nostorage)) continue;
        const rawTeam = named.team ?? positional[0] ?? '';
        const team = stripRefsAndFormatting(cleanWikiLinkTarget(rawTeam));
        if (!team || team.toUpperCase() === 'TBD') continue;

        const playersField = named.players ?? '';
        const personTemplates = extractTemplates(playersField, ['Person']);
        const members = [];

        for (const person of personTemplates) {
          const pArgs = parseTemplateArgs(person.body);
          const nickname = decodeHtmlEntities(pArgs.named.id ?? pArgs.positional[0] ?? '');
          if (!nickname || nickname.toUpperCase() === 'TBD') continue;
          const pageTitle = cleanWikiLinkTarget(pArgs.named.link ?? nickname);
          const roleLower = (pArgs.named.role ?? '').toLowerCase();
          const statusLower = (pArgs.named.status ?? '').toLowerCase();
          const isCoach = roleLower === 'coach' || roleLower === 'c';
          const isSub = roleLower === 'sub' || statusLower === 'sub';
          let played = true;
          if (isFalsyFlag(pArgs.named.played) || isTruthyFlag(pArgs.named.dnp)) {
            played = false;
          } else if (isSub && !isTruthyFlag(pArgs.named.played)) {
            played = false;
          }
          members.push({ nickname, pageTitle, isCoach, isSub, played });
        }

        if (members.some((m) => m.played)) {
          teams.push({ team, seedTier: chunk.seedTier, members });
        }
      }
      continue;
    }

    // Format 2 (2013–2025 Austin): {{TeamCard|team=...|p1=...|c=...|s1=...}}
    const teamCards = extractTemplates(chunk.body, ['TeamCard']);
    for (const card of teamCards) {
      const { named } = parseTemplateArgs(card.body);
      if (isTruthyFlag(named.nostorage)) continue;
      const rawTeam = named.team ?? '';
      const team = stripRefsAndFormatting(cleanWikiLinkTarget(rawTeam));
      if (!team || team.toUpperCase() === 'TBD') continue;

      const members = [];

      for (let slot = 1; slot <= 7; slot += 1) {
        const nick = decodeHtmlEntities(named[`p${slot}`] ?? '');
        if (!nick || nick.toUpperCase() === 'TBD') continue;
        const pageTitle = cleanWikiLinkTarget(named[`p${slot}link`] ?? nick);
        const dnp = isTruthyFlag(named[`p${slot}dnp`]) || isFalsyFlag(named[`p${slot}played`]);
        const posLower = (named[`p${slot}pos`] ?? '').toLowerCase();
        const isCoach = posLower === 'coach';
        members.push({ nickname: nick, pageTitle, isCoach, isSub: false, played: !dnp });
      }

      for (const prefix of ['c', 'c1', 'c2']) {
        const nick = decodeHtmlEntities(named[prefix] ?? '');
        if (!nick || nick.toUpperCase() === 'TBD') continue;
        const pageTitle = cleanWikiLinkTarget(named[`${prefix}link`] ?? nick);
        const dnp = isTruthyFlag(named[`${prefix}dnp`]) || isFalsyFlag(named[`${prefix}played`]);
        members.push({ nickname: nick, pageTitle, isCoach: true, isSub: false, played: !dnp });
      }

      for (let slot = 1; slot <= 3; slot += 1) {
        const nick = decodeHtmlEntities(named[`s${slot}`] ?? '');
        if (!nick || nick.toUpperCase() === 'TBD') continue;
        const pageTitle = cleanWikiLinkTarget(named[`${slot}link`] ?? named[`s${slot}link`] ?? nick);
        const dnp = isTruthyFlag(named[`s${slot}dnp`]) || isFalsyFlag(named[`s${slot}played`]);
        // In Liquipedia TeamCards, unused subs consistently have s1dnp=true.
        members.push({ nickname: nick, pageTitle, isCoach: false, isSub: true, played: !dnp });
      }

      if (members.some((m) => m.played)) {
        teams.push({ team, seedTier: chunk.seedTier, members });
      }
    }
  }

  return teams;
}

/**
 * Extracts the Liquipedia subpage title for a post-2021 Major's Top-16 Swiss stage
 * (Legends Stage / Elimination Stage / Stage 3) from its `==Results==` section.
 */
export function extractMajorTop16Subpage(wikitext, majorPageTitle) {
  const section = extractSection(wikitext, 'Results');
  if (!section) return null;

  const patterns = [
    /\{\{\s*ShowStandings\s*\|[^}]*?\bpage\s*=\s*([^|}\n]+(?:Legends Stage|Elimination Stage|Stage 3))/i,
    /\{\{\s*#section\s*:\s*([^|}\n]+(?:Legends Stage|Elimination Stage|Stage 3))\s*\|/i,
    /\[\[([^|\]]*(?:Legends Stage|Elimination Stage|Stage 3))(?:\|[^\]]*)?\]\]/i,
  ];

  for (const pattern of patterns) {
    const match = pattern.exec(section);
    if (!match) continue;
    let raw = match[1].trim().replace(/_/g, ' ');
    raw = raw.replace(/\{\{\s*PAGENAME\s*\}\}/gi, majorPageTitle);
    if (raw.startsWith('/')) {
      raw = `${majorPageTitle}${raw}`;
    }
    return decodeHtmlEntities(raw);
  }

  return null;
}

/**
 * Extracts raw team names/abbreviations appearing in `{{TeamOpponent|...}}` /
 * `{{Opponent|...}}` templates on a Major stage subpage.
 */
export function parseMajorTop16Teams(wikitext) {
  const clean = stripHtmlComments(wikitext);
  const opps = extractTemplates(clean, ['TeamOpponent', 'Opponent']);
  const names = new Set();

  for (const opp of opps) {
    const { positional, named } = parseTemplateArgs(opp.body);
    const raw = named.team ?? positional[0] ?? '';
    const name = stripRefsAndFormatting(cleanWikiLinkTarget(raw));
    if (!name) continue;
    const upper = name.toUpperCase();
    if (upper === 'TBD' || upper === 'BYE') continue;
    names.add(name);
  }

  return [...names];
}

export function parseMajorInfobox(wikitext) {
  const clean = stripHtmlComments(wikitext);
  const templates = extractTemplates(clean, ['Infobox league']);
  if (templates.length === 0) {
    return { name: '', startDate: '', year: 0 };
  }
  const { named } = parseTemplateArgs(templates[0].body);
  const name = stripRefsAndFormatting(named.name ?? '');
  const startDate = (named.sdate ?? '').trim();
  const year = Number(startDate.slice(0, 4)) || 0;
  return { name, startDate, year };
}

/**
 * Extracts all `{ pageTitle, year }` entries from HLTV/Top 20 Players (2013+).
 */
export function parseHltvTop20Entries(wikitext) {
  const clean = stripHtmlComments(wikitext);
  const entries = [];
  // Match lines like `|{{Flag|fr}} Mathieu "'''[[ZywOo]]'''" Herbaut` or `[[Page|Display]]`
  // Only inside year tables from 2013 onward (skip 2010, 2011 CS 1.6 years).
  const yearSections = clean.split(/(?======\s*\d{4}\s*=====|===\s*\d{4}\s*===|!\s*colspan\s*=\s*4\s*\|)/i);

  for (const chunk of yearSections) {
    const yearMatch = /\b(20\d{2})\b/.exec(chunk.slice(0, 120));
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    if (year < 2013) continue;

    // Extract player links on rows that start with Flag template
    const rowPattern = /\|[^\n]*\{\{Flag\|[^}]+\}\}[^\n]*\[\[([^|\]]+)(?:\|[^\]]*)?\]\]/gi;
    let match;
    while ((match = rowPattern.exec(chunk)) !== null) {
      const target = cleanWikiLinkTarget(match[1]);
      if (target && !target.startsWith('File:') && !target.startsWith('Category:')) {
        entries.push({ pageTitle: target, year });
      }
    }
  }

  return entries;
}
