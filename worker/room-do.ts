import { DurableObject } from 'cloudflare:workers';
import { getServerCsGuessProbeSummary } from './csGuessServerData';
import {
  MAX_PROBE_MESSAGE_BYTES,
  MAX_PROBE_SOCKETS_PER_ROOM,
  PROBE_PING_REQUEST,
  PROBE_PING_RESPONSE,
  parseProbeClientMessage,
  parseProbeHint,
  type ProbeApiPayload,
  type ProbeLocationHint,
  type ProbeServerMessage,
} from './probeConfig';

interface ProbeSocketAttachment {
  readonly kind: 'probe';
  readonly hint: ProbeLocationHint;
  readonly connectedAt: number;
  readonly edgeColo: string | null;
}

function sendJson(ws: WebSocket, message: ProbeServerMessage): void {
  ws.send(JSON.stringify(message));
}

function isValidAttachment(raw: unknown): raw is ProbeSocketAttachment {
  if (typeof raw !== 'object' || raw === null) {
    return false;
  }
  const obj = raw as Record<string, unknown>;
  return (
    obj.kind === 'probe' &&
    (obj.hint === 'default' || obj.hint === 'apac') &&
    typeof obj.connectedAt === 'number'
  );
}

/**
 * Shared room Durable Object. During the pre-implementation network probe,
 * it handles read-only `/internal/probe-*` routes without writing SQLite storage.
 */
export class GameRoom extends DurableObject<Env> {
  private instanceWarm = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(PROBE_PING_REQUEST, PROBE_PING_RESPONSE),
    );
  }

  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const hint = parseProbeHint(url.searchParams.get('hint'));
    const edgeColo = request.headers.get('X-VP-Edge-Colo');
    const edgeCountry = request.headers.get('X-VP-Edge-Country');
    const roomName = request.headers.get('X-VP-Room-Name') ?? 'probe-default';

    if (url.pathname === '/internal/probe-info') {
      const dataset = getServerCsGuessProbeSummary();
      this.instanceWarm = true;
      const payload: ProbeApiPayload = {
        ok: true,
        hint,
        roomName,
        edgeColo,
        edgeCountry,
        serverNow: Date.now(),
        activeSockets: this.ctx.getWebSockets().length,
        dataset,
      };
      return Response.json(payload, {
        headers: {
          'Cache-Control': 'no-store',
        },
      });
    }

    if (url.pathname === '/internal/probe-ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return new Response('Expected Upgrade: websocket', { status: 426 });
      }
      if (this.ctx.getWebSockets().length >= MAX_PROBE_SOCKETS_PER_ROOM) {
        return new Response('Probe capacity reached', { status: 503 });
      }

      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server, ['probe']);

      const attachment: ProbeSocketAttachment = {
        kind: 'probe',
        hint,
        connectedAt: Date.now(),
        edgeColo,
      };
      server.serializeAttachment(attachment);

      const dataset = getServerCsGuessProbeSummary();
      this.instanceWarm = true;
      sendJson(server, {
        type: 'welcome',
        hint,
        edgeColo,
        serverNow: Date.now(),
        activeSockets: this.ctx.getWebSockets().length,
        dataset,
      });

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('Not Found', { status: 404 });
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') {
      sendJson(ws, { type: 'error', code: 'binary-not-supported' });
      return;
    }
    if (message.length > MAX_PROBE_MESSAGE_BYTES) {
      sendJson(ws, { type: 'error', code: 'message-too-large' });
      return;
    }
    if (message === PROBE_PING_REQUEST) {
      ws.send(PROBE_PING_RESPONSE);
      return;
    }

    const parsed = parseProbeClientMessage(message);
    if (!parsed) {
      sendJson(ws, { type: 'error', code: 'invalid-message' });
      return;
    }

    if (parsed.type === 'bench') {
      const dataset = getServerCsGuessProbeSummary();
      this.instanceWarm = true;
      sendJson(ws, {
        type: 'bench_ack',
        serverNow: Date.now(),
        dataset,
      });
      return;
    }

    const wasWarm = this.instanceWarm;
    getServerCsGuessProbeSummary();
    this.instanceWarm = true;
    const attachmentOk = isValidAttachment(ws.deserializeAttachment());
    sendJson(ws, {
      type: 'echo_ack',
      seq: parsed.seq,
      sentAt: parsed.sentAt,
      serverNow: Date.now(),
      isolateWarm: wasWarm,
      attachmentOk,
      activeSockets: this.ctx.getWebSockets().length,
    });
  }

  override async webSocketClose(
    ws: WebSocket,
    code: number,
    reason: string,
    _wasClean: boolean,
  ): Promise<void> {
    try {
      ws.close(code, reason);
    } catch {
      // Ignore already-closed socket errors during edge teardown.
    }
  }

  override async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    try {
      ws.close(1011, 'socket-error');
    } catch {
      // Ignore already-closed socket errors.
    }
  }
}
