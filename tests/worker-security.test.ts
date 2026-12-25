import { describe, expect, it } from 'vitest';
import { getServerGameAdapter } from '../worker/adapters';
import {
  createCryptoIdGenerator,
  createCryptoRng,
  isAllowedOrigin,
  isAllowedReadApiRequest,
  resolveRoomLocationHint,
} from '../worker/security';

describe('worker security guards and server adapter registry', () => {
  it('enforces strict origin allowlists for mutations, WebSockets, and read APIs', () => {
    const prod = 'https://play.66666657.xyz';
    const localVite = 'http://localhost:5173';
    const localWrangler = 'http://127.0.0.1:8787';

    expect(isAllowedOrigin(prod, prod)).toBe(true);
    expect(isAllowedOrigin(localVite, localWrangler)).toBe(true);
    expect(isAllowedOrigin(localWrangler, localWrangler)).toBe(true);

    expect(isAllowedOrigin(null, prod)).toBe(false);
    expect(isAllowedOrigin('https://evil.example', prod)).toBe(false);
    expect(isAllowedOrigin('https://play.66666657.xyz.evil.example', prod)).toBe(false);
    expect(isAllowedOrigin(localVite, prod)).toBe(false);

    expect(isAllowedReadApiRequest(null, 'same-origin', prod)).toBe(true);
    expect(isAllowedReadApiRequest(null, null, prod)).toBe(true);
    expect(isAllowedReadApiRequest(null, 'cross-site', prod)).toBe(false);
    expect(isAllowedReadApiRequest('https://evil.example', 'cross-site', prod)).toBe(false);
  });

  it('selects apac locationHint for Asian or unknown continents and default elsewhere', () => {
    expect(resolveRoomLocationHint('AS')).toBe('apac');
    expect(resolveRoomLocationHint(undefined)).toBe('apac');
    expect(resolveRoomLocationHint(null)).toBe('apac');
    expect(resolveRoomLocationHint('EU')).toBeUndefined();
    expect(resolveRoomLocationHint('NA')).toBeUndefined();
  });

  it('generates high-entropy player IDs, 256-bit seatTokens, and bounded crypto RNG values', () => {
    const ids = createCryptoIdGenerator();
    const id1 = ids.nextPlayerId();
    const id2 = ids.nextPlayerId();
    const tok1 = ids.nextSeatToken();
    const tok2 = ids.nextSeatToken();

    expect(id1).toMatch(/^p_[0-9a-f]{12}$/);
    expect(id2).not.toBe(id1);
    expect(tok1).toMatch(/^[0-9a-f]{64}$/);
    expect(tok2).not.toBe(tok1);

    const rng = createCryptoRng();
    for (let i = 0; i < 20; i += 1) {
      const value = rng();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('registers cs-guess adapter as an isolate singleton and returns null for unknown games', () => {
    const first = getServerGameAdapter('cs-guess');
    const second = getServerGameAdapter('cs-guess');

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(first?.gameId).toBe('cs-guess');
    expect(first?.minPlayers).toBe(2);
    expect(first?.maxPlayers).toBe(8);
    expect(first?.getDataAsOf().length).toBeGreaterThan(0);
    expect(getServerGameAdapter('unknown-game')).toBeNull();
  });
});
