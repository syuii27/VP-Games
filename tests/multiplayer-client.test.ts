import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RoomClient,
  type RoomConnectionStatus,
  type WebSocketLike,
} from '../src/multiplayer/client';
import {
  MP_PROTOCOL_VERSION,
  WS_CLOSE_CODE,
  WS_PING_REQUEST,
  WS_PING_RESPONSE,
} from '../src/multiplayer/protocol';

class FakeWebSocket implements WebSocketLike {
  readyState = 0; // CONNECTING
  readonly sent: string[] = [];
  readonly url: string;
  closedWith: { code?: number; reason?: string } | null = null;

  private readonly openListeners: Array<() => void> = [];
  private readonly messageListeners: Array<(event: { data: unknown }) => void> = [];
  private readonly closeListeners: Array<(event: { code: number; reason: string }) => void> = [];
  private readonly errorListeners: Array<() => void> = [];

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closedWith = { code, reason };
    this.readyState = 3;
  }

  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', listener: (event: { code: number; reason: string }) => void): void;
  addEventListener(type: 'error', listener: () => void): void;
  addEventListener(
    type: 'open' | 'message' | 'close' | 'error',
    listener: (...args: never[]) => void,
  ): void {
    if (type === 'open') this.openListeners.push(listener as () => void);
    if (type === 'message') this.messageListeners.push(listener as (event: { data: unknown }) => void);
    if (type === 'close') this.closeListeners.push(listener as (event: { code: number; reason: string }) => void);
    if (type === 'error') this.errorListeners.push(listener as () => void);
  }

  emitOpen(): void {
    this.readyState = 1;
    for (const fn of this.openListeners) fn();
  }

  emitMessage(data: unknown): void {
    for (const fn of this.messageListeners) fn({ data });
  }

  emitClose(code: number, reason = ''): void {
    this.readyState = 3;
    for (const fn of this.closeListeners) fn({ code, reason });
  }
}

function makeFakeStateEnvelope(rev: number): string {
  return JSON.stringify({
    type: 'state',
    snapshot: {
      roomCode: 'AB2CD',
      gameId: 'cs-guess',
      dataAsOf: 'singapore-2026',
      rev,
      phase: 'lobby',
      hostId: 'p_1',
      selfId: 'p_1',
      selfRole: 'player',
      maxPlayers: 8,
      maxSpectators: 8,
      settings: { roundDurationSec: 120, roundsTotal: 5 },
      members: [],
      serverNow: 1_700_000_000_000,
      roundDeadlineAt: null,
      game: {},
    },
  });
}

describe('RoomClient generation-safe reconnection and heartbeats', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('authenticates via first message (not URL), runs 22s ping/pong, and ignores stale socket close events', () => {
    const sockets: FakeWebSocket[] = [];
    const statuses: RoomConnectionStatus[] = [];
    const revs: number[] = [];

    const client = new RoomClient({
      roomCode: 'AB2CD',
      seatToken: 'secret_tok_123',
      dataAsOf: 'singapore-2026',
      wsUrl: 'wss://play.66666657.xyz/ws/rooms/AB2CD',
      createSocket: (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      rng: () => 0,
      onStatus: (status) => statuses.push(status),
      onSnapshot: (snap) => revs.push(snap.rev),
    });

    client.connect();
    expect(sockets).toHaveLength(1);
    const ws1 = sockets[0]!;
    expect(ws1.url).not.toContain('secret_tok_123');

    ws1.emitOpen();
    expect(JSON.parse(ws1.sent[0]!)).toEqual({
      type: 'auth',
      seatToken: 'secret_tok_123',
      protocolVersion: MP_PROTOCOL_VERSION,
      dataAsOf: 'singapore-2026',
    });

    ws1.emitMessage(makeFakeStateEnvelope(1));
    expect(client.getStatus()).toBe('connected');
    expect(revs).toEqual([1]);

    // 22s heartbeat ping + pong
    vi.advanceTimersByTime(22_000);
    expect(ws1.sent[1]).toBe(WS_PING_REQUEST);
    ws1.emitMessage(WS_PING_RESPONSE);

    // Next ping times out after 8s -> triggers close -> reconnect
    vi.advanceTimersByTime(22_000);
    expect(ws1.sent[2]).toBe(WS_PING_REQUEST);
    vi.advanceTimersByTime(8_000);
    expect(ws1.closedWith?.reason).toBe('heartbeat-timeout');

    // Simulate mobile resume BEFORE ws1 emits its async close event
    client.handleResume();
    expect(sockets).toHaveLength(2);
    const ws2 = sockets[1]!;
    ws2.emitOpen();
    ws2.emitMessage(makeFakeStateEnvelope(2));
    expect(client.getStatus()).toBe('connected');

    // Stale ws1 now emits late close and late message -> MUST be completely ignored
    ws1.emitMessage(makeFakeStateEnvelope(999));
    ws1.emitClose(1006, 'stale-drop');
    expect(client.getStatus()).toBe('connected');
    expect(sockets).toHaveLength(2);
    expect(revs).toEqual([1, 2]);

    client.dispose();
  });

  it('stops reconnecting permanently on non-retryable close codes (e.g. 4001 replaced)', () => {
    const sockets: FakeWebSocket[] = [];
    let lastCloseCode = 0;

    const client = new RoomClient({
      roomCode: 'AB2CD',
      seatToken: 'tok_a',
      dataAsOf: 'singapore-2026',
      wsUrl: 'wss://play.66666657.xyz/ws/rooms/AB2CD',
      createSocket: (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      rng: () => 0,
      onStatus: (_status, info) => {
        if (info) lastCloseCode = info.code;
      },
    });

    client.connect();
    sockets[0]!.emitOpen();
    sockets[0]!.emitMessage(makeFakeStateEnvelope(1));

    // Another tab took over the seat
    sockets[0]!.emitClose(WS_CLOSE_CODE.REPLACED, 'replaced');
    expect(client.getStatus()).toBe('closed');
    expect(lastCloseCode).toBe(WS_CLOSE_CODE.REPLACED);

    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    client.handleResume();
    expect(sockets).toHaveLength(1);

    client.dispose();
  });

  it('caps automatic reconnect attempts and allows manual recovery afterward', () => {
    const sockets: FakeWebSocket[] = [];

    const client = new RoomClient({
      roomCode: 'AB2CD',
      seatToken: 'tok_b',
      dataAsOf: 'singapore-2026',
      wsUrl: 'wss://play.66666657.xyz/ws/rooms/AB2CD',
      maxAutoReconnects: 2,
      createSocket: (url) => {
        const ws = new FakeWebSocket(url);
        sockets.push(ws);
        return ws;
      },
      rng: () => 0,
    });

    client.connect();
    expect(sockets).toHaveLength(1);
    sockets[0]!.emitClose(1006, 'drop-1');
    expect(client.getStatus()).toBe('reconnecting');

    vi.advanceTimersByTime(1_000);
    expect(sockets).toHaveLength(2);
    sockets[1]!.emitClose(1006, 'drop-2');
    expect(client.getStatus()).toBe('reconnecting');

    vi.advanceTimersByTime(2_000);
    expect(sockets).toHaveLength(3);
    sockets[2]!.emitClose(1006, 'drop-3');
    expect(client.getStatus()).toBe('disconnected');

    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(3);

    client.manualReconnect();
    expect(sockets).toHaveLength(4);
    sockets[3]!.emitOpen();
    sockets[3]!.emitMessage(makeFakeStateEnvelope(5));
    expect(client.getStatus()).toBe('connected');

    client.dispose();
  });
});
