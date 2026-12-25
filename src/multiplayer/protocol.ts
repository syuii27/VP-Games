export const MP_PROTOCOL_VERSION = 1;
export const MAX_WS_MESSAGE_BYTES = 4096;
export const WS_PING_REQUEST = 'ping';
export const WS_PING_RESPONSE = 'pong';
export const WS_HEARTBEAT_INTERVAL_MS = 22_000;
export const WS_HEARTBEAT_TIMEOUT_MS = 8_000;
export const WS_AUTH_TIMEOUT_MS = 5_000;
export const DEFAULT_MAX_SPECTATORS = 8;

export const WS_CLOSE_CODE = {
  ROOM_NOT_FOUND: 4000,
  REPLACED: 4001,
  AUTH_FAILED: 4002,
  ROOM_REJECTED: 4003,
  VERSION_MISMATCH: 4009,
  ROOM_CLOSED: 4010,
} as const;

export type WsCloseCode = (typeof WS_CLOSE_CODE)[keyof typeof WS_CLOSE_CODE];

const NON_RETRYABLE_CLOSE_CODES = new Set<number>([
  WS_CLOSE_CODE.ROOM_NOT_FOUND,
  WS_CLOSE_CODE.REPLACED,
  WS_CLOSE_CODE.AUTH_FAILED,
  WS_CLOSE_CODE.ROOM_REJECTED,
  WS_CLOSE_CODE.VERSION_MISMATCH,
  WS_CLOSE_CODE.ROOM_CLOSED,
]);

export function isNonRetryableCloseCode(code: number): boolean {
  return NON_RETRYABLE_CLOSE_CODES.has(code);
}

export type RoomPhase = 'lobby' | 'playing' | 'round_end' | 'match_end';
export type SeatRole = 'player' | 'spectator';

export interface SeatRecord {
  readonly playerId: string;
  readonly seatToken: string;
  readonly nickname: string;
  readonly role: SeatRole;
  readonly badgeIndex: number | null;
  readonly seatSeq: number;
  readonly joinedAt: number;
  readonly connected: boolean;
  readonly disconnectedAt: number | null;
}

export interface PublicMember {
  readonly playerId: string;
  readonly nickname: string;
  readonly role: SeatRole;
  readonly badgeIndex: number | null;
  readonly isHost: boolean;
  readonly connected: boolean;
  readonly disconnectedAt: number | null;
}

export interface RoomViewSnapshot<TView = unknown, TSettings = unknown> {
  readonly roomCode: string;
  readonly gameId: string;
  readonly dataAsOf: string;
  readonly rev: number;
  readonly phase: RoomPhase;
  readonly hostId: string;
  readonly selfId: string | null;
  readonly selfRole: SeatRole | null;
  readonly maxPlayers: number;
  readonly maxSpectators: number;
  readonly settings: TSettings;
  readonly members: readonly PublicMember[];
  readonly serverNow: number;
  readonly roundDeadlineAt: number | null;
  readonly game: TView;
}

export type RoomNoticeCode =
  | 'host-transferred'
  | 'zombies-benched'
  | 'round-ended'
  | 'match-ended'
  | 'player-left'
  | 'dataset-updated';

export type RoomErrorCode =
  | 'invalid-message'
  | 'not-authenticated'
  | 'not-host'
  | 'invalid-phase'
  | 'invalid-nickname'
  | 'invalid-settings'
  | 'not-player'
  | 'players-full'
  | 'spectators-full'
  | 'not-enough-players'
  | 'room-full'
  | 'room-not-found'
  | 'invalid-action'
  | 'action-rejected'
  | 'ephemeral-unsupported';

export interface RoomNotice {
  readonly code: RoomNoticeCode;
  readonly message: string;
}

export type ClientEnvelope =
  | {
      readonly type: 'auth';
      readonly seatToken: string;
      readonly protocolVersion: number;
      readonly dataAsOf: string;
    }
  | { readonly type: 'set_nickname'; readonly nickname: string }
  | { readonly type: 'update_settings'; readonly settings: unknown }
  | { readonly type: 'switch_role'; readonly role: SeatRole }
  | { readonly type: 'start_game'; readonly actionId: string }
  | { readonly type: 'end_match'; readonly actionId: string }
  | { readonly type: 'return_lobby'; readonly actionId: string }
  | { readonly type: 'action'; readonly actionId: string; readonly payload: unknown }
  | { readonly type: 'ephemeral'; readonly payload: unknown }
  | { readonly type: 'leave' };

export type ServerEnvelope<TView = unknown, TSettings = unknown> =
  | { readonly type: 'state'; readonly snapshot: RoomViewSnapshot<TView, TSettings> }
  | { readonly type: 'notice'; readonly code: RoomNoticeCode; readonly message: string; readonly rev: number }
  | { readonly type: 'error'; readonly code: RoomErrorCode; readonly message: string; readonly actionId?: string };

