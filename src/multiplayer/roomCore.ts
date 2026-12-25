import { createDefaultNickname, sanitizeNickname } from './nickname';
import {
  DEFAULT_MAX_SPECTATORS,
  type GameRoomAdapter,
  type PublicMember,
  type RoomErrorCode,
  type RoomNotice,
  type RoomPhase,
  type RoomViewSnapshot,
  type SeatRecord,
  type SeatRole,
} from './protocol';

export const LOBBY_HOST_TRANSFER_MS = 60_000;
export const BETWEEN_ROUNDS_HOST_TRANSFER_MS = 15_000;
export const ZOMBIE_OFFLINE_BENCH_MS = 20_000;
export const ALL_OFFLINE_EXPIRE_MS = 5 * 60_000;
export const IDLE_EXPIRE_MS = 30 * 60_000;
export const MAX_ROOM_LIFETIME_MS = 4 * 60 * 60_000;
export const RECENT_ACTION_ID_LIMIT = 64;

export interface RoomRecord<TFullState = unknown, TSettings = unknown> {
  readonly roomCode: string;
  readonly gameId: string;
  readonly dataAsOf: string;
  readonly rev: number;
  readonly phase: RoomPhase;
  readonly hostId: string;
  readonly maxPlayers: number;
  readonly maxSpectators: number;
  readonly nextSeatSeq: number;
  readonly createdAt: number;
  readonly lastActivityAt: number;
  readonly allOfflineSince: number | null;
  readonly hostTransferAt: number | null;
  readonly roundDeadlineAt: number | null;
  readonly startDate: string;
  readonly settings: TSettings;
  readonly members: readonly SeatRecord[];
  readonly processedActionIds: readonly string[];
  readonly gameState: TFullState;
}

export type RoomMutationResult<TFullState, TSettings> =
  | {
      readonly ok: true;
      readonly room: RoomRecord<TFullState, TSettings>;
      readonly changed: boolean;
      readonly notices: readonly RoomNotice[];
      readonly shouldDestroy?: boolean;
    }
  | {
      readonly ok: false;
      readonly code: RoomErrorCode;
      readonly message: string;
    };

export interface AlarmProcessResult<TFullState, TSettings> {
  readonly room: RoomRecord<TFullState, TSettings>;
  readonly changed: boolean;
  readonly notices: readonly RoomNotice[];
  readonly shouldDestroy: boolean;
}

export interface IdGenerator {
  nextPlayerId(): string;
  nextSeatToken(): string;
}

function allocateBadgeIndex(members: readonly SeatRecord[], maxPlayers: number): number | null {
  const used = new Set<number>();
  for (const member of members) {
    if (member.role === 'player' && member.badgeIndex !== null) {
      used.add(member.badgeIndex);
    }
  }
  for (let i = 1; i <= maxPlayers; i += 1) {
    if (!used.has(i)) {
      return i;
    }
  }
  return null;
}

function countByRole(members: readonly SeatRecord[], role: SeatRole): number {
  let count = 0;
  for (const m of members) {
    if (m.role === role) {
      count += 1;
    }
  }
  return count;
}

function hasAnyOnlineMember(members: readonly SeatRecord[]): boolean {
  return members.some((m) => m.connected);
}

function findNextHost(members: readonly SeatRecord[], excludePlayerId?: string): SeatRecord | null {
  const candidates = members
    .filter((m) => m.playerId !== excludePlayerId)
    .sort((a, b) => a.seatSeq - b.seatSeq);

  return (
    candidates.find((m) => m.connected && m.role === 'player') ??
    candidates.find((m) => m.connected && m.role === 'spectator') ??
    candidates.find((m) => m.role === 'player') ??
    candidates[0] ??
    null
  );
}

