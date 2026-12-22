import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const API_ENDPOINT = 'https://liquipedia.net/counterstrike/api.php';
const USER_AGENT =
  'VP-Games-RosterSync/1.0 (https://github.com/vp-games; non-commercial CS roster fact sync)';
const BATCH_SIZE = 50;
const MIN_DELAY_MS = 2300;
const CACHE_DIR = resolve(process.cwd(), 'tmp', 'liquipedia-cache');
const INDEX_PATH = join(CACHE_DIR, '_index.json');

let lastRequestTime = 0;

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function normalizeTitleKey(title) {
  const trimmed = title.trim().replace(/_/g, ' ');
  if (!trimmed) return '';
  return trimmed[0].toUpperCase() + trimmed.slice(1);
}

function cacheFilePath(canonicalTitle) {
  const hash = createHash('sha256').update(canonicalTitle).digest('hex').slice(0, 16);
  const safe = canonicalTitle.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
  return join(CACHE_DIR, `${safe}_${hash}.json`);
}

function loadIndex() {
  if (!existsSync(INDEX_PATH)) {
    return { redirects: {}, missing: {} };
  }
  return JSON.parse(readFileSync(INDEX_PATH, 'utf8'));
}

function saveIndex(index) {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(INDEX_PATH, JSON.stringify(index, null, 2));
}

async function fetchBatchFromApi(titles) {
  const elapsed = Date.now() - lastRequestTime;
  if (lastRequestTime > 0 && elapsed < MIN_DELAY_MS) {
    await sleep(MIN_DELAY_MS - elapsed);
  }
  lastRequestTime = Date.now();

  const params = new URLSearchParams({
    action: 'query',
    prop: 'revisions',
    rvprop: 'content',
    rvslots: 'main',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    titles: titles.join('|'),
  });

  const url = `${API_ENDPOINT}?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Encoding': 'gzip',
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    throw new Error(`Liquipedia API HTTP ${res.status} for batch starting "${titles[0]}"`);
  }

  return res.json();
}

async function fetchRedirectsBatchFromApi(titles) {
  const elapsed = Date.now() - lastRequestTime;
  if (lastRequestTime > 0 && elapsed < MIN_DELAY_MS) {
    await sleep(MIN_DELAY_MS - elapsed);
  }
  lastRequestTime = Date.now();

  const params = new URLSearchParams({
    action: 'query',
    redirects: '1',
    format: 'json',
    formatversion: '2',
    titles: titles.join('|'),
  });

  const url = `${API_ENDPOINT}?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Encoding': 'gzip',
    },
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    throw new Error(`Liquipedia API HTTP ${res.status} for redirect batch "${titles[0]}"`);
  }

  return res.json();
}

/**
 * Resolves MediaWiki redirects for an arbitrary list of page titles without
 * downloading full page revisions. Results are persisted in `_index.json`.
 * Returns Map<rawTitle, canonicalTitle>.
 */
export async function resolveLiquipediaRedirects(rawTitles) {
  mkdirSync(CACHE_DIR, { recursive: true });
  const index = loadIndex();
  if (!index.resolved) {
    index.resolved = {};
  }

  const toQuery = [];
  const seen = new Set();
  for (const raw of rawTitles) {
    const key = normalizeTitleKey(raw);
    if (!key) continue;
    if (index.resolved[key]) continue;
    if (!seen.has(key)) {
      seen.add(key);
      toQuery.push(key);
    }
  }

  for (let i = 0; i < toQuery.length; i += BATCH_SIZE) {
    const batch = toQuery.slice(i, i + BATCH_SIZE);
    const data = await fetchRedirectsBatchFromApi(batch);

    const normalizedMap = new Map();
    for (const item of data.query?.normalized ?? []) {
      normalizedMap.set(item.from, item.to);
    }
    const redirectMap = new Map();
    for (const item of data.query?.redirects ?? []) {
      redirectMap.set(item.from, item.to);
    }
    const missingSet = new Set();
    for (const page of data.query?.pages ?? []) {
      if (page.missing) {
        missingSet.add(page.title);
      }
    }

    for (const reqKey of batch) {
      const step1 = normalizedMap.get(reqKey) ?? reqKey;
      const finalTitle = redirectMap.get(step1) ?? step1;
      index.resolved[reqKey] = finalTitle;
      if (finalTitle !== reqKey) {
        index.redirects[reqKey] = finalTitle;
      }
      if (missingSet.has(finalTitle)) {
        index.missing[finalTitle] = true;
      }
    }

    saveIndex(index);
  }

  const result = new Map();
  for (const raw of rawTitles) {
    const key = normalizeTitleKey(raw);
    if (!key) continue;
    result.set(raw, index.resolved[key] ?? index.redirects[key] ?? key);
  }
  return result;
}

