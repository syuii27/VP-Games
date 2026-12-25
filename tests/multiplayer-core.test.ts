import { describe, expect, it } from 'vitest';
import { createCsGuessMultiplayerAdapter } from '../src/games/cs-guess/multiplayer';
import {
  ALL_OFFLINE_EXPIRE_MS,
  BETWEEN_ROUNDS_HOST_TRANSFER_MS,
  IDLE_EXPIRE_MS,
  LOBBY_HOST_TRANSFER_MS,
  MAX_ROOM_LIFETIME_MS,
  MAX_WS_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  ZOMBIE_OFFLINE_BENCH_MS,
  authenticateSeat,
  buildRoomViewSnapshot,
  computeNextAlarmAt,
  createDefaultNickname,
  createRoomState,
  endRoomMatchEarly,
  generateRoomCode,
  handleRoomAction,
  isValidRoomCode,
  joinRoom,
  leaveRoom,
  markSeatDisconnected,
  normalizeRoomCode,
  parseClientEnvelope,
  processRoomAlarms,
  returnRoomToLobby,
  sanitizeNickname,
  setMemberNickname,
  startNextRoundOrMatch,
  switchMemberRole,
  updateRoomSettings,
  type IdGenerator,
} from '../src/multiplayer';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import { createSampleDataset } from './fixtures/csGuessFixture';

function createSeqIds(): IdGenerator {
  let seq = 0;
  return {
    nextPlayerId: () => `p_${++seq}`,
    nextSeatToken: () => `tok_secret_${seq}_${'x'.repeat(16)}`,
  };
}

function createConstantRng(value: number): () => number {
  return () => value;
}

describe('room code and nickname helpers', () => {
  it('validates, normalizes, and generates unambiguous 5-char room codes', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(normalizeRoomCode(' ab2cd ')).toBe('AB2CD');
    expect(normalizeRoomCode('ab 2c d')).toBe('AB2CD');
    expect(isValidRoomCode('23456')).toBe(true);

    // Excluded ambiguous characters: 0, O, 1, I, L
    for (const bad of ['0ABCD', 'OABCD', '1ABCD', 'IABCD', 'LABCD', 'ABCD', 'ABCDEF']) {
      expect(normalizeRoomCode(bad)).toBeNull();
    }

    let step = 0;
    const code = generateRoomCode(() => {
      step += 1;
      return (step * 0.17) % 1;
    });
    expect(isValidRoomCode(code)).toBe(true);
  });

  it('sanitizes nicknames cleanly across Unicode code points and control chars', () => {
    expect(sanitizeNickname('  NiKo \u200B  Fan  ')).toBe('NiKo Fan');
    expect(sanitizeNickname('\u0000\u200B   ')).toBeNull();
    // 13 emoji code points must truncate cleanly to 12 without splitting surrogate pairs
    const emojiInput = '🔥'.repeat(13);
    const cleaned = sanitizeNickname(emojiInput);
    expect(cleaned).not.toBeNull();
    expect(Array.from(cleaned!)).toHaveLength(12);
    expect(createDefaultNickname(3)).toBe('玩家 3');
  });

  it('parses valid client envelopes and rejects oversized or malformed messages', () => {
    expect(
      parseClientEnvelope(
        JSON.stringify({
          type: 'auth',
          seatToken: 'tok_1',
          protocolVersion: 1,
          dataAsOf: 'singapore-2026',
        }),
      ),
    ).toEqual({
      type: 'auth',
      seatToken: 'tok_1',
      protocolVersion: 1,
      dataAsOf: 'singapore-2026',
    });
    expect(parseClientEnvelope(JSON.stringify({ type: 'leave' }))).toEqual({ type: 'leave' });
    expect(parseClientEnvelope('invalid-json')).toBeNull();
    expect(parseClientEnvelope(JSON.stringify({ type: 'start_game', actionId: '' }))).toBeNull();
    expect(parseClientEnvelope('a'.repeat(MAX_WS_MESSAGE_BYTES + 1))).toBeNull();
  });
});

