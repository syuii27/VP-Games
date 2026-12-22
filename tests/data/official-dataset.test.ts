import { describe, expect, it } from 'vitest';
import { CS_GUESS_DATASET } from '../../src/games/cs-guess/data';
import { DEFAULT_POOL_CONFIG } from '../../src/games/cs-guess/poolConfig';
import { validateRosterDataset } from '../../src/games/cs-guess/schema';

describe('official singapore-2026 cs-guess roster dataset', () => {
  it('passes full schema, referential integrity, disambiguation, and pool size validation', () => {
    const result = validateRosterDataset(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    if (!result.ok) {
      throw new Error(`Official dataset validation failed:\n${result.errors.join('\n')}`);
    }
    expect(result.dataset.meta.dataAsOf).toBe('singapore-2026');
    expect(result.dataset.majors.length).toBe(25);
    expect(result.activePool.players.length).toBeGreaterThanOrEqual(250);
    expect(result.activePool.subpool1Ids.size).toBeGreaterThanOrEqual(150);
    expect(result.activePool.subpool2Ids.size).toBeGreaterThanOrEqual(100);
  });

  it('keeps expected Singapore 2026 champions and iconic veterans in active pool', () => {
    const result = validateRosterDataset(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const byId = new Map(result.activePool.players.map((p) => [p.id, p]));
    expect(byId.get('zywoo')?.majorChampionships).toBe(3);
    expect(byId.get('fallen')?.majorChampionships).toBe(3);
    expect(byId.get('molodoy')?.majorChampionships).toBe(1);
    expect(byId.get('niko')?.majorChampionships).toBe(1);
    expect(byId.get('zonic')?.majorChampionships).toBe(6);
    expect(byId.get('dupreeh')?.isActive).toBe(false);
    expect(byId.get('s1mple')?.role).toBe('AWPer');
    expect(byId.get('cadian')?.role).toBe('AWPer');
    expect(byId.get('maddened')?.nationality).toBe('RU');
    // Verified bug-audit fixes on roles, active status, and org alias merges
    expect(byId.get('k0nfig')?.role).toBe('Rifler');
    expect(byId.get('coldzera')?.role).toBe('Rifler');
    expect(byId.get('fnx')?.role).toBe('Rifler');
    expect(byId.get('valens')?.role).toBe('Coach');
    expect(byId.get('oskar')?.isActive).toBe(true);
    expect(byId.get('oskar')?.teamId).toBe('sinners-esports');
    expect(byId.get('nbk')?.teamId).toBe('phantom-esports');
    expect(byId.get('nicoodoz')?.teamId).toBe('phantom-esports');
    expect(byId.get('guardian')?.role).toBe('AWPer');
    expect(byId.get('skadoodle')?.isActive).toBe(false);
    expect(byId.get('smithzz')?.isActive).toBe(false);
    expect(byId.get('ax1le')?.teamId).toBe('1win-team');
    expect(byId.get('fame')?.teamId).toBe('1win-team');
    expect(byId.get('groove')?.teamId).toBe('1win-team');
    expect(byId.get('vuggo')?.teamHistory).not.toContain('global-loot');
    expect(byId.get('xtqzzz')?.teamHistory).not.toContain('esl-france');
    expect(byId.get('pita')?.teamHistory).not.toContain('playzone');
  });
});
