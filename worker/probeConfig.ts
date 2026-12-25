export type ProbeLocationHint = 'default' | 'apac';

export const PROBE_PING_REQUEST = 'ping';
export const PROBE_PING_RESPONSE = 'pong';
export const MAX_PROBE_MESSAGE_BYTES = 1024;
export const MAX_PROBE_SOCKETS_PER_ROOM = 32;

const PRODUCTION_ORIGINS = new Set<string>(['https://play.66666657.xyz']);

export function parseProbeHint(raw: string | null): ProbeLocationHint {
  return raw === 'apac' ? 'apac' : 'default';
}

export function buildProbeRoomName(hint: ProbeLocationHint): string {
  return hint === 'apac' ? 'probe-apac' : 'probe-default';
}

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

export function isAllowedApiRequest(
  originHeader: string | null,
  secFetchSiteHeader: string | null,
  requestOrigin: string,
): boolean {
  if (originHeader !== null) {
    return isAllowedOrigin(originHeader, requestOrigin);
  }
  if (secFetchSiteHeader === null || secFetchSiteHeader === 'same-origin' || secFetchSiteHeader === 'none') {
    return PRODUCTION_ORIGINS.has(requestOrigin) || isLocalDevOrigin(requestOrigin);
  }
  return false;
}

export interface ProbeDatasetSummary {
  readonly dataAsOf: string;
  readonly totalPlayers: number;
  readonly totalTeams: number;
  readonly activePoolSize: number;
  readonly coldInitMs: number;
  readonly sampleEvalMs: number;
  readonly isolateWarm: boolean;
}

export interface ProbeApiPayload {
  readonly ok: true;
  readonly hint: ProbeLocationHint;
  readonly roomName: string;
  readonly edgeColo: string | null;
  readonly edgeCountry: string | null;
  readonly serverNow: number;
  readonly activeSockets: number;
  readonly dataset: ProbeDatasetSummary;
}

export type ProbeClientMessage =
  | { readonly type: 'echo'; readonly seq: number; readonly sentAt: number }
  | { readonly type: 'bench' };

export type ProbeServerMessage =
  | {
      readonly type: 'welcome';
      readonly hint: ProbeLocationHint;
      readonly edgeColo: string | null;
      readonly serverNow: number;
      readonly activeSockets: number;
      readonly dataset: ProbeDatasetSummary;
    }
  | {
      readonly type: 'echo_ack';
      readonly seq: number;
      readonly sentAt: number;
      readonly serverNow: number;
      readonly isolateWarm: boolean;
      readonly attachmentOk: boolean;
      readonly activeSockets: number;
    }
  | {
      readonly type: 'bench_ack';
      readonly serverNow: number;
      readonly dataset: ProbeDatasetSummary;
    }
  | {
      readonly type: 'error';
      readonly code: string;
    };

export function parseProbeClientMessage(raw: string): ProbeClientMessage | null {
  if (raw.length === 0 || raw.length > MAX_PROBE_MESSAGE_BYTES) {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) {
    return null;
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.type === 'bench') {
    return { type: 'bench' };
  }
  if (
    obj.type === 'echo' &&
    typeof obj.seq === 'number' &&
    Number.isInteger(obj.seq) &&
    obj.seq >= 0 &&
    typeof obj.sentAt === 'number' &&
    Number.isFinite(obj.sentAt)
  ) {
    return { type: 'echo', seq: obj.seq, sentAt: obj.sentAt };
  }
  return null;
}
