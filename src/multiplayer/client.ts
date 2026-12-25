import { NICKNAME_STORAGE_KEY, sanitizeNickname } from './nickname';
import {
  MP_PROTOCOL_VERSION,
  WS_CLOSE_CODE,
  WS_HEARTBEAT_INTERVAL_MS,
  WS_HEARTBEAT_TIMEOUT_MS,
  WS_PING_REQUEST,
  WS_PING_RESPONSE,
  isNonRetryableCloseCode,
  type ClientEnvelope,
  type CreateRoomRequest,
  type CreateRoomResponse,
  type JoinRoomRequest,
  type JoinRoomResponse,
  type RoomErrorCode,
  type RoomNoticeCode,
  type RoomSummaryResponse,
  type RoomViewSnapshot,
  type SeatRole,
  type ServerEnvelope,
} from './protocol';
import { normalizeRoomCode } from './roomCode';

export type RoomConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'closed';

export interface StoredRoomSession {
  readonly playerId: string;
  readonly seatToken: string;
  readonly savedAt: number;
}

export interface RoomClientCloseInfo {
  readonly code: number;
  readonly reason: string;
  readonly retryable: boolean;
}

export interface RoomClientEvents<TView, TSettings> {
  readonly onStatus?: (status: RoomConnectionStatus, closeInfo?: RoomClientCloseInfo) => void;
  readonly onSnapshot?: (snapshot: RoomViewSnapshot<TView, TSettings>) => void;
  readonly onNotice?: (notice: { readonly code: RoomNoticeCode; readonly message: string; readonly rev: number }) => void;
  readonly onError?: (error: { readonly code: RoomErrorCode; readonly message: string; readonly actionId?: string }) => void;
}

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', listener: (event: { code: number; reason: string }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
}

export interface RoomClientOptions<TView, TSettings> extends RoomClientEvents<TView, TSettings> {
  readonly roomCode: string;
  readonly seatToken: string;
  readonly dataAsOf: string;
  readonly wsUrl?: string;
  readonly maxAutoReconnects?: number;
  readonly heartbeatIntervalMs?: number;
  readonly heartbeatTimeoutMs?: number;
  readonly createSocket?: (url: string) => WebSocketLike;
  readonly rng?: () => number;
}

const WS_OPEN_STATE = 1;
const DEFAULT_MAX_AUTO_RECONNECTS = 8;
const HEARTBEAT_TIMEOUT_CLOSE_CODE = 3000;
const SESSION_KEY_PREFIX = 'vp:room:session:';

export function buildRoomSessionKey(roomCode: string): string {
  const normalized = normalizeRoomCode(roomCode) ?? roomCode.toUpperCase();
  return `${SESSION_KEY_PREFIX}${normalized}`;
}

export function readSavedNickname(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
    return raw !== null ? sanitizeNickname(raw) : null;
  } catch {
    return null;
  }
}

export function saveNickname(raw: string): string | null {
  const cleaned = sanitizeNickname(raw);
  if (!cleaned || typeof window === 'undefined') {
    return cleaned;
  }
  try {
    window.localStorage.setItem(NICKNAME_STORAGE_KEY, cleaned);
  } catch {
    // Ignore storage quota or private-mode failures.
  }
  return cleaned;
}

export function readRoomSession(roomCode: string): StoredRoomSession | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.sessionStorage.getItem(buildRoomSessionKey(roomCode));
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      typeof parsed.playerId === 'string' &&
      parsed.playerId.length > 0 &&
      typeof parsed.seatToken === 'string' &&
      parsed.seatToken.length > 0 &&
      typeof parsed.savedAt === 'number' &&
      Number.isFinite(parsed.savedAt)
    ) {
      return {
        playerId: parsed.playerId,
        seatToken: parsed.seatToken,
        savedAt: parsed.savedAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveRoomSession(roomCode: string, session: StoredRoomSession): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.setItem(buildRoomSessionKey(roomCode), JSON.stringify(session));
  } catch {
    // Ignore storage failures.
  }
}

export function clearRoomSession(roomCode: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.sessionStorage.removeItem(buildRoomSessionKey(roomCode));
  } catch {
    // Ignore storage failures.
  }
}