/**
 * Batch-fetches Liquipedia pages with disk caching under `tmp/liquipedia-cache/`
 * and rate limiting >= 2.3s between API calls.
 * Returns a Map from requested title -> `{ canonicalTitle, content, missing }`.
 */
export async function fetchLiquipediaPages(rawTitles, options = {}) {
  const forceRefresh = Boolean(options.forceRefresh);
  mkdirSync(CACHE_DIR, { recursive: true });
  const index = loadIndex();
  const result = new Map();
  const toFetch = [];
  const seenNormalized = new Set();

  for (const rawTitle of rawTitles) {
    const key = normalizeTitleKey(rawTitle);
    if (!key) continue;

    if (!forceRefresh) {
      const target = index.redirects[key] ?? key;
      if (index.missing[target]) {
        result.set(rawTitle, { canonicalTitle: target, content: '', missing: true });
        continue;
      }
      const file = cacheFilePath(target);
      if (existsSync(file)) {
        const cached = JSON.parse(readFileSync(file, 'utf8'));
        result.set(rawTitle, cached);
        continue;
      }
    }

    if (!seenNormalized.has(key)) {
      seenNormalized.add(key);
      toFetch.push(key);
    }
  }

  for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
    const batch = toFetch.slice(i, i + BATCH_SIZE);
    const data = await fetchBatchFromApi(batch);

    const normalizedMap = new Map();
    for (const item of data.query?.normalized ?? []) {
      normalizedMap.set(item.from, item.to);
    }
    const redirectMap = new Map();
    for (const item of data.query?.redirects ?? []) {
      redirectMap.set(item.from, item.to);
    }

    for (const reqKey of batch) {
      const step1 = normalizedMap.get(reqKey) ?? reqKey;
      const finalTitle = redirectMap.get(step1) ?? step1;
      if (finalTitle !== reqKey) {
        index.redirects[reqKey] = finalTitle;
      }
    }

    for (const page of data.query?.pages ?? []) {
      const canonicalTitle = page.title;
      const missing = Boolean(page.missing);
      const content = page.revisions?.[0]?.slots?.main?.content ?? '';
      const record = { canonicalTitle, content, missing };
      if (missing) {
        index.missing[canonicalTitle] = true;
      } else {
        delete index.missing[canonicalTitle];
        writeFileSync(cacheFilePath(canonicalTitle), JSON.stringify(record));
      }
    }

    saveIndex(index);
  }

  for (const rawTitle of rawTitles) {
    if (result.has(rawTitle)) continue;
    const key = normalizeTitleKey(rawTitle);
    if (!key) continue;
    const target = index.redirects[key] ?? key;
    if (index.missing[target]) {
      result.set(rawTitle, { canonicalTitle: target, content: '', missing: true });
      continue;
    }
    const file = cacheFilePath(target);
    if (existsSync(file)) {
      result.set(rawTitle, JSON.parse(readFileSync(file, 'utf8')));
    } else {
      result.set(rawTitle, { canonicalTitle: target, content: '', missing: true });
    }
  }

  return result;
}