function computeHostTransferAt(
  phase: RoomPhase,
  hostId: string,
  members: readonly SeatRecord[],
  now: number,
  floorStartAt?: number,
): number | null {
  if (phase === 'playing') {
    return null;
  }
  const host = members.find((m) => m.playerId === hostId);
  if (!host || host.connected) {
    return null;
  }
  const hasOtherOnline = members.some((m) => m.playerId !== hostId && m.connected);
  if (!hasOtherOnline) {
    return null;
  }
  const offlineSince = host.disconnectedAt ?? now;
  const baseAt = floorStartAt !== undefined ? Math.max(offlineSince, floorStartAt) : offlineSince;
  const delay = phase === 'lobby' ? LOBBY_HOST_TRANSFER_MS : BETWEEN_ROUNDS_HOST_TRANSFER_MS;
  return baseAt + delay;
}

function appendActionId(ids: readonly string[], actionId: string): readonly string[] {
  const next = [...ids, actionId];
  return next.length > RECENT_ACTION_ID_LIMIT
    ? next.slice(next.length - RECENT_ACTION_ID_LIMIT)
    : next;
}

/**
 * Formats a calendar date in UTC+8 as the deterministic server fallback when the host omits startDate.
 */
export function formatUtcPlus8Date(nowMs: number): string {
  const shifted = new Date(nowMs + 8 * 60 * 60_000);
  const year = String(shifted.getUTCFullYear()).padStart(4, '0');
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createRoomState<TFullState, TViewerState, TSettings, TAction>(
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: {
    readonly roomCode: string;
    readonly nickname?: string;
    readonly rawSettings?: unknown;
    readonly startDate?: string;
    readonly now: number;
    readonly ids: IdGenerator;
    readonly maxSpectators?: number;
  },
): {
  readonly room: RoomRecord<TFullState, TSettings>;
  readonly host: SeatRecord;
} {
  const defaultSettings = adapter.getDefaultSettings();
  const settings =
    input.rawSettings !== undefined
      ? (adapter.parseSettings(input.rawSettings, defaultSettings) ?? defaultSettings)
      : defaultSettings;

  const nickname =
    input.nickname !== undefined
      ? (sanitizeNickname(input.nickname) ?? createDefaultNickname(1))
      : createDefaultNickname(1);

  const host: SeatRecord = {
    playerId: input.ids.nextPlayerId(),
    seatToken: input.ids.nextSeatToken(),
    nickname,
    role: 'player',
    badgeIndex: 1,
    seatSeq: 1,
    joinedAt: input.now,
    connected: false,
    disconnectedAt: input.now,
  };

  const room: RoomRecord<TFullState, TSettings> = {
    roomCode: input.roomCode,
    gameId: adapter.gameId,
    dataAsOf: adapter.getDataAsOf(),
    rev: 1,
    phase: 'lobby',
    hostId: host.playerId,
    maxPlayers: adapter.maxPlayers,
    maxSpectators: input.maxSpectators ?? DEFAULT_MAX_SPECTATORS,
    nextSeatSeq: 2,
    createdAt: input.now,
    lastActivityAt: input.now,
    allOfflineSince: input.now,
    hostTransferAt: null,
    roundDeadlineAt: null,
    startDate: input.startDate ?? formatUtcPlus8Date(input.now),
    settings,
    members: [host],
    processedActionIds: [],
    gameState: adapter.createInitialState(settings),
  };

  return { room, host };
}

export function joinRoom<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
  input: {
    readonly nickname?: string;
    readonly now: number;
    readonly ids: IdGenerator;
  },
):
  | {
      readonly ok: true;
      readonly room: RoomRecord<TFullState, TSettings>;
      readonly member: SeatRecord;
    }
  | {
      readonly ok: false;
      readonly code: RoomErrorCode;
      readonly message: string;
    } {
  const playerCount = countByRole(room.members, 'player');
  const spectatorCount = countByRole(room.members, 'spectator');

  let role: SeatRole;
  let badgeIndex: number | null = null;
  if (room.phase === 'lobby' && playerCount < room.maxPlayers) {
    role = 'player';
    badgeIndex = allocateBadgeIndex(room.members, room.maxPlayers);
  } else if (spectatorCount < room.maxSpectators) {
    role = 'spectator';
  } else {
    return {
      ok: false,
      code: 'room-full',
      message: '房间已满，请等待空位或新建房间。',
    };
  }

  const seatSeq = room.nextSeatSeq;
  const nickname =
    input.nickname !== undefined
      ? (sanitizeNickname(input.nickname) ?? createDefaultNickname(seatSeq))
      : createDefaultNickname(seatSeq);

  const member: SeatRecord = {
    playerId: input.ids.nextPlayerId(),
    seatToken: input.ids.nextSeatToken(),
    nickname,
    role,
    badgeIndex,
    seatSeq,
    joinedAt: input.now,
    connected: false,
    disconnectedAt: input.now,
  };

  const nextMembers = [...room.members, member];
  return {
    ok: true,
    member,
    room: {
      ...room,
      rev: room.rev + 1,
      nextSeatSeq: seatSeq + 1,
      lastActivityAt: input.now,
      members: nextMembers,
    },
  };
}

