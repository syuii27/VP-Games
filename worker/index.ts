import {
  buildProbeRoomName,
  isAllowedApiRequest,
  isAllowedOrigin,
  parseProbeHint,
  type ProbeLocationHint,
} from './probeConfig';

export { GameRoom } from './room-do';

function getProbeStub(env: Env, hint: ProbeLocationHint): { stub: DurableObjectStub; roomName: string } {
  const roomName = buildProbeRoomName(hint);
  const id = env.GAME_ROOM.idFromName(roomName);
  const stub =
    hint === 'apac'
      ? env.GAME_ROOM.get(id, { locationHint: 'apac' })
      : env.GAME_ROOM.get(id);
  return { stub, roomName };
}

function buildInternalProbeHeaders(request: Request, roomName: string): Headers {
  const headers = new Headers();
  const upgrade = request.headers.get('Upgrade');
  if (upgrade) {
    headers.set('Upgrade', upgrade);
  }
  const cf = request.cf as { colo?: unknown; country?: unknown } | undefined;
  if (typeof cf?.colo === 'string' && cf.colo.length > 0) {
    headers.set('X-VP-Edge-Colo', cf.colo);
  }
  if (typeof cf?.country === 'string' && cf.country.length > 0) {
    headers.set('X-VP-Edge-Country', cf.country);
  }
  headers.set('X-VP-Room-Name', roomName);
  return headers;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/probe') {
      if (request.method !== 'GET') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const origin = request.headers.get('Origin');
      const secFetchSite = request.headers.get('Sec-Fetch-Site');
      if (!isAllowedApiRequest(origin, secFetchSite, url.origin)) {
        return new Response('Forbidden', { status: 403 });
      }
      const hint = parseProbeHint(url.searchParams.get('hint'));
      const { stub, roomName } = getProbeStub(env, hint);
      const internalUrl = `https://probe.internal/internal/probe-info?hint=${hint}`;
      return stub.fetch(internalUrl, {
        method: 'GET',
        headers: buildInternalProbeHeaders(request, roomName),
      });
    }

    if (url.pathname === '/ws/probe') {
      if (request.method !== 'GET') {
        return new Response('Method Not Allowed', { status: 405 });
      }
      const origin = request.headers.get('Origin');
      if (!isAllowedOrigin(origin, url.origin)) {
        return new Response('Forbidden Origin', { status: 403 });
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }
      const hint = parseProbeHint(url.searchParams.get('hint'));
      const { stub, roomName } = getProbeStub(env, hint);
      const internalUrl = `https://probe.internal/internal/probe-ws?hint=${hint}`;
      return stub.fetch(internalUrl, {
        method: 'GET',
        headers: buildInternalProbeHeaders(request, roomName),
      });
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
