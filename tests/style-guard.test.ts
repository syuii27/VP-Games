import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DAY_TOKENS,
  NIGHT_TOKENS,
  TOKEN_NAMES,
} from '../src/styles/tokens';

const REPO_ROOT = process.cwd();
const SRC_ROOT = resolve(REPO_ROOT, 'src');
const WORKER_ROOT = resolve(REPO_ROOT, 'worker');
const TESTS_ROOT = resolve(REPO_ROOT, 'tests');
const DOCS_ROOT = resolve(REPO_ROOT, 'docs');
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
    const violations: string[] = [];
    const forbidden = [
      { label: 'zod import', pattern: /from\s+['"]zod['"]/ },
      { label: 'react import', pattern: /from\s+['"]react/ },
      { label: 'window/document/localStorage', pattern: /\b(?:window|document|localStorage)\b/ },
    ];

    for (const filePath of walkFiles(WORKER_ROOT)) {
      if (!filePath.endsWith('.ts') || filePath.endsWith('.d.ts')) {
        continue;
      }
      const rel = relative(WORKER_ROOT, filePath).replaceAll('\\', '/');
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

  it('forbids unused CSS Module classes across src/', () => {
    const tsFiles = [...walkFiles(SRC_ROOT), ...walkFiles(TESTS_ROOT)]
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .map((f) => ({ path: f, content: readFileSync(f, 'utf8') }));

    const violations: string[] = [];
    for (const cssPath of walkFiles(SRC_ROOT).filter((f) => f.endsWith('.module.css'))) {
      const css = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const withoutDecls = css.replace(/\{[^{}]*\}/g, ' ');
      const classes = [
        ...new Set(
          [...withoutDecls.matchAll(/(?<![a-zA-Z0-9_-])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)].map(
            (m) => m[1]!,
          ),
        ),
      ];
      const cssName = basename(cssPath);
      const importerCode = tsFiles
        .filter((f) => f.content.includes(cssName))
        .map((f) => f.content)
        .join('\n');

      for (const cls of classes) {
        if (!new RegExp(`\\.${cls}\\b|\\['${cls}'\\]|\\["${cls}"\\]`).test(importerCode)) {
          violations.push(`${relative(REPO_ROOT, cssPath).replaceAll('\\', '/')}: .${cls}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('forbids dead source files and unreferenced value exports across src/ and worker/', () => {
    const codeFiles = [...walkFiles(SRC_ROOT), ...walkFiles(WORKER_ROOT), ...walkFiles(TESTS_ROOT)]
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts'))
      .map((f) => ({ path: f, content: readFileSync(f, 'utf8') }));

    const entryFiles = new Set([
      resolve(SRC_ROOT, 'main.tsx'),
      resolve(WORKER_ROOT, 'index.ts'),
    ]);
    const allRefsText = [
      ...codeFiles.map((f) => f.content),
      readFileSync(resolve(REPO_ROOT, 'index.html'), 'utf8'),
      readFileSync(resolve(REPO_ROOT, 'wrangler.jsonc'), 'utf8'),
    ].join('\n');

    const violations: string[] = [];
    const runtimeFiles = [...walkFiles(SRC_ROOT), ...walkFiles(WORKER_ROOT)].filter(
      (f) => /\.(ts|tsx|css|json)$/.test(f) && !f.endsWith('.d.ts'),
    );
    for (const filePath of runtimeFiles) {
      if (entryFiles.has(filePath)) continue;
      const base = basename(filePath).replace(/\.(ts|tsx)$/, '');
      const needle = base === 'index' ? basename(dirname(filePath)) : base;
      if (!allRefsText.includes(needle)) {
        violations.push(`unreferenced file: ${relative(REPO_ROOT, filePath).replaceAll('\\', '/')}`);
      }
    }

    for (const { path: filePath, content } of codeFiles) {
      if (filePath.startsWith(TESTS_ROOT) || filePath.endsWith('schema.ts')) continue;
      for (const match of content.matchAll(
        /^export\s+(?:async\s+)?(?:function|const|class)\s+([A-Za-z0-9_]+)/gm,
      )) {
        const symbol = match[1]!;
        const usedElsewhere = codeFiles.some(
          (other) => other.path !== filePath && new RegExp(`\\b${symbol}\\b`).test(other.content),
        );
        if (!usedElsewhere) {
          violations.push(
            `unused export: ${relative(REPO_ROOT, filePath).replaceAll('\\', '/')} -> ${symbol}`,
          );
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('keeps Markdown links, documented repo paths, doc registration, and preview images valid', () => {
    const docMdFiles = walkFiles(DOCS_ROOT).filter((f) => f.endsWith('.md'));
    const allMdFiles = [
      resolve(REPO_ROOT, 'README.md'),
      resolve(REPO_ROOT, 'AGENTS.md'),
      resolve(REPO_ROOT, 'CLAUDE.md'),
      ...docMdFiles,
    ];
    const pkgScripts = new Set(
      Object.keys(
        (JSON.parse(readFileSync(resolve(REPO_ROOT, 'package.json'), 'utf8')) as {
          scripts?: Record<string, string>;
        }).scripts ?? {},
      ),
    );
    const violations: string[] = [];
    const mdContents = new Map<string, string>();

    for (const mdPath of allMdFiles) {
      const content = readFileSync(mdPath, 'utf8');
      mdContents.set(mdPath, content);
      const relMd = relative(REPO_ROOT, mdPath).replaceAll('\\', '/');

      for (const match of content.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
        const target = match[1]!.split('#')[0] ?? '';
        if (!target || /^https?:|^mailto:/.test(target)) continue;
        const resolved = resolve(dirname(mdPath), target);
        if (!existsSync(resolved)) {
          violations.push(`broken link in ${relMd}: ${match[1]}`);
        }
      }

      for (const match of content.matchAll(
        /`((?:src|worker|docs|tests|tools|public)\/[A-Za-z0-9_./-]+)`/g,
      )) {
        const refPath = match[1]!;
        if (refPath.includes('<') || refPath.includes('*')) continue;
        if (!existsSync(resolve(REPO_ROOT, refPath))) {
          violations.push(`missing documented path in ${relMd}: ${refPath}`);
        }
      }

      for (const match of content.matchAll(/\bnpm run ([a-zA-Z0-9:_-]+)/g)) {
        const scriptName = match[1]!;
        if (!pkgScripts.has(scriptName)) {
          violations.push(`unknown npm script in ${relMd}: npm run ${scriptName}`);
        }
      }
    }

    const agentsText = mdContents.get(resolve(REPO_ROOT, 'AGENTS.md')) ?? '';
    const readmeText = mdContents.get(resolve(REPO_ROOT, 'README.md')) ?? '';
    for (const docPath of docMdFiles) {
      const relDoc = relative(REPO_ROOT, docPath).replaceAll('\\', '/');
      if (!agentsText.includes(relDoc)) {
        violations.push(`unregistered doc in AGENTS.md: ${relDoc}`);
      }
      if (basename(docPath) !== 'progress.md' && !readmeText.includes(relDoc)) {
        violations.push(`unlinked doc in README.md: ${relDoc}`);
      }
    }

    const imagesDir = resolve(DOCS_ROOT, 'images');
    if (existsSync(imagesDir)) {
      const allMdCombined = [...mdContents.values()].join('\n');
      for (const imgPath of walkFiles(imagesDir)) {
        const imgName = basename(imgPath);
        if (!allMdCombined.includes(imgName)) {
          violations.push(`unreferenced image in docs/images: ${imgName}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