export function describeCloseCode(code: number): string {
  switch (code) {
    case WS_CLOSE_CODE.ROOM_NOT_FOUND:
      return '房间不存在或已过期。';
    case WS_CLOSE_CODE.REPLACED:
      return '该座位已在其他页面或标签页重新连接。';
    case WS_CLOSE_CODE.AUTH_FAILED:
      return '座位凭证已失效，请重新加入房间。';
    case WS_CLOSE_CODE.ROOM_REJECTED:
      return '当前无法进入该房间。';
    case WS_CLOSE_CODE.VERSION_MISMATCH:
      return '题库或版本已更新，请刷新页面后重试。';
    case WS_CLOSE_CODE.ROOM_CLOSED:
      return '房间已关闭。';
    default:
      return '连接已断开。';
  }
}

export interface ApiErrorResult {
  readonly ok: false;
  readonly status: number;
  readonly code: string;
  readonly message: string;
}

export type ApiResult<T> = { readonly ok: true; readonly data: T } | ApiErrorResult;

async function parseApiResponse<T>(response: Response): Promise<ApiResult<T>> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok && body !== null) {
    return { ok: true, data: body as T };
  }
  const obj = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  return {
    ok: false,
    status: response.status,
    code: typeof obj.code === 'string' ? obj.code : `http-${response.status}`,
    message:
      typeof obj.message === 'string'
        ? obj.message
        : response.status === 404
          ? '房间不存在或已过期。'
          : response.status === 429
            ? '操作过于频繁，请稍后再试。'
            : '请求失败，请稍后重试。',
  };
}

export async function createRoomApi(
  request: CreateRoomRequest,
  fetchFn: typeof fetch = fetch,
): Promise<ApiResult<CreateRoomResponse>> {
  const response = await fetchFn('/api/rooms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return parseApiResponse<CreateRoomResponse>(response);
}

export async function joinRoomApi(
  roomCode: string,
  request: JoinRoomRequest = {},
  fetchFn: typeof fetch = fetch,
): Promise<ApiResult<JoinRoomResponse>> {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) {
    return { ok: false, status: 400, code: 'invalid-room-code', message: '请输入 5 位有效房间码。' };
  }
  const response = await fetchFn(`/api/rooms/${normalized}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
  return parseApiResponse<JoinRoomResponse>(response);
}

export async function fetchRoomSummaryApi(
  roomCode: string,
  fetchFn: typeof fetch = fetch,
): Promise<ApiResult<RoomSummaryResponse>> {
  const normalized = normalizeRoomCode(roomCode);
  if (!normalized) {
    return { ok: false, status: 400, code: 'invalid-room-code', message: '请输入 5 位有效房间码。' };
  }
  const response = await fetchFn(`/api/rooms/${normalized}`, {
    method: 'GET',
    cache: 'no-store',
  });
  return parseApiResponse<RoomSummaryResponse>(response);
}

function buildDefaultWsUrl(roomCode: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/rooms/${roomCode}`;
}

export function computeReconnectDelayMs(attempt: number, rng: () => number): number {
  const capped = Math.min(Math.max(0, attempt), 4);
  const base = Math.min(15_000, 1000 * 2 ** capped);
  const raw = rng();
  const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999) : 0;
  return base + Math.floor(clamped * 400);
}

function createActionId(counter: number): string {
  return `act_${Date.now().toString(36)}_${counter.toString(36)}`;
}

/**
 * Browser WebSocket manager with monotonic `connId` generation isolation,
 * 22s autoResponse heartbeats, visibility resume probing, and bounded backoff.
 */
export class RoomClient<TView = unknown, TSettings = unknown> {
  private readonly roomCode: string;
  private readonly seatToken: string;
  private readonly dataAsOf: string;
  private readonly wsUrl: string;
  private readonly maxAutoReconnects: number;
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatTimeoutMs: number;
  private readonly createSocket: (url: string) => WebSocketLike;
  private readonly rng: () => number;
  private readonly events: RoomClientEvents<TView, TSettings>;

  private socket: WebSocketLike | null = null;
  private activeConnId = 0;
  private status: RoomConnectionStatus = 'idle';
  private reconnectAttempts = 0;
  private actionSeq = 0;
  private disposed = false;

  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private awaitingPong = false;

  private readonly handleVisibilityBound: () => void;
  private readonly handleOnlineBound: () => void;