export interface CreateRoomRequest {
  readonly gameId: string;
  readonly nickname?: string;
  readonly settings?: unknown;
  readonly startDate?: string;
}

export interface CreateRoomResponse {
  readonly roomCode: string;
  readonly gameId: string;
  readonly playerId: string;
  readonly seatToken: string;
  readonly role: SeatRole;
  readonly dataAsOf: string;
}

export interface JoinRoomRequest {
  readonly nickname?: string;
}

export interface JoinRoomResponse {
  readonly roomCode: string;
  readonly gameId: string;
  readonly playerId: string;
  readonly seatToken: string;
  readonly role: SeatRole;
  readonly dataAsOf: string;
}

export interface RoomSummaryResponse {
  readonly roomCode: string;
  readonly gameId: string;
  readonly phase: RoomPhase;
  readonly playerCount: number;
  readonly maxPlayers: number;
  readonly spectatorCount: number;
  readonly maxSpectators: number;
  readonly dataAsOf: string;
}

export interface GameLifecycleTransition<TFullState> {
  readonly state: TFullState;
  readonly nextPhase: RoomPhase;
  readonly notice?: RoomNotice;
}

export type GameActionResult<TFullState> =
  | ({ readonly ok: true } & GameLifecycleTransition<TFullState>)
  | { readonly ok: false; readonly code: string; readonly message: string };

export interface GameRoomAdapter<
  TFullState = unknown,
  TViewerState = unknown,
  TSettings = unknown,
  TAction = unknown,
> {
  readonly gameId: string;
  readonly minPlayers: number;
  readonly maxPlayers: number;
  getDataAsOf(): string;
  getDefaultSettings(): TSettings;
  parseSettings(raw: unknown, fallback: TSettings): TSettings | null;
  parseAction(raw: unknown): TAction | null;
  createInitialState(settings: TSettings): TFullState;
  startRound(
    state: TFullState,
    input: {
      readonly playerIds: readonly string[];
      readonly settings: TSettings;
      readonly startDate: string;
      readonly now: number;
      readonly rng: () => number;
      readonly resetMatch: boolean;
    },
  ): { readonly state: TFullState; readonly deadlineAt: number | null };
  applyAction(
    state: TFullState,
    input: {
      readonly playerId: string;
      readonly action: TAction;
      readonly now: number;
    },
  ): GameActionResult<TFullState>;
  onPlayerLeftPlaying(
    state: TFullState,
    input: {
      readonly playerId: string;
      readonly now: number;
    },
  ): GameLifecycleTransition<TFullState>;
  onRoundTimeout(
    state: TFullState,
    input: {
      readonly now: number;
    },
  ): GameLifecycleTransition<TFullState>;
  endMatchEarly(
    state: TFullState,
    input: {
      readonly now: number;
    },
  ): TFullState;
  resetToLobby(state: TFullState): TFullState;
  projectForViewer(state: TFullState, viewerId: string | null): TViewerState;
}

function isNonEmptyString(value: unknown, maxLen: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLen;
}

export function parseClientEnvelope(raw: string): ClientEnvelope | null {
  if (raw.length === 0 || raw.length > MAX_WS_MESSAGE_BYTES) {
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
  switch (obj.type) {
    case 'auth':
      if (
        isNonEmptyString(obj.seatToken, 128) &&
        typeof obj.protocolVersion === 'number' &&
        Number.isInteger(obj.protocolVersion) &&
        isNonEmptyString(obj.dataAsOf, 64)
      ) {
        return {
          type: 'auth',
          seatToken: obj.seatToken,
          protocolVersion: obj.protocolVersion,
          dataAsOf: obj.dataAsOf,
        };
      }
      return null;
    case 'set_nickname':
      return typeof obj.nickname === 'string' && obj.nickname.length <= 64
        ? { type: 'set_nickname', nickname: obj.nickname }
        : null;
    case 'update_settings':
      return { type: 'update_settings', settings: obj.settings };
    case 'switch_role':
      return obj.role === 'player' || obj.role === 'spectator'
        ? { type: 'switch_role', role: obj.role }
        : null;
    case 'start_game':
      return isNonEmptyString(obj.actionId, 64)
        ? { type: 'start_game', actionId: obj.actionId }
        : null;
    case 'end_match':
      return isNonEmptyString(obj.actionId, 64)
        ? { type: 'end_match', actionId: obj.actionId }
        : null;
    case 'return_lobby':
      return isNonEmptyString(obj.actionId, 64)
        ? { type: 'return_lobby', actionId: obj.actionId }
        : null;
    case 'action':
      return isNonEmptyString(obj.actionId, 64)
        ? { type: 'action', actionId: obj.actionId, payload: obj.payload }
        : null;
    case 'ephemeral':
      return { type: 'ephemeral', payload: obj.payload };
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}
