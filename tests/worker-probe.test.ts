import { describe, expect, it } from 'vitest';
import { getServerCsGuessProbeSummary } from '../worker/csGuessServerData';
import {
  MAX_PROBE_MESSAGE_BYTES,
  buildProbeRoomName,
  isAllowedApiRequest,
  isAllowedOrigin,
  parseProbeClientMessage,
  parseProbeHint,
} from '../worker/probeConfig';

describe('worker probe configuration and security guards', () => {
  it('restricts location hints and room names to fixed read-only probe slots', () => {
    expect(parseProbeHint(null)).toBe('default');
    expect(parseProbeHint('default')).toBe('default');
    expect(parseProbeHint('apac')).toBe('apac');
    expect(parseProbeHint('wnam')).toBe('default');
    expect(parseProbeHint('../evil')).toBe('default');

    expect(buildProbeRoomName('default')).toBe('probe-default');
    expect(buildProbeRoomName('apac')).toBe('probe-apac');
  });

  it('enforces origin allowlist for WebSocket and API probe endpoints', () => {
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

    expect(isAllowedApiRequest(null, 'same-origin', prod)).toBe(true);
    expect(isAllowedApiRequest(null, null, prod)).toBe(true);
    expect(isAllowedApiRequest(null, 'cross-site', prod)).toBe(false);
    expect(isAllowedApiRequest('https://evil.example', 'cross-site', prod)).toBe(false);
    expect(isAllowedApiRequest(prod, 'same-origin', prod)).toBe(true);
  });

  it('validates and bounds incoming probe client messages', () => {
    expect(parseProbeClientMessage(JSON.stringify({ type: 'bench' }))).toEqual({
      type: 'bench',
    });
    expect(
      parseProbeClientMessage(JSON.stringify({ type: 'echo', seq: 3, sentAt: 1700000000000 })),
    ).toEqual({
      type: 'echo',
      seq: 3,
      sentAt: 1700000000000,
    });

    expect(parseProbeClientMessage('')).toBeNull();
    expect(parseProbeClientMessage('not-json')).toBeNull();
    expect(parseProbeClientMessage(JSON.stringify({ type: 'echo', seq: -1, sentAt: 1 }))).toBeNull();
    expect(parseProbeClientMessage(JSON.stringify({ type: 'unknown' }))).toBeNull();
    expect(parseProbeClientMessage('x'.repeat(MAX_PROBE_MESSAGE_BYTES + 1))).toBeNull();
  });

  it('prepares and caches the server cs-guess dataset index cleanly', () => {
    const first = getServerCsGuessProbeSummary();
    const second = getServerCsGuessProbeSummary();

    expect(first.isolateWarm).toBe(false);
    expect(second.isolateWarm).toBe(true);
    expect(first.activePoolSize).toBeGreaterThanOrEqual(200);
    expect(first.totalPlayers).toBeGreaterThanOrEqual(first.activePoolSize);
    expect(first.totalTeams).toBeGreaterThan(0);
    expect(first.dataAsOf.length).toBeGreaterThan(0);
    expect(first.coldInitMs).toBeGreaterThanOrEqual(0);
    expect(first.sampleEvalMs).toBeGreaterThanOrEqual(0);
  });
});