  constructor(options: RoomClientOptions<TView, TSettings>) {
    this.roomCode = normalizeRoomCode(options.roomCode) ?? options.roomCode.toUpperCase();
    this.seatToken = options.seatToken;
    this.dataAsOf = options.dataAsOf;
    this.wsUrl = options.wsUrl ?? buildDefaultWsUrl(this.roomCode);
    this.maxAutoReconnects = options.maxAutoReconnects ?? DEFAULT_MAX_AUTO_RECONNECTS;
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? WS_HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? WS_HEARTBEAT_TIMEOUT_MS;
    this.createSocket =
      options.createSocket ?? ((url) => new WebSocket(url) as unknown as WebSocketLike);
    this.rng = options.rng ?? (() => Math.random());
    this.events = {
      onStatus: options.onStatus,
      onSnapshot: options.onSnapshot,
      onNotice: options.onNotice,
      onError: options.onError,
    };

    this.handleVisibilityBound = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        this.handleResume();
      }
    };
    this.handleOnlineBound = () => {
      this.handleResume();
    };
  }

  getStatus(): RoomConnectionStatus {
    return this.status;
  }

  connect(): void {
    if (this.disposed) {
      return;
    }
    this.attachBrowserListeners();
    this.reconnectAttempts = 0;
    this.openSocket(false);
  }

  manualReconnect(): void {
    if (this.disposed || this.status === 'closed') {
      return;
    }
    this.reconnectAttempts = 0;
    this.clearReconnectTimer();
    this.openSocket(true);
  }

  /**
   * Called on `visibilitychange` (visible) or `online` events to immediately recover
   * dropped mobile sockets or verify live sockets with an instant ping.
   */
  handleResume(): void {
    if (this.disposed || this.status === 'closed' || this.status === 'idle') {
      return;
    }
    if (
      this.status === 'reconnecting' ||
      this.status === 'disconnected' ||
      !this.socket ||
      this.socket.readyState !== WS_OPEN_STATE
    ) {
      this.clearReconnectTimer();
      this.openSocket(true);
      return;
    }
    this.sendPingNow();
  }

  sendNickname(nickname: string): boolean {
    return this.sendEnvelope({ type: 'set_nickname', nickname });
  }

  sendUpdateSettings(settings: unknown): boolean {
    return this.sendEnvelope({ type: 'update_settings', settings });
  }

  sendSwitchRole(role: SeatRole): boolean {
    return this.sendEnvelope({ type: 'switch_role', role });
  }

  sendStartGame(): string | null {
    const actionId = createActionId(++this.actionSeq);
    return this.sendEnvelope({ type: 'start_game', actionId }) ? actionId : null;
  }

  sendEndMatch(): string | null {
    const actionId = createActionId(++this.actionSeq);
    return this.sendEnvelope({ type: 'end_match', actionId }) ? actionId : null;
  }

  sendReturnLobby(): string | null {
    const actionId = createActionId(++this.actionSeq);
    return this.sendEnvelope({ type: 'return_lobby', actionId }) ? actionId : null;
  }

  sendAction(payload: unknown): string | null {
    const actionId = createActionId(++this.actionSeq);
    return this.sendEnvelope({ type: 'action', actionId, payload }) ? actionId : null;
  }

  leaveRoom(): void {
    if (this.socket && this.socket.readyState === WS_OPEN_STATE) {
      this.sendEnvelope({ type: 'leave' });
    }
    this.dispose();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.activeConnId += 1;
    this.detachBrowserListeners();
    this.clearHeartbeatTimers();
    this.clearReconnectTimer();
    const current = this.socket;
    this.socket = null;
    if (current) {
      try {
        current.close(1000, 'client-dispose');
      } catch {
        // Ignore teardown close errors.
      }
    }
    this.setStatus('closed');
  }

  private sendEnvelope(envelope: ClientEnvelope): boolean {
    if (this.disposed || !this.socket || this.socket.readyState !== WS_OPEN_STATE) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(envelope));
      return true;
    } catch {
      return false;
    }
  }

  private setStatus(next: RoomConnectionStatus, closeInfo?: RoomClientCloseInfo): void {
    this.status = next;
    this.events.onStatus?.(next, closeInfo);
  }

  private attachBrowserListeners(): void {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityBound);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnlineBound);
    }
  }

  private detachBrowserListeners(): void {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityBound);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnlineBound);
    }
  }

  private clearHeartbeatTimers(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
    this.awaitingPong = false;
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private openSocket(isReconnect: boolean): void {
    if (this.disposed) {
      return;
    }
    this.clearHeartbeatTimers();
    this.clearReconnectTimer();

    // Advance generation before tearing down any prior socket so stale close events are ignored.
    const connId = ++this.activeConnId;
    const previous = this.socket;
    this.socket = null;
    if (previous) {
      try {
        previous.close(1000, 'superseded');
      } catch {
        // Ignore stale socket close failures.
      }
    }

    this.setStatus(isReconnect ? 'reconnecting' : 'connecting');

    let ws: WebSocketLike;
    try {
      ws = this.createSocket(this.wsUrl);
    } catch {
      this.scheduleReconnect(1006, 'socket-init-error');
      return;
    }
    this.socket = ws;

    ws.addEventListener('open', () => {
      if (connId !== this.activeConnId || this.disposed) {
        return;
      }
      this.setStatus('authenticating');
      this.sendEnvelope({
        type: 'auth',
        seatToken: this.seatToken,
        protocolVersion: MP_PROTOCOL_VERSION,
        dataAsOf: this.dataAsOf,
      });
    });

    ws.addEventListener('message', (event) => {
      if (connId !== this.activeConnId || this.disposed) {
        return;
      }
      if (typeof event.data !== 'string') {
        return;
      }
      if (event.data === WS_PING_RESPONSE) {
        this.awaitingPong = false;
        if (this.pongTimeoutTimer !== null) {
          clearTimeout(this.pongTimeoutTimer);
          this.pongTimeoutTimer = null;
        }
        return;
      }
      let msg: ServerEnvelope<TView, TSettings>;
      try {
        msg = JSON.parse(event.data) as ServerEnvelope<TView, TSettings>;
      } catch {
        return;
      }
      if (msg.type === 'state') {
        if (this.status !== 'connected') {
          this.reconnectAttempts = 0;
          this.setStatus('connected');
          this.startHeartbeatLoop(connId);
        }
        this.events.onSnapshot?.(msg.snapshot);
      } else if (msg.type === 'notice') {
        this.events.onNotice?.({ code: msg.code, message: msg.message, rev: msg.rev });
      } else if (msg.type === 'error') {
        this.events.onError?.({
          code: msg.code,
          message: msg.message,
          actionId: msg.actionId,
        });
      }
    });

    ws.addEventListener('close', (event) => {
      if (connId !== this.activeConnId || this.disposed) {
        return;
      }
      this.socket = null;
      this.clearHeartbeatTimers();

      if (isNonRetryableCloseCode(event.code)) {
        this.setStatus('closed', {
          code: event.code,
          reason: event.reason || describeCloseCode(event.code),
          retryable: false,
        });
        return;
      }
      this.scheduleReconnect(event.code, event.reason);
    });

    ws.addEventListener('error', () => {
      // Wait for the paired close event (ignored if generation has already advanced).
    });
  }

  private startHeartbeatLoop(connId: number): void {
    this.clearHeartbeatTimers();
    this.heartbeatTimer = setInterval(() => {
      if (connId !== this.activeConnId || this.disposed) {
        this.clearHeartbeatTimers();
        return;
      }
      this.sendPingNow();
    }, this.heartbeatIntervalMs);
  }

  private sendPingNow(): void {
    if (this.disposed || !this.socket || this.socket.readyState !== WS_OPEN_STATE) {
      return;
    }
    if (this.awaitingPong) {
      return;
    }
    const connId = this.activeConnId;
    this.awaitingPong = true;
    try {
      this.socket.send(WS_PING_REQUEST);
    } catch {
      this.awaitingPong = false;
      return;
    }
    this.pongTimeoutTimer = setTimeout(() => {
      if (connId !== this.activeConnId || this.disposed) {
        return;
      }
      this.awaitingPong = false;
      this.pongTimeoutTimer = null;
      const stale = this.socket;
      if (stale) {
        try {
          stale.close(HEARTBEAT_TIMEOUT_CLOSE_CODE, 'heartbeat-timeout');
        } catch {
          this.scheduleReconnect(HEARTBEAT_TIMEOUT_CLOSE_CODE, 'heartbeat-timeout');
        }
      }
    }, this.heartbeatTimeoutMs);
  }

  private scheduleReconnect(code: number, reason: string): void {
    if (this.disposed) {
      return;
    }
    if (this.reconnectAttempts >= this.maxAutoReconnects) {
      this.setStatus('disconnected', { code, reason, retryable: true });
      return;
    }
    const delayMs = computeReconnectDelayMs(this.reconnectAttempts, this.rng);
    this.reconnectAttempts += 1;
    this.setStatus('reconnecting', { code, reason, retryable: true });
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(true);
    }, delayMs);
  }
}