export function authenticateSeat<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
  seatToken: string,
  now: number,
):
  | {
      readonly ok: true;
      readonly room: RoomRecord<TFullState, TSettings>;
      readonly member: SeatRecord;
      readonly changed: boolean;
    }
  | { readonly ok: false } {
  const target = room.members.find((m) => m.seatToken === seatToken);
  if (!target) {
    return { ok: false };
  }

  const changed = !target.connected;
  const updatedMember: SeatRecord = {
    ...target,
    connected: true,
    disconnectedAt: null,
  };
  const nextMembers = room.members.map((m) =>
    m.playerId === target.playerId ? updatedMember : m,
  );
  const nextHostTransferAt = computeHostTransferAt(room.phase, room.hostId, nextMembers, now);

  return {
    ok: true,
    member: updatedMember,
    changed,
    room: {
      ...room,
      rev: changed ? room.rev + 1 : room.rev,
      lastActivityAt: now,
      allOfflineSince: null,
      hostTransferAt: nextHostTransferAt,
      members: nextMembers,
    },
  };
}

export function markSeatDisconnected<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
  playerId: string,
  now: number,
): RoomRecord<TFullState, TSettings> {
  const target = room.members.find((m) => m.playerId === playerId);
  if (!target || !target.connected) {
    return room;
  }

  const nextMembers = room.members.map((m) =>
    m.playerId === playerId ? { ...m, connected: false, disconnectedAt: now } : m,
  );
  const anyOnline = hasAnyOnlineMember(nextMembers);
  const nextHostTransferAt = computeHostTransferAt(room.phase, room.hostId, nextMembers, now);

  return {
    ...room,
    rev: room.rev + 1,
    allOfflineSince: anyOnline ? null : (room.allOfflineSince ?? now),
    hostTransferAt: nextHostTransferAt,
    members: nextMembers,
  };
}

export function setMemberNickname<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
  playerId: string,
  rawNickname: string,
  now: number,
): RoomMutationResult<TFullState, TSettings> {
  if (room.phase === 'playing') {
    return { ok: false, code: 'invalid-phase', message: '对局进行中不可修改昵称。' };
  }
  const member = room.members.find((m) => m.playerId === playerId);
  if (!member) {
    return { ok: false, code: 'not-authenticated', message: '未找到座位。' };
  }
  const cleaned = sanitizeNickname(rawNickname);
  if (!cleaned) {
    return { ok: false, code: 'invalid-nickname', message: '昵称需为 1–12 个有效字符。' };
  }
  if (member.nickname === cleaned) {
    return { ok: true, room, changed: false, notices: [] };
  }

  const nextMembers = room.members.map((m) =>
    m.playerId === playerId ? { ...m, nickname: cleaned } : m,
  );
  return {
    ok: true,
    changed: true,
    notices: [],
    room: {
      ...room,
      rev: room.rev + 1,
      lastActivityAt: now,
      members: nextMembers,
    },
  };
}

export function updateRoomSettings<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  playerId: string,
  rawSettings: unknown,
  now: number,
): RoomMutationResult<TFullState, TSettings> {
  if (room.hostId !== playerId) {
    return { ok: false, code: 'not-host', message: '仅房主可调整房间设置。' };
  }
  if (room.phase !== 'lobby' && room.phase !== 'match_end') {
    return { ok: false, code: 'invalid-phase', message: '仅可在大厅或本轮结束后修改设置。' };
  }
  const parsed = adapter.parseSettings(rawSettings, room.settings);
  if (parsed === null) {
    return { ok: false, code: 'invalid-settings', message: '无效的房间设置。' };
  }

  return {
    ok: true,
    changed: true,
    notices: [],
    room: {
      ...room,
      rev: room.rev + 1,
      lastActivityAt: now,
      settings: parsed,
    },
  };
}

