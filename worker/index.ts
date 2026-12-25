import { generateRoomCode, normalizeRoomCode } from '../src/multiplayer';
import { getServerGameAdapter } from './adapters';
import {
  MAX_HTTP_BODY_BYTES,
  createCryptoRng,
  isAllowedOrigin,
  isAllowedReadApiRequest,
  resolveRoomLocationHint,
} from './security';

export { GameRoom } from './room-do';

const MAX_CREATE_RETRIES = 3;
const ROOM_PATH_PATTERN = /^\/api\/rooms\/([^/]+)$/;
const ROOM_JOIN_PATH_PATTERN = /^\/api\/rooms\/([^/]+)\/join$/;
const ROOM_WS_PATH_PATTERN = /^\/ws\/rooms\/([^/]+)$/;

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { code, message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

function getClientRateKey(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'local';
}

async function readBoundedText(request: Request): Promise<string | null> {
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > MAX_HTTP_BODY_BYTES) {
      return null;
    }
  }
  const text = await request.text();
  if (text.length > MAX_HTTP_BODY_BYTES) {
    return null;
  }
  return text;
}

function getRoomStub(
  env: Env,
  roomCode: string,
  locationHint?: 'apac',
): DurableObjectStub {
  const id = env.GAME_ROOM.idFromName(roomCode);
  return locationHint ? env.GAME_ROOM.get(id, { locationHint }) : env.GAME_ROOM.get(id);
}

async function handleCreateRoom(request: Request, env: Env, url: URL): Promise<Response> {
  if (!isAllowedOrigin(request.headers.get('Origin'), url.origin)) {
    return jsonError(403, 'forbidden-origin', '禁止的请求来源。');
  }
  const rate = await env.ROOM_CREATE_LIMITER.limit({ key: getClientRateKey(request) });
  if (!rate.success) {
    return jsonError(429, 'rate-limited', '建房过于频繁，请稍后再试。');
  }

  const rawText = await readBoundedText(request);
  if (rawText === null) {
    return jsonError(413, 'payload-too-large', '请求体过大。');
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return jsonError(400, 'invalid-json', '无效的 JSON 请求体。');
  }

  const gameId = typeof body.gameId === 'string' ? body.gameId : '';
  if (!getServerGameAdapter(gameId)) {
    return jsonError(400, 'unknown-game', '不支持的游戏类型。');
  }

  const cf = request.cf as { continent?: unknown } | undefined;
  const locationHint = resolveRoomLocationHint(cf?.continent);
  const rng = createCryptoRng();

  for (let attempt = 0; attempt < MAX_CREATE_RETRIES; attempt += 1) {
    const roomCode = generateRoomCode(rng);
    const stub = getRoomStub(env, roomCode, locationHint);
    const res = await stub.fetch('https://room.internal/internal/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomCode,
        gameId,
        nickname: body.nickname,
        settings: body.settings,
        startDate: body.startDate,
      }),
    });
    if (res.status === 409) {
      continue;
    }
    return res;
  }

  return jsonError(503, 'room-allocation-failed', '暂时无法分配房间码，请重试。');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/api/rooms') {
      if (request.method !== 'POST') {
        return jsonError(405, 'method-not-allowed', '不支持的请求方法。');
      }
      return handleCreateRoom(request, env, url);
    }

    const summaryMatch = ROOM_PATH_PATTERN.exec(url.pathname);
    if (summaryMatch) {
      if (request.method !== 'GET') {
        return jsonError(405, 'method-not-allowed', '不支持的请求方法。');
      }
      if (
        !isAllowedReadApiRequest(
          request.headers.get('Origin'),
          request.headers.get('Sec-Fetch-Site'),
          url.origin,
        )
      ) {
        return jsonError(403, 'forbidden-origin', '禁止的请求来源。');
      }
      const roomCode = normalizeRoomCode(summaryMatch[1] ?? '');
      if (!roomCode) {
        return jsonError(400, 'invalid-room-code', '无效的 5 位房间码。');
      }
      const rate = await env.ROOM_ACCESS_LIMITER.limit({ key: getClientRateKey(request) });
      if (!rate.success) {
        return jsonError(429, 'rate-limited', '请求过于频繁，请稍后再试。');
      }
      const stub = getRoomStub(env, roomCode);
      return stub.fetch('https://room.internal/internal/summary', { method: 'GET' });
    }

    const joinMatch = ROOM_JOIN_PATH_PATTERN.exec(url.pathname);
    if (joinMatch) {
      if (request.method !== 'POST') {
        return jsonError(405, 'method-not-allowed', '不支持的请求方法。');
      }
      if (!isAllowedOrigin(request.headers.get('Origin'), url.origin)) {
        return jsonError(403, 'forbidden-origin', '禁止的请求来源。');
      }
      const roomCode = normalizeRoomCode(joinMatch[1] ?? '');
      if (!roomCode) {
        return jsonError(400, 'invalid-room-code', '无效的 5 位房间码。');
      }
      const rate = await env.ROOM_ACCESS_LIMITER.limit({ key: getClientRateKey(request) });
      if (!rate.success) {
        return jsonError(429, 'rate-limited', '加入房间过于频繁，请稍后再试。');
      }
      const rawText = await readBoundedText(request);
      if (rawText === null) {
        return jsonError(413, 'payload-too-large', '请求体过大。');
      }
      const stub = getRoomStub(env, roomCode);
      return stub.fetch('https://room.internal/internal/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: rawText,
      });
    }

    const wsMatch = ROOM_WS_PATH_PATTERN.exec(url.pathname);
    if (wsMatch) {
      if (request.method !== 'GET') {
        return jsonError(405, 'method-not-allowed', '不支持的请求方法。');
      }
      if (!isAllowedOrigin(request.headers.get('Origin'), url.origin)) {
        return new Response('Forbidden Origin', { status: 403 });
      }
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }
      const roomCode = normalizeRoomCode(wsMatch[1] ?? '');
      if (!roomCode) {
        return jsonError(400, 'invalid-room-code', '无效的 5 位房间码。');
      }
      const rate = await env.ROOM_ACCESS_LIMITER.limit({ key: getClientRateKey(request) });
      if (!rate.success) {
        return jsonError(429, 'rate-limited', '连接过于频繁，请稍后再试。');
      }
      const stub = getRoomStub(env, roomCode);
      return stub.fetch('https://room.internal/internal/ws', {
        method: 'GET',
        headers: { Upgrade: 'websocket' },
      });
    }

    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws/')) {
      return jsonError(404, 'not-found', '接口不存在。');
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
