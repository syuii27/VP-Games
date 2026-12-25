import { DurableObject } from 'cloudflare:workers';
import { isValidCalendarDate } from '../src/games/cs-guess/engine';
import {
  MAX_WS_MESSAGE_BYTES,
  MP_PROTOCOL_VERSION,
  WS_AUTH_TIMEOUT_MS,
  WS_CLOSE_CODE,
  WS_PING_REQUEST,
  WS_PING_RESPONSE,
  authenticateSeat,
  buildRoomViewSnapshot,
  computeNextAlarmAt,
  createRoomState,
  endRoomMatchEarly,
  handleRoomAction,
  joinRoom,
  leaveRoom,
  markSeatDisconnected,
  parseClientEnvelope,
  processRoomAlarms,
  returnRoomToLobby,
  setMemberNickname,
  startNextRoundOrMatch,
  switchMemberRole,
  updateRoomSettings,
  type CreateRoomResponse,
  type JoinRoomResponse,
  type RoomErrorCode,
  type RoomNotice,
  type RoomRecord,
  type RoomSummaryResponse,
  type ServerEnvelope,
} from '../src/multiplayer';
import { getServerGameAdapter, type AnyServerGameAdapter } from './adapters';
import { createCryptoIdGenerator, createCryptoRng } from './security';

const ROOM_KV_KEY = 'room';
const SOCKET_HEADROOM = 8;

interface RoomSocketAttachment {
  readonly playerId: string | null;
  readonly connectedAt: number;
  readonly authDeadlineAt: number;
}

function sendEnvelope(ws: WebSocket, envelope: ServerEnvelope): void {
  try {
    ws.send(JSON.stringify(envelope));
  } catch {
    // Ignore errors on sockets closing concurrently.
  }
}