export function switchMemberRole<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
  playerId: string,
  targetRole: SeatRole,
  now: number,
): RoomMutationResult<TFullState, TSettings> {
  if (room.phase === 'playing') {
    return { ok: false, code: 'invalid-phase', message: '对局进行中不可切换席位。' };
  }
  const member = room.members.find((m) => m.playerId === playerId);
  if (!member) {
    return { ok: false, code: 'not-authenticated', message: '未找到座位。' };
  }
  if (member.role === targetRole) {
    return { ok: true, room, changed: false, notices: [] };
  }

  if (targetRole === 'player') {
    const badgeIndex = allocateBadgeIndex(room.members, room.maxPlayers);
    if (badgeIndex === null) {
      return { ok: false, code: 'players-full', message: '参赛席已满，请先继续观战。' };
    }
    const nextMembers = room.members.map((m) =>
      m.playerId === playerId ? { ...m, role: 'player' as const, badgeIndex } : m,
    );
    return {
      ok: true,
      changed: true,
      notices: [],
      room: {
        ...room,
        rev: room.rev + 1,
        lastActivityAt: now,
        members: nextMembers,
      },
    };
  }

  if (countByRole(room.members, 'spectator') >= room.maxSpectators) {
    return { ok: false, code: 'spectators-full', message: '观战席已满。' };
  }
  const nextMembers = room.members.map((m) =>
    m.playerId === playerId ? { ...m, role: 'spectator' as const, badgeIndex: null } : m,
  );
  return {
    ok: true,
    changed: true,
    notices: [],
    room: {
      ...room,
      rev: room.rev + 1,
      lastActivityAt: now,
      members: nextMembers,
    },
  };
}

export function startNextRoundOrMatch<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: {
    readonly playerId: string;
    readonly actionId: string;
    readonly now: number;
    readonly rng: () => number;
  },
): RoomMutationResult<TFullState, TSettings> {
  if (room.processedActionIds.includes(input.actionId)) {
    return { ok: true, room, changed: false, notices: [] };
  }
  if (room.hostId !== input.playerId) {
    return { ok: false, code: 'not-host', message: '仅房主可开始对局。' };
  }
  if (room.phase === 'playing') {
    return { ok: false, code: 'invalid-phase', message: '当前小局仍在进行中。' };
  }

  const notices: RoomNotice[] = [];
  const benchedNames: string[] = [];
  let spectatorCount = countByRole(room.members, 'spectator');

  // Demote stale offline players (>= 20s) between rounds so departed users do not stall the timer.
  const cleanedMembers = room.members.map((member) => {
    const isStaleOfflinePlayer =
      member.role === 'player' &&
      !member.connected &&
      member.disconnectedAt !== null &&
      input.now - member.disconnectedAt >= ZOMBIE_OFFLINE_BENCH_MS;
    if (!isStaleOfflinePlayer) {
      return member;
    }
    benchedNames.push(member.nickname);
    if (spectatorCount < room.maxSpectators) {
      spectatorCount += 1;
      return { ...member, role: 'spectator' as const, badgeIndex: null };
    }
    return null;
  }).filter((m): m is SeatRecord => m !== null);

  const activePlayers = cleanedMembers.filter((m) => m.role === 'player');
  const onlinePlayers = activePlayers.filter((m) => m.connected);

  if (onlinePlayers.length < adapter.minPlayers) {
    const hadCleanup = benchedNames.length > 0;
    if (hadCleanup) {
      notices.push({
        code: 'zombies-benched',
        message: `已将离线成员移出参赛席：${benchedNames.join('、')}`,
      });
    }
    return {
      ok: false,
      code: 'not-enough-players',
      message: `至少需要 ${adapter.minPlayers} 名在线参赛者才能开局。`,
    };
  }

  if (benchedNames.length > 0) {
    notices.push({
      code: 'zombies-benched',
      message: `已将离线成员移出参赛席：${benchedNames.join('、')}`,
    });
  }

  const resetMatch = room.phase === 'lobby' || room.phase === 'match_end';
  const started = adapter.startRound(room.gameState, {
    playerIds: activePlayers.map((m) => m.playerId),
    settings: room.settings,
    startDate: room.startDate,
    now: input.now,
    rng: input.rng,
    resetMatch,
  });

  return {
    ok: true,
    changed: true,
    notices,
    room: {
      ...room,
      rev: room.rev + 1,
      phase: 'playing',
      lastActivityAt: input.now,
      hostTransferAt: null,
      roundDeadlineAt: started.deadlineAt,
      members: cleanedMembers,
      processedActionIds: appendActionId(room.processedActionIds, input.actionId),
      gameState: started.state,
    },
  };
}