describe('generic roomCore state machine', () => {
  const dataset = createSampleDataset();
  const adapter = createCsGuessMultiplayerAdapter(dataset, DEFAULT_POOL_CONFIG);

  it('enforces player/spectator capacities, latecomer spectating, and never leaks seatToken', () => {
    const ids = createSeqIds();
    const t0 = 1_700_000_000_000;
    const created = createRoomState(adapter, {
      roomCode: 'AB2CD',
      nickname: '房主',
      now: t0,
      ids,
    });
    let room = created.room;
    const host = created.host;
    room = authenticateSeat(room, host.seatToken, t0 + 10).ok
      ? (authenticateSeat(room, host.seatToken, t0 + 10) as { ok: true; room: typeof room }).room
      : room;

    // Fill remaining 7 player seats (total 8 players)
    const tokens = [host.seatToken];
    for (let i = 0; i < 7; i += 1) {
      const joined = joinRoom(room, { now: t0 + 20 + i, ids });
      expect(joined.ok).toBe(true);
      if (joined.ok) {
        expect(joined.member.role).toBe('player');
        expect(joined.member.badgeIndex).toBe(i + 2);
        tokens.push(joined.member.seatToken);
        const authed = authenticateSeat(joined.room, joined.member.seatToken, t0 + 30 + i);
        expect(authed.ok).toBe(true);
        if (authed.ok) room = authed.room;
      }
    }

    // Next 8 joins enter spectator seats
    for (let i = 0; i < 8; i += 1) {
      const joined = joinRoom(room, { now: t0 + 100 + i, ids });
      expect(joined.ok).toBe(true);
      if (joined.ok) {
        expect(joined.member.role).toBe('spectator');
        expect(joined.member.badgeIndex).toBeNull();
        room = joined.room;
      }
    }

    // 17th user is rejected cleanly
    const overflow = joinRoom(room, { now: t0 + 200, ids });
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) {
      expect(overflow.code).toBe('room-full');
    }

    // Snapshot never leaks any seatToken
    const snapshot = buildRoomViewSnapshot(room, host.playerId, adapter, t0 + 300);
    const serialized = JSON.stringify(snapshot);
    for (const token of tokens) {
      expect(serialized).not.toContain(token);
    }
  });

  it('benches stale offline zombie players (>= 20s) on next round start and blocks < 2 online players', () => {
    const ids = createSeqIds();
    const t0 = 1_700_000_000_000;
    const created = createRoomState(adapter, { roomCode: 'AB2CD', now: t0, ids });
    let room = created.room;
    const host = created.host;

    const j2 = joinRoom(room, { nickname: '离线队友', now: t0 + 10, ids });
    expect(j2.ok).toBe(true);
    if (!j2.ok) return;
    room = j2.room;
    const p2 = j2.member;

    const j3 = joinRoom(room, { nickname: '在线队友', now: t0 + 20, ids });
    expect(j3.ok).toBe(true);
    if (!j3.ok) return;
    room = j3.room;
    const p3 = j3.member;

    for (const tok of [host.seatToken, p2.seatToken, p3.seatToken]) {
      const a = authenticateSeat(room, tok, t0 + 30);
      if (a.ok) room = a.room;
    }

    // p2 disconnects at t0 + 1000
    room = markSeatDisconnected(room, p2.playerId, t0 + 1000);

    // At t0 + 25_000 (24s offline >= 20s), host starts: p2 is benched to spectator, host + p3 start cleanly
    const started = startNextRoundOrMatch(room, adapter, {
      playerId: host.playerId,
      actionId: 'start_1',
      now: t0 + 1000 + ZOMBIE_OFFLINE_BENCH_MS + 4000,
      rng: createConstantRng(0),
    });
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.notices.some((n) => n.code === 'zombies-benched')).toBe(true);
    expect(started.room.phase).toBe('playing');
    const p2After = started.room.members.find((m) => m.playerId === p2.playerId);
    expect(p2After?.role).toBe('spectator');
    expect(p2After?.badgeIndex).toBeNull();

    // Idempotent duplicate actionId is a no-op
    const dupStart = startNextRoundOrMatch(started.room, adapter, {
      playerId: host.playerId,
      actionId: 'start_1',
      now: t0 + 26_000,
      rng: createConstantRng(0),
    });
    expect(dupStart.ok).toBe(true);
    if (dupStart.ok) {
      expect(dupStart.changed).toBe(false);
    }

    // Cannot rename or switch roles while playing
    const badRename = setMemberNickname(started.room, host.playerId, '新名', t0 + 27_000);
    expect(badRename.ok).toBe(false);
    const badSwitch = switchMemberRole(started.room, p2.playerId, 'player', t0 + 27_000);
    expect(badSwitch.ok).toBe(false);

    // Now test < 2 online players rejected
    let smallRoom = createRoomState(adapter, { roomCode: 'CD3EF', now: t0, ids }).room;
    const smallHost = smallRoom.members[0]!;
    const s2 = joinRoom(smallRoom, { now: t0 + 10, ids });
    if (!s2.ok) return;
    smallRoom = s2.room;
    smallRoom = (authenticateSeat(smallRoom, smallHost.seatToken, t0 + 20) as { ok: true; room: typeof smallRoom }).room;
    smallRoom = (authenticateSeat(smallRoom, s2.member.seatToken, t0 + 20) as { ok: true; room: typeof smallRoom }).room;
    smallRoom = markSeatDisconnected(smallRoom, s2.member.playerId, t0 + 1000);

    const blockedStart = startNextRoundOrMatch(smallRoom, adapter, {
      playerId: smallHost.playerId,
      actionId: 'start_blocked',
      now: t0 + 30_000,
      rng: createConstantRng(0),
    });
    expect(blockedStart.ok).toBe(false);
    if (!blockedStart.ok) {
      expect(blockedStart.code).toBe('not-enough-players');
    }
  });

  it('schedules single-alarm multi-deadlines accurately (timeout -> host transfer -> expiry)', () => {
    const ids = createSeqIds();
    const t0 = 1_700_000_000_000;
    const created = createRoomState(adapter, {
      roomCode: 'EF4GH',
      nickname: '房主A',
      rawSettings: { roundDurationSec: 90, roundsTotal: 3 },
      now: t0,
      ids,
    });
    let room = created.room;
    const host = created.host;
    const j2 = joinRoom(room, { nickname: '队员B', now: t0 + 10, ids });
    if (!j2.ok) return;
    room = j2.room;
    const p2 = j2.member;

    room = (authenticateSeat(room, host.seatToken, t0 + 20) as { ok: true; room: typeof room }).room;
    room = (authenticateSeat(room, p2.seatToken, t0 + 20) as { ok: true; room: typeof room }).room;

    // Lobby host disconnect triggers 60s transfer alarm
    const lobbyHostOff = markSeatDisconnected(room, host.playerId, t0 + 1000);
    expect(lobbyHostOff.hostTransferAt).toBe(t0 + 1000 + LOBBY_HOST_TRANSFER_MS);
    expect(computeNextAlarmAt(lobbyHostOff)).toBe(t0 + 1000 + LOBBY_HOST_TRANSFER_MS);

    // Host comes back, updates settings, starts round
    room = (authenticateSeat(lobbyHostOff, host.seatToken, t0 + 2000) as { ok: true; room: typeof room }).room;
    expect(room.hostTransferAt).toBeNull();

    const updated = updateRoomSettings(room, adapter, host.playerId, { roundDurationSec: 90, roundsTotal: 3 }, t0 + 2500);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    room = updated.room;

    const started = startNextRoundOrMatch(room, adapter, {
      playerId: host.playerId,
      actionId: 'go_1',
      now: t0 + 3000,
      rng: createConstantRng(0),
    });
    if (!started.ok) return;
    room = started.room;
    const roundDeadline = t0 + 3000 + 90_000;
    expect(computeNextAlarmAt(room)).toBe(roundDeadline);

    // Host disconnects mid-round at t0 + 10_000: no transfer during playing
    room = markSeatDisconnected(room, host.playerId, t0 + 10_000);
    expect(room.hostTransferAt).toBeNull();
    expect(computeNextAlarmAt(room)).toBe(roundDeadline);

    // Round times out -> moves to round_end, schedules host transfer 15s AFTER round end
    const afterTimeout = processRoomAlarms(room, adapter, roundDeadline);
    expect(afterTimeout.shouldDestroy).toBe(false);
    expect(afterTimeout.room.phase).toBe('round_end');
    expect(afterTimeout.room.hostTransferAt).toBe(roundDeadline + BETWEEN_ROUNDS_HOST_TRANSFER_MS);
    expect(computeNextAlarmAt(afterTimeout.room)).toBe(roundDeadline + BETWEEN_ROUNDS_HOST_TRANSFER_MS);

    // 15s later, host transfers to p2
    const afterTransfer = processRoomAlarms(
      afterTimeout.room,
      adapter,
      roundDeadline + BETWEEN_ROUNDS_HOST_TRANSFER_MS,
    );
    expect(afterTransfer.room.hostId).toBe(p2.playerId);
    expect(afterTransfer.notices.some((n) => n.code === 'host-transferred')).toBe(true);

    // New host can end match early and return to lobby
    const endedEarly = endRoomMatchEarly(afterTransfer.room, adapter, {
      playerId: p2.playerId,
      actionId: 'end_early',
      now: roundDeadline + 20_000,
    });
    expect(endedEarly.ok).toBe(true);
    if (!endedEarly.ok) return;
    expect(endedEarly.room.phase).toBe('match_end');

    const backLobby = returnRoomToLobby(endedEarly.room, adapter, {
      playerId: p2.playerId,
      actionId: 'back_lobby',
      now: roundDeadline + 21_000,
    });
    expect(backLobby.ok).toBe(true);
    if (!backLobby.ok) return;
    expect(backLobby.room.phase).toBe('lobby');

    // All members go offline -> expires after 5 minutes
    const allOff = markSeatDisconnected(backLobby.room, p2.playerId, roundDeadline + 22_000);
    expect(computeNextAlarmAt(allOff)).toBe(roundDeadline + 22_000 + ALL_OFFLINE_EXPIRE_MS);
    const destroyed = processRoomAlarms(allOff, adapter, roundDeadline + 22_000 + ALL_OFFLINE_EXPIRE_MS);
    expect(destroyed.shouldDestroy).toBe(true);

    // Idle expiry and 4h lifetime guard
    const idleDestroyed = processRoomAlarms(backLobby.room, adapter, backLobby.room.lastActivityAt + IDLE_EXPIRE_MS);
    expect(idleDestroyed.shouldDestroy).toBe(true);
    const lifetimeDestroyed = processRoomAlarms(backLobby.room, adapter, backLobby.room.createdAt + MAX_ROOM_LIFETIME_MS);
    expect(lifetimeDestroyed.shouldDestroy).toBe(true);
  });

  it('handles active leave immediately (host transfer, playing forfeit, and empty room destroy)', () => {
    const ids = createSeqIds();
    const t0 = 1_700_000_000_000;
    const created = createRoomState(adapter, { roomCode: 'GH5JK', now: t0, ids });
    let room = created.room;
    const host = created.host;
    const j2 = joinRoom(room, { now: t0 + 10, ids });
    if (!j2.ok) return;
    room = j2.room;
    const p2 = j2.member;

    room = (authenticateSeat(room, host.seatToken, t0 + 20) as { ok: true; room: typeof room }).room;
    room = (authenticateSeat(room, p2.seatToken, t0 + 20) as { ok: true; room: typeof room }).room;

    const started = startNextRoundOrMatch(room, adapter, {
      playerId: host.playerId,
      actionId: 'start_leave',
      now: t0 + 1000,
      rng: createConstantRng(0),
    });
    if (!started.ok) return;
    room = started.room;

    // p2 forfeits first
    const forfeited = handleRoomAction(room, adapter, {
      playerId: p2.playerId,
      actionId: 'forfeit_p2',
      rawPayload: { kind: 'forfeit' },
      now: t0 + 2000,
    });
    expect(forfeited.ok).toBe(true);
    if (!forfeited.ok) return;
    expect(forfeited.room.phase).toBe('playing');

    // Host actively leaves mid-round -> host transfers to p2 AND round ends as all-out
    const hostLeft = leaveRoom(forfeited.room, adapter, {
      playerId: host.playerId,
      now: t0 + 3000,
    });
    expect(hostLeft.ok).toBe(true);
    if (!hostLeft.ok) return;
    expect(hostLeft.room.hostId).toBe(p2.playerId);
    expect(hostLeft.room.phase).toBe('round_end');

    // Last member leaves -> room marked shouldDestroy
    const lastLeft = leaveRoom(hostLeft.room, adapter, {
      playerId: p2.playerId,
      now: t0 + 4000,
    });
    expect(lastLeft.ok).toBe(true);
    if (lastLeft.ok) {
      expect(lastLeft.shouldDestroy).toBe(true);
    }
  });
});