function readAttachment(ws: WebSocket): RoomSocketAttachment | null {
  try {
    const raw = ws.deserializeAttachment();
    if (typeof raw !== 'object' || raw === null) {
      return null;
    }
    const obj = raw as Record<string, unknown>;
    if (
      (obj.playerId === null || typeof obj.playerId === 'string') &&
      typeof obj.connectedAt === 'number' &&
      typeof obj.authDeadlineAt === 'number'
    ) {
      return {
        playerId: obj.playerId,
        connectedAt: obj.connectedAt,
        authDeadlineAt: obj.authDeadlineAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function safeClose(ws: WebSocket, code: number, reason: string): void {
  try {
    ws.close(code, reason);
  } catch {
    // Ignore already-closed sockets.
  }
}

function jsonError(status: number, code: string, message: string): Response {
  return Response.json(
    { code, message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * Shared SQLite-backed room Durable Object with WebSocket Hibernation, single-key state snapshots,
 * multi-deadline alarm scheduling, and full storage reclamation via `deleteAll()`.
 */
export class GameRoom extends DurableObject<Env> {
  private roomCache: RoomRecord | null | undefined = undefined;
  private readonly ids = createCryptoIdGenerator();
  private readonly rng = createCryptoRng();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(WS_PING_REQUEST, WS_PING_RESPONSE),
    );
  }

  private loadRoom(): RoomRecord | null {
    if (this.roomCache !== undefined) {
      return this.roomCache;
    }
    // Read-only lookup on an uninitialized room never allocates SQLite storage.
    const stored = this.ctx.storage.kv.get<RoomRecord>(ROOM_KV_KEY);
    this.roomCache = stored ?? null;
    return this.roomCache;
  }

  private async persistRoom(room: RoomRecord): Promise<void> {
    this.roomCache = room;
    this.ctx.storage.kv.put(ROOM_KV_KEY, room);
    await this.syncAlarm(room);
  }

  private async syncAlarm(room: RoomRecord | null): Promise<void> {
    const candidates: number[] = [];
    if (room) {
      const roomAlarm = computeNextAlarmAt(room);
      if (roomAlarm !== null) {
        candidates.push(roomAlarm);
      }
    }
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att && att.playerId === null && att.authDeadlineAt > 0) {
        candidates.push(att.authDeadlineAt);
      }
    }
    if (candidates.length === 0) {
      return;
    }
    const earliest = Math.min(...candidates);
    await this.ctx.storage.setAlarm(earliest);
  }

  private async destroyRoom(closeCode: number, reason: string, notice?: RoomNotice): Promise<void> {
    const currentRev = this.roomCache?.rev ?? 0;
    for (const ws of this.ctx.getWebSockets()) {
      // Detach playerId before closing so teardown callbacks do not write back to deleted storage.
      ws.serializeAttachment({
        playerId: null,
        connectedAt: 0,
        authDeadlineAt: 0,
      } satisfies RoomSocketAttachment);
      if (notice) {
        sendEnvelope(ws, { type: 'notice', code: notice.code, message: notice.message, rev: currentRev });
      }
      safeClose(ws, closeCode, reason);
    }
    this.roomCache = null;
    await this.ctx.storage.deleteAll();
  }

  private async loadValidRoomAndAdapter(): Promise<{
    readonly room: RoomRecord;
    readonly adapter: AnyServerGameAdapter;
  } | null> {
    const room = this.loadRoom();
    if (!room) {
      return null;
    }
    const adapter = getServerGameAdapter(room.gameId);
    if (!adapter || room.dataAsOf !== adapter.getDataAsOf()) {
      await this.destroyRoom(WS_CLOSE_CODE.VERSION_MISMATCH, 'dataset-updated', {
        code: 'dataset-updated',
        message: '题库或版本已更新，请刷新页面重新开房。',
      });
      return null;
    }
    return { room, adapter };
  }

  private broadcastState(
    room: RoomRecord,
    adapter: AnyServerGameAdapter,
    now: number,
    notices: readonly RoomNotice[] = [],
  ): void {
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (!att || att.playerId === null) {
        continue;
      }
      const snapshot = buildRoomViewSnapshot(room, att.playerId, adapter, now);
      sendEnvelope(ws, { type: 'state', snapshot });
      for (const notice of notices) {
        sendEnvelope(ws, {
          type: 'notice',
          code: notice.code,
          message: notice.message,
          rev: room.rev,
        });
      }
    }
  }

  private sendError(ws: WebSocket, code: RoomErrorCode, message: string, actionId?: string): void {
    sendEnvelope(ws, actionId ? { type: 'error', code, message, actionId } : { type: 'error', code, message });
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname === '/internal/create' && request.method === 'POST') {
      const existing = await this.loadValidRoomAndAdapter();
      if (existing) {
        return jsonError(409, 'room-exists', '房间码已被占用，正在重试。');
      }

      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonError(400, 'invalid-body', '无效的建房参数。');
      }

      const roomCode = typeof body.roomCode === 'string' ? body.roomCode : '';
      const gameId = typeof body.gameId === 'string' ? body.gameId : '';
      const adapter = getServerGameAdapter(gameId);
      if (!roomCode || !adapter) {
        return jsonError(400, 'unknown-game', '不支持的游戏类型。');
      }

      const nickname = typeof body.nickname === 'string' ? body.nickname : undefined;
      const rawStartDate =
        typeof body.startDate === 'string' && isValidCalendarDate(body.startDate)
          ? body.startDate
          : undefined;

      const created = createRoomState(adapter, {
        roomCode,
        nickname,
        rawSettings: body.settings,
        startDate: rawStartDate,
        now,
        ids: this.ids,
      });

      await this.persistRoom(created.room);

      const response: CreateRoomResponse = {
        roomCode: created.room.roomCode,
        gameId: created.room.gameId,
        playerId: created.host.playerId,
        seatToken: created.host.seatToken,
        role: created.host.role,
        dataAsOf: created.room.dataAsOf,
      };
      return Response.json(response, {
        status: 201,
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/internal/summary' && request.method === 'GET') {
      const loaded = await this.loadValidRoomAndAdapter();
      if (!loaded) {
        return jsonError(404, 'room-not-found', '房间不存在或已过期。');
      }
      const { room } = loaded;
      const summary: RoomSummaryResponse = {
        roomCode: room.roomCode,
        gameId: room.gameId,
        phase: room.phase,
        playerCount: room.members.filter((m) => m.role === 'player').length,
        maxPlayers: room.maxPlayers,
        spectatorCount: room.members.filter((m) => m.role === 'spectator').length,
        maxSpectators: room.maxSpectators,
        dataAsOf: room.dataAsOf,
      };
      return Response.json(summary, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/internal/join' && request.method === 'POST') {
      const loaded = await this.loadValidRoomAndAdapter();
      if (!loaded) {
        return jsonError(404, 'room-not-found', '房间不存在或已过期。');
      }
      const { room, adapter } = loaded;

      let body: Record<string, unknown> = {};
      try {
        const text = await request.text();
        if (text.length > 0) {
          body = JSON.parse(text) as Record<string, unknown>;
        }
      } catch {
        return jsonError(400, 'invalid-body', '无效的加入请求。');
      }

      const nickname = typeof body.nickname === 'string' ? body.nickname : undefined;
      const joined = joinRoom(room, { nickname, now, ids: this.ids });
      if (!joined.ok) {
        return jsonError(409, joined.code, joined.message);
      }

      await this.persistRoom(joined.room);
      this.broadcastState(joined.room, adapter, now);

      const response: JoinRoomResponse = {
        roomCode: joined.room.roomCode,
        gameId: joined.room.gameId,
        playerId: joined.member.playerId,
        seatToken: joined.member.seatToken,
        role: joined.member.role,
        dataAsOf: joined.room.dataAsOf,
      };
      return Response.json(response, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (url.pathname === '/internal/ws' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }
      const loaded = await this.loadValidRoomAndAdapter();
      if (!loaded) {
        return jsonError(404, 'room-not-found', '房间不存在或已过期。');
      }
      const { room } = loaded;
      const socketLimit = room.maxPlayers + room.maxSpectators + SOCKET_HEADROOM;
      if (this.ctx.getWebSockets().length >= socketLimit) {
        return jsonError(503, 'room-busy', '房间当前连接数过多，请稍后重试。');
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({
        playerId: null,
        connectedAt: now,
        authDeadlineAt: now + WS_AUTH_TIMEOUT_MS,
      } satisfies RoomSocketAttachment);
      await this.syncAlarm(room);

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not Found', { status: 404 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      this.sendError(ws, 'invalid-message', '暂不支持二进制消息。');
      return;
    }
    if (message.length > MAX_WS_MESSAGE_BYTES) {
      this.sendError(ws, 'invalid-message', '消息长度超出限制。');
      return;
    }
    if (message === WS_PING_REQUEST) {
      ws.send(WS_PING_RESPONSE);
      return;
    }

    const envelope = parseClientEnvelope(message);
    if (!envelope) {
      this.sendError(ws, 'invalid-message', '无效的消息格式。');
      return;
    }

    const now = Date.now();
    const loaded = await this.loadValidRoomAndAdapter();
    if (!loaded) {
      safeClose(ws, WS_CLOSE_CODE.ROOM_NOT_FOUND, 'room-not-found');
      return;
    }
    const { room, adapter } = loaded;

    if (envelope.type === 'auth') {
      if (envelope.protocolVersion !== MP_PROTOCOL_VERSION || envelope.dataAsOf !== room.dataAsOf) {
        safeClose(ws, WS_CLOSE_CODE.VERSION_MISMATCH, 'version-mismatch');
        return;
      }
      const auth = authenticateSeat(room, envelope.seatToken, now);
      if (!auth.ok) {
        safeClose(ws, WS_CLOSE_CODE.AUTH_FAILED, 'auth-failed');
        return;
      }

      // Detach and close any prior socket holding the same seat to prevent multi-tab ping-pong.
      for (const other of this.ctx.getWebSockets()) {
        if (other === ws) {
          continue;
        }
        const otherAtt = readAttachment(other);
        if (otherAtt && otherAtt.playerId === auth.member.playerId) {
          other.serializeAttachment({
            playerId: null,
            connectedAt: 0,
            authDeadlineAt: 0,
          } satisfies RoomSocketAttachment);
          safeClose(other, WS_CLOSE_CODE.REPLACED, 'replaced');
        }
      }

      const prevAtt = readAttachment(ws);
      ws.serializeAttachment({
        playerId: auth.member.playerId,
        connectedAt: prevAtt?.connectedAt ?? now,
        authDeadlineAt: 0,
      } satisfies RoomSocketAttachment);

      if (auth.changed) {
        await this.persistRoom(auth.room);
        this.broadcastState(auth.room, adapter, now);
      } else {
        await this.syncAlarm(auth.room);
        const snapshot = buildRoomViewSnapshot(auth.room, auth.member.playerId, adapter, now);
        sendEnvelope(ws, { type: 'state', snapshot });
      }
      return;
    }

    const att = readAttachment(ws);
    if (!att || att.playerId === null) {
      this.sendError(ws, 'not-authenticated', '请先完成座位鉴权。');
      return;
    }
    const playerId = att.playerId;

    if (envelope.type === 'ephemeral') {
      this.sendError(ws, 'ephemeral-unsupported', '当前游戏未启用瞬态广播通道。');
      return;
    }

    let result;
    let actionId: string | undefined;

    switch (envelope.type) {
      case 'set_nickname':
        result = setMemberNickname(room, playerId, envelope.nickname, now);
        break;
      case 'update_settings':
        result = updateRoomSettings(room, adapter, playerId, envelope.settings, now);
        break;
      case 'switch_role':
        result = switchMemberRole(room, playerId, envelope.role, now);
        break;
      case 'start_game':
        actionId = envelope.actionId;
        result = startNextRoundOrMatch(room, adapter, {
          playerId,
          actionId: envelope.actionId,
          now,
          rng: this.rng,
        });
        break;
      case 'end_match':
        actionId = envelope.actionId;
        result = endRoomMatchEarly(room, adapter, {
          playerId,
          actionId: envelope.actionId,
          now,
        });
        break;
      case 'return_lobby':
        actionId = envelope.actionId;
        result = returnRoomToLobby(room, adapter, {
          playerId,
          actionId: envelope.actionId,
          now,
        });
        break;
      case 'action':
        actionId = envelope.actionId;
        result = handleRoomAction(room, adapter, {
          playerId,
          actionId: envelope.actionId,
          rawPayload: envelope.payload,
          now,
        });
        break;
      case 'leave':
        ws.serializeAttachment({
          playerId: null,
          connectedAt: 0,
          authDeadlineAt: 0,
        } satisfies RoomSocketAttachment);
        result = leaveRoom(room, adapter, { playerId, now });
        safeClose(ws, 1000, 'left-room');
        break;
    }

    if (!result.ok) {
      this.sendError(ws, result.code, result.message, actionId);
      return;
    }

    if (result.shouldDestroy) {
      await this.destroyRoom(WS_CLOSE_CODE.ROOM_CLOSED, 'room-empty');
      return;
    }

    if (result.changed) {
      await this.persistRoom(result.room);
      this.broadcastState(result.room, adapter, now, result.notices);
    }
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = readAttachment(ws);
    if (!att || att.playerId === null) {
      return;
    }
    const playerId = att.playerId;
    ws.serializeAttachment({
      playerId: null,
      connectedAt: 0,
      authDeadlineAt: 0,
    } satisfies RoomSocketAttachment);

    // Do not mark disconnected if another live socket has already taken over this seat.
    for (const other of this.ctx.getWebSockets()) {
      if (other === ws) {
        continue;
      }
      const otherAtt = readAttachment(other);
      if (otherAtt && otherAtt.playerId === playerId) {
        return;
      }
    }

    const loaded = await this.loadValidRoomAndAdapter();
    if (!loaded) {
      return;
    }
    const now = Date.now();
    const nextRoom = markSeatDisconnected(loaded.room, playerId, now);
    if (nextRoom !== loaded.room) {
      await this.persistRoom(nextRoom);
      this.broadcastState(nextRoom, loaded.adapter, now);
    }
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    await this.handleSocketDisconnect(ws);
    safeClose(ws, code, reason);
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    await this.handleSocketDisconnect(ws);
    safeClose(ws, 1011, 'socket-error');
  }

  override async alarm(): Promise<void> {
    const now = Date.now();

    // Evict unauthenticated sockets that failed to send `auth` within 5s.
    for (const ws of this.ctx.getWebSockets()) {
      const att = readAttachment(ws);
      if (att && att.playerId === null && att.authDeadlineAt > 0 && now >= att.authDeadlineAt) {
        safeClose(ws, WS_CLOSE_CODE.AUTH_FAILED, 'auth-timeout');
      }
    }

    const loaded = await this.loadValidRoomAndAdapter();
    if (!loaded) {
      return;
    }

    const processed = processRoomAlarms(loaded.room, loaded.adapter, now);
    if (processed.shouldDestroy) {
      await this.destroyRoom(WS_CLOSE_CODE.ROOM_CLOSED, 'room-expired');
      return;
    }
    if (processed.changed) {
      await this.persistRoom(processed.room);
      this.broadcastState(processed.room, loaded.adapter, now, processed.notices);
    } else {
      await this.syncAlarm(processed.room);
    }
  }
}