export function handleRoomAction<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: {
    readonly playerId: string;
    readonly actionId: string;
    readonly rawPayload: unknown;
    readonly now: number;
  },
): RoomMutationResult<TFullState, TSettings> {
  if (room.processedActionIds.includes(input.actionId)) {
    return { ok: true, room, changed: false, notices: [] };
  }
  if (room.phase !== 'playing') {
    return { ok: false, code: 'invalid-phase', message: '当前不在对局阶段。' };
  }
  const member = room.members.find((m) => m.playerId === input.playerId);
  if (!member || member.role !== 'player') {
    return { ok: false, code: 'not-player', message: '仅参赛席成员可提交操作。' };
  }
  const action = adapter.parseAction(input.rawPayload);
  if (action === null) {
    return { ok: false, code: 'invalid-action', message: '无效的操作内容。' };
  }

  const outcome = adapter.applyAction(room.gameState, {
    playerId: input.playerId,
    action,
    now: input.now,
  });
  if (!outcome.ok) {
    return { ok: false, code: 'action-rejected', message: outcome.message };
  }

  const nextPhase = outcome.nextPhase;
  const nextRoundDeadlineAt = nextPhase === 'playing' ? room.roundDeadlineAt : null;
  const nextHostTransferAt = computeHostTransferAt(
    nextPhase,
    room.hostId,
    room.members,
    input.now,
    nextPhase !== 'playing' ? input.now : undefined,
  );

  return {
    ok: true,
    changed: true,
    notices: outcome.notice ? [outcome.notice] : [],
    room: {
      ...room,
      rev: room.rev + 1,
      phase: nextPhase,
      lastActivityAt: input.now,
      roundDeadlineAt: nextRoundDeadlineAt,
      hostTransferAt: nextHostTransferAt,
      processedActionIds: appendActionId(room.processedActionIds, input.actionId),
      gameState: outcome.state,
    },
  };
}

export function endRoomMatchEarly<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: { readonly playerId: string; readonly actionId: string; readonly now: number },
): RoomMutationResult<TFullState, TSettings> {
  if (room.processedActionIds.includes(input.actionId)) {
    return { ok: true, room, changed: false, notices: [] };
  }
  if (room.hostId !== input.playerId) {
    return { ok: false, code: 'not-host', message: '仅房主可结束本轮。' };
  }
  if (room.phase !== 'round_end') {
    return { ok: false, code: 'invalid-phase', message: '仅可在小局结算后提前结束本轮。' };
  }

  const nextState = adapter.endMatchEarly(room.gameState, { now: input.now });
  const nextHostTransferAt = computeHostTransferAt('match_end', room.hostId, room.members, input.now);

  return {
    ok: true,
    changed: true,
    notices: [{ code: 'match-ended', message: '房主已提前结束本轮。' }],
    room: {
      ...room,
      rev: room.rev + 1,
      phase: 'match_end',
      lastActivityAt: input.now,
      roundDeadlineAt: null,
      hostTransferAt: nextHostTransferAt,
      processedActionIds: appendActionId(room.processedActionIds, input.actionId),
      gameState: nextState,
    },
  };
}

