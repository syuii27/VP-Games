import type { IdGenerator } from '../src/multiplayer';

export const MAX_HTTP_BODY_BYTES = 2048;

const PRODUCTION_ORIGINS = new Set<string>(['https://play.66666657.xyz']);

function isLocalDevOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function isAllowedOrigin(origin: string | null, requestOrigin: string): boolean {
  if (!origin) {
    return false;
  }
  if (PRODUCTION_ORIGINS.has(origin)) {
    return true;
  }
  if (isLocalDevOrigin(origin) && isLocalDevOrigin(requestOrigin)) {
    return true;
  }
  return false;
}

export function isAllowedReadApiRequest(
  originHeader: string | null,
  secFetchSiteHeader: string | null,
  requestOrigin: string,
): boolean {
  if (originHeader !== null) {
    return isAllowedOrigin(originHeader, requestOrigin);
  }
  if (
    secFetchSiteHeader === null ||
    secFetchSiteHeader === 'same-origin' ||
    secFetchSiteHeader === 'none'
  ) {
    return PRODUCTION_ORIGINS.has(requestOrigin) || isLocalDevOrigin(requestOrigin);
  }
  return false;
}

/**
 * Hints Durable Object creation toward Asia-Pacific for Asian or unspecified origins,
 * while letting non-Asian creators default to their nearest Cloudflare region.
 */
export function resolveRoomLocationHint(continent: unknown): 'apac' | undefined {
  if (continent === undefined || continent === null || continent === '' || continent === 'AS') {
    return 'apac';
  }
  return undefined;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) {
    out += b.toString(16).padStart(2, '0');
  }
  return out;
}

export function createCryptoRng(): () => number {
  return () => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return (buf[0] ?? 0) / 0x1_0000_0000;
  };
}

export function createCryptoIdGenerator(): IdGenerator {
  return {
    nextPlayerId(): string {
      const buf = new Uint8Array(6);
      crypto.getRandomValues(buf);
      return `p_${bytesToHex(buf)}`;
    },
    nextSeatToken(): string {
      const buf = new Uint8Array(32);
      crypto.getRandomValues(buf);
      return bytesToHex(buf);
    },
  };
}
