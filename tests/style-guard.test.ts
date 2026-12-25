import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DAY_TOKENS,
  NIGHT_TOKENS,
  TOKEN_NAMES,
} from '../src/styles/tokens';

const SRC_ROOT = resolve(process.cwd(), 'src');
const TOKENS_FILE = resolve(SRC_ROOT, 'styles', 'tokens.ts');
const HEX_COLOR_PATTERN = /#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/g;

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('style and architecture static guards', () => {
  it('forbids hex color literals outside src/styles/tokens.ts', () => {
    const violations: string[] = [];
    for (const filePath of walkFiles(SRC_ROOT)) {
      if (filePath === TOKENS_FILE) {
        continue;
      }
      const content = readFileSync(filePath, 'utf8');
      const matches = content.match(HEX_COLOR_PATTERN);
      if (matches) {
        violations.push(`${relative(SRC_ROOT, filePath)}: ${matches.join(', ')}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps day and night semantic token keys identical', () => {
    expect(Object.keys(DAY_TOKENS).sort()).toEqual([...TOKEN_NAMES].sort());
    expect(Object.keys(NIGHT_TOKENS).sort()).toEqual([...TOKEN_NAMES].sort());
  });

  it('keeps playroom decoupled from concrete game modules and vice versa', () => {
    const playroomDir = resolve(SRC_ROOT, 'playroom');
    const gamesDir = resolve(SRC_ROOT, 'games');
    const violations: string[] = [];

    for (const filePath of walkFiles(playroomDir)) {
      const content = readFileSync(filePath, 'utf8');
      if (/from\s+['"][^'"]*games\/(?!registry['"])/.test(content)) {
        violations.push(`playroom imports concrete game: ${relative(SRC_ROOT, filePath)}`);
      }
    }

    for (const filePath of walkFiles(gamesDir)) {
      const content = readFileSync(filePath, 'utf8');
      if (/from\s+['"][^'"]*playroom/.test(content)) {
        violations.push(`game imports playroom: ${relative(SRC_ROOT, filePath)}`);
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps zod out of runtime application modules', () => {
    const violations: string[] = [];
    for (const filePath of walkFiles(SRC_ROOT)) {
      const rel = relative(SRC_ROOT, filePath).replaceAll('\\', '/');
      if (rel.endsWith('/schema.ts')) {
        continue;
      }
      const content = readFileSync(filePath, 'utf8');
      if (/from\s+['"]zod['"]/.test(content)) {
        violations.push(`runtime zod import: ${rel}`);
      }
      if (/import\s+(?!type\b)[^;]*from\s+['"][^'"]*\/schema['"]/.test(content)) {
        violations.push(`non-type schema import: ${rel}`);
      }
    }
    expect(violations).toEqual([]);
  });

  it('keeps game engine modules pure (no React, DOM, localStorage, or implicit clock/rng)', () => {
    const engineDir = resolve(SRC_ROOT, 'games', 'cs-guess', 'engine');
    const violations: string[] = [];
    const forbidden = [
      { label: 'react import', pattern: /from\s+['"]react/ },
      { label: 'window/document/localStorage', pattern: /\b(?:window|document|localStorage)\b/ },
      { label: 'Math.random', pattern: /\bMath\.random\s*\(/ },
      { label: 'Date.now', pattern: /\bDate\.now\s*\(/ },
    ];

    for (const filePath of walkFiles(engineDir)) {
      const rel = relative(SRC_ROOT, filePath).replaceAll('\\', '/');
      const content = readFileSync(filePath, 'utf8');
      for (const rule of forbidden) {
        if (rule.pattern.test(content)) {
          violations.push(`${rel}: forbidden ${rule.label}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps worker modules free of zod, React, and browser DOM globals', () => {
    const workerDir = resolve(process.cwd(), 'worker');
    const violations: string[] = [];
    const forbidden = [
      { label: 'zod import', pattern: /from\s+['"]zod['"]/ },
      { label: 'react import', pattern: /from\s+['"]react/ },
      { label: 'window/document/localStorage', pattern: /\b(?:window|document|localStorage)\b/ },
    ];

    for (const filePath of walkFiles(workerDir)) {
      if (!filePath.endsWith('.ts') || filePath.endsWith('.d.ts')) {
        continue;
      }
      const rel = relative(workerDir, filePath).replaceAll('\\', '/');
      const content = readFileSync(filePath, 'utf8');
      for (const rule of forbidden) {
        if (rule.pattern.test(content)) {
          violations.push(`${rel}: forbidden ${rule.label}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps shared multiplayer core and game multiplayer adapters pure', () => {
    const sharedDirs = [
      resolve(SRC_ROOT, 'multiplayer'),
      resolve(SRC_ROOT, 'games', 'cs-guess', 'multiplayer'),
    ];
    const violations: string[] = [];
    const forbidden = [
      { label: 'react import', pattern: /from\s+['"]react/ },
      { label: 'cloudflare import', pattern: /from\s+['"]cloudflare:/ },
      { label: 'window/document/localStorage/sessionStorage', pattern: /\b(?:window|document|localStorage|sessionStorage)\b/ },
      { label: 'Math.random', pattern: /\bMath\.random\s*\(/ },
      { label: 'Date.now', pattern: /\bDate\.now\s*\(/ },
    ];

    for (const dir of sharedDirs) {
      for (const filePath of walkFiles(dir)) {
        const rel = relative(SRC_ROOT, filePath).replaceAll('\\', '/');
        if (rel === 'multiplayer/client.ts') {
          continue;
        }
        const content = readFileSync(filePath, 'utf8');
        for (const rule of forbidden) {
          if (rule.pattern.test(content)) {
            violations.push(`${rel}: forbidden ${rule.label}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