export function returnRoomToLobby<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: { readonly playerId: string; readonly actionId: string; readonly now: number },
): RoomMutationResult<TFullState, TSettings> {
  if (room.processedActionIds.includes(input.actionId)) {
    return { ok: true, room, changed: false, notices: [] };
  }
  if (room.hostId !== input.playerId) {
    return { ok: false, code: 'not-host', message: '仅房主可返回大厅。' };
  }
  if (room.phase !== 'round_end' && room.phase !== 'match_end') {
    return { ok: false, code: 'invalid-phase', message: '当前无法返回大厅。' };
  }

  const nextState = adapter.resetToLobby(room.gameState);
  const nextHostTransferAt = computeHostTransferAt('lobby', room.hostId, room.members, input.now);

  return {
    ok: true,
    changed: true,
    notices: [],
    room: {
      ...room,
      rev: room.rev + 1,
      phase: 'lobby',
      lastActivityAt: input.now,
      roundDeadlineAt: null,
      hostTransferAt: nextHostTransferAt,
      processedActionIds: appendActionId(room.processedActionIds, input.actionId),
      gameState: nextState,
    },
  };
}

export function leaveRoom<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  input: { readonly playerId: string; readonly now: number },
): RoomMutationResult<TFullState, TSettings> {
  const leaving = room.members.find((m) => m.playerId === input.playerId);
  if (!leaving) {
    return { ok: true, room, changed: false, notices: [] };
  }

  const remaining = room.members.filter((m) => m.playerId !== input.playerId);
  if (remaining.length === 0) {
    return {
      ok: true,
      changed: true,
      shouldDestroy: true,
      notices: [],
      room: {
        ...room,
        rev: room.rev + 1,
        members: [],
        lastActivityAt: input.now,
        roundDeadlineAt: null,
        hostTransferAt: null,
      },
    };
  }

  const notices: RoomNotice[] = [
    { code: 'player-left', message: `${leaving.nickname} 离开了房间` },
  ];

  let nextHostId = room.hostId;
  if (room.hostId === input.playerId) {
    const replacement = findNextHost(remaining);
    if (replacement) {
      nextHostId = replacement.playerId;
      notices.push({
        code: 'host-transferred',
        message: `房主已移交给 ${replacement.nickname}`,
      });
    }
  }

  let nextPhase = room.phase;
  let nextGameState = room.gameState;
  let nextRoundDeadlineAt = room.roundDeadlineAt;

  if (room.phase === 'playing' && leaving.role === 'player') {
    const transition = adapter.onPlayerLeftPlaying(room.gameState, {
      playerId: input.playerId,
      now: input.now,
    });
    nextGameState = transition.state;
    nextPhase = transition.nextPhase;
    if (nextPhase !== 'playing') {
      nextRoundDeadlineAt = null;
    }
    if (transition.notice) {
      notices.push(transition.notice);
    }
  }

  const anyOnline = hasAnyOnlineMember(remaining);
  const nextHostTransferAt = computeHostTransferAt(
    nextPhase,
    nextHostId,
    remaining,
    input.now,
    room.phase === 'playing' && nextPhase !== 'playing' ? input.now : undefined,
  );

  return {
    ok: true,
    changed: true,
    notices,
    room: {
      ...room,
      rev: room.rev + 1,
      phase: nextPhase,
      hostId: nextHostId,
      lastActivityAt: input.now,
      allOfflineSince: anyOnline ? null : (room.allOfflineSince ?? input.now),
      hostTransferAt: nextHostTransferAt,
      roundDeadlineAt: nextRoundDeadlineAt,
      members: remaining,
      gameState: nextGameState,
    },
  };
}

export function computeNextAlarmAt<TFullState, TSettings>(
  room: RoomRecord<TFullState, TSettings>,
): number | null {
  const candidates: number[] = [room.createdAt + MAX_ROOM_LIFETIME_MS];

  if (room.roundDeadlineAt !== null && room.phase === 'playing') {
    candidates.push(room.roundDeadlineAt);
  }
  if (room.hostTransferAt !== null && room.phase !== 'playing') {
    candidates.push(room.hostTransferAt);
  }
  if (room.allOfflineSince !== null) {
    candidates.push(room.allOfflineSince + ALL_OFFLINE_EXPIRE_MS);
  }
  if (room.phase !== 'playing') {
    candidates.push(room.lastActivityAt + IDLE_EXPIRE_MS);
  }

  return candidates.length > 0 ? Math.min(...candidates) : null;
}

export function processRoomAlarms<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  now: number,
): AlarmProcessResult<TFullState, TSettings> {
  if (
    room.members.length === 0 ||
    now >= room.createdAt + MAX_ROOM_LIFETIME_MS ||
    (room.allOfflineSince !== null && now >= room.allOfflineSince + ALL_OFFLINE_EXPIRE_MS) ||
    (room.phase !== 'playing' && now >= room.lastActivityAt + IDLE_EXPIRE_MS)
  ) {
    return { room, changed: true, notices: [], shouldDestroy: true };
  }

  let current = room;
  let changed = false;
  const notices: RoomNotice[] = [];

  if (
    current.phase === 'playing' &&
    current.roundDeadlineAt !== null &&
    now >= current.roundDeadlineAt
  ) {
    const transition = adapter.onRoundTimeout(current.gameState, { now });
    const nextPhase = transition.nextPhase;
    const nextHostTransferAt = computeHostTransferAt(
      nextPhase,
      current.hostId,
      current.members,
      now,
      nextPhase !== 'playing' ? now : undefined,
    );
    current = {
      ...current,
      rev: current.rev + 1,
      phase: nextPhase,
      lastActivityAt: now,
      roundDeadlineAt: null,
      hostTransferAt: nextHostTransferAt,
      gameState: transition.state,
    };
    if (transition.notice) {
      notices.push(transition.notice);
    }
    changed = true;
  }

  if (
    current.phase !== 'playing' &&
    current.hostTransferAt !== null &&
    now >= current.hostTransferAt
  ) {
    const currentHost = current.members.find((m) => m.playerId === current.hostId);
    if (!currentHost || !currentHost.connected) {
      const replacement = findNextHost(current.members, current.hostId);
      if (replacement && replacement.connected) {
        current = {
          ...current,
          rev: current.rev + 1,
          hostId: replacement.playerId,
          hostTransferAt: null,
          lastActivityAt: now,
        };
        notices.push({
          code: 'host-transferred',
          message: `房主已移交给 ${replacement.nickname}`,
        });
        changed = true;
      } else {
        current = { ...current, hostTransferAt: null };
      }
    } else {
      current = { ...current, hostTransferAt: null };
    }
  }

  return { room: current, changed, notices, shouldDestroy: false };
}

export function toPublicMembers(
  members: readonly SeatRecord[],
  hostId: string,
): readonly PublicMember[] {
  return members.map((m) => ({
    playerId: m.playerId,
    nickname: m.nickname,
    role: m.role,
    badgeIndex: m.badgeIndex,
    isHost: m.playerId === hostId,
    connected: m.connected,
    disconnectedAt: m.disconnectedAt,
  }));
}

export function buildRoomViewSnapshot<TFullState, TViewerState, TSettings, TAction>(
  room: RoomRecord<TFullState, TSettings>,
  viewerId: string | null,
  adapter: GameRoomAdapter<TFullState, TViewerState, TSettings, TAction>,
  now: number,
): RoomViewSnapshot<TViewerState, TSettings> {
  const self = viewerId ? room.members.find((m) => m.playerId === viewerId) ?? null : null;
  return {
    roomCode: room.roomCode,
    gameId: room.gameId,
    dataAsOf: room.dataAsOf,
    rev: room.rev,
    phase: room.phase,
    hostId: room.hostId,
    selfId: self?.playerId ?? null,
    selfRole: self?.role ?? null,
    maxPlayers: room.maxPlayers,
    maxSpectators: room.maxSpectators,
    settings: room.settings,
    members: toPublicMembers(room.members, room.hostId),
    serverNow: now,
    roundDeadlineAt: room.roundDeadlineAt,
    game: adapter.projectForViewer(room.gameState, self?.playerId ?? null),
  };
}
