import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PROBE_PING_REQUEST,
  PROBE_PING_RESPONSE,
  type ProbeApiPayload,
  type ProbeLocationHint,
  type ProbeServerMessage,
} from '../../worker/probeConfig';
import { getTheme, subscribeTheme, toggleTheme } from '../styles/theme';
import type { ThemeMode } from '../styles/tokens';
import styles from './ProbePage.module.css';

interface ProbePageProps {
  readonly onExit: () => void;
}

interface HttpProbeEntry {
  readonly hint: ProbeLocationHint;
  readonly firstRttMs: number;
  readonly secondRttMs: number;
  readonly firstPayload: ProbeApiPayload;
  readonly secondPayload: ProbeApiPayload;
}

interface RttSummary {
  readonly sent: number;
  readonly received: number;
  readonly minMs: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly maxMs: number;
}

interface WsBurstResult {
  readonly hint: ProbeLocationHint;
  readonly edgeColo: string | null;
  readonly handshakeMs: number;
  readonly pingStats: RttSummary;
  readonly echoStats: RttSummary;
  readonly attachmentAllOk: boolean;
  readonly datasetColdInitMs: number;
  readonly datasetSampleEvalMs: number;
  readonly activePoolSize: number;
  readonly dataAsOf: string;
}

interface KeepaliveState {
  readonly running: boolean;
  readonly status: 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'completed';
  readonly hint: ProbeLocationHint;
  readonly elapsedSec: number;
  readonly pingsSent: number;
  readonly pongsReceived: number;
  readonly pingTimeouts: number;
  readonly disconnects: number;
  readonly reconnects: number;
  readonly lastCloseCode: number | null;
  readonly lastPingMs: number | null;
  readonly lastResumeReconnectMs: number | null;
}

const KEEPALIVE_DURATION_SEC = 300;
const KEEPALIVE_PING_INTERVAL_MS = 22_000;
const KEEPALIVE_PONG_TIMEOUT_MS = 8_000;
const BURST_PING_COUNT = 10;
const BURST_ECHO_COUNT = 5;

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function summarizeRtt(samples: readonly number[], sent: number): RttSummary {
  if (samples.length === 0) {
    return { sent, received: 0, minMs: 0, medianMs: 0, p95Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1
      ? (sorted[mid] ?? 0)
      : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
  const p95Index = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return {
    sent,
    received: samples.length,
    minMs: round1(sorted[0] ?? 0),
    medianMs: round1(median),
    p95Ms: round1(sorted[p95Index] ?? 0),
    maxMs: round1(sorted[sorted.length - 1] ?? 0),
  };
}

function buildProbeWsUrl(hint: ProbeLocationHint): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/probe?hint=${hint}`;
}

function formatRttSummary(summary: RttSummary): string {
  if (summary.received === 0) {
    return `0/${summary.sent} 失败`;
  }
  return `${summary.received}/${summary.sent} | 中位 ${summary.medianMs}ms | P95 ${summary.p95Ms}ms | 范围 ${summary.minMs}–${summary.maxMs}ms`;
}

function createInitialKeepalive(hint: ProbeLocationHint): KeepaliveState {
  return {
    running: false,
    status: 'idle',
    hint,
    elapsedSec: 0,
    pingsSent: 0,
    pongsReceived: 0,
    pingTimeouts: 0,
    disconnects: 0,
    reconnects: 0,
    lastCloseCode: null,
    lastPingMs: null,
    lastResumeReconnectMs: null,
  };
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to textarea selection below.
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export default function ProbePage({ onExit }: ProbePageProps) {
  const [theme, setTheme] = useState<ThemeMode>(() => getTheme());
  const [selectedHint, setSelectedHint] = useState<ProbeLocationHint>('default');
  const [httpRunning, setHttpRunning] = useState(false);
  const [httpError, setHttpError] = useState<string | null>(null);
  const [httpResults, setHttpResults] = useState<readonly HttpProbeEntry[]>([]);

  const [burstRunning, setBurstRunning] = useState(false);
  const [burstError, setBurstError] = useState<string | null>(null);
  const [burstResult, setBurstResult] = useState<WsBurstResult | null>(null);

  const [keepalive, setKeepalive] = useState<KeepaliveState>(() =>
    createInitialKeepalive('default'),
  );
  const [logs, setLogs] = useState<readonly string[]>([]);
  const [copyStatus, setCopyStatus] = useState<string | null>(null);

  const keepaliveWsRef = useRef<WebSocket | null>(null);
  const keepaliveActiveRef = useRef(false);
  const keepaliveHintRef = useRef<ProbeLocationHint>('default');
  const keepaliveStartMsRef = useRef(0);
  const pingIntervalRef = useRef<number | null>(null);
  const tickIntervalRef = useRef<number | null>(null);
  const pongTimeoutRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingPingSentAtRef = useRef<number | null>(null);
  const resumeStartedAtRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const hasConnectedOnceRef = useRef(false);

  const appendLog = useCallback((line: string) => {
    const stamp = new Date().toTimeString().slice(0, 8);
    setLogs((prev) => [`[${stamp}] ${line}`, ...prev].slice(0, 80));
  }, []);

  useEffect(() => subscribeTheme(setTheme), []);

  const clearKeepaliveTimers = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (tickIntervalRef.current !== null) {
      window.clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }
    if (pongTimeoutRef.current !== null) {
      window.clearTimeout(pongTimeoutRef.current);
      pongTimeoutRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    pendingPingSentAtRef.current = null;
  }, []);

  const stopKeepalive = useCallback(
    (completed: boolean) => {
      keepaliveActiveRef.current = false;
      clearKeepaliveTimers();
      const ws = keepaliveWsRef.current;
      keepaliveWsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        try {
          ws.close(1000, completed ? 'probe-complete' : 'probe-stop');
        } catch {
          // Ignore close errors during teardown.
        }
      }
      setKeepalive((prev) => ({
        ...prev,
        running: false,
        status: completed ? 'completed' : 'idle',
      }));
      appendLog(completed ? '5 分钟保活测试完成' : '已手动停止保活测试');
    },
    [appendLog, clearKeepaliveTimers],
  );

  useEffect(() => {
    return () => {
      keepaliveActiveRef.current = false;
      clearKeepaliveTimers();
      keepaliveWsRef.current?.close(1000, 'unmount');
      keepaliveWsRef.current = null;
    };
  }, [clearKeepaliveTimers]);

  const sendKeepalivePing = useCallback(() => {
    const ws = keepaliveWsRef.current;
    if (!keepaliveActiveRef.current || !ws || ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (pendingPingSentAtRef.current !== null) {
      return;
    }
    pendingPingSentAtRef.current = performance.now();
    setKeepalive((prev) => ({ ...prev, pingsSent: prev.pingsSent + 1 }));
    ws.send(PROBE_PING_REQUEST);
    pongTimeoutRef.current = window.setTimeout(() => {
      pendingPingSentAtRef.current = null;
      setKeepalive((prev) => ({ ...prev, pingTimeouts: prev.pingTimeouts + 1 }));
      appendLog('心跳 pong 超时（8s），主动断开重连');
      try {
        ws.close(4000, 'ping-timeout');
      } catch {
        // Ignore close errors.
      }
    }, KEEPALIVE_PONG_TIMEOUT_MS);
  }, [appendLog]);

  const openKeepaliveSocket = useCallback(
    (hint: ProbeLocationHint) => {
      if (!keepaliveActiveRef.current) {
        return;
      }
      const ws = new WebSocket(buildProbeWsUrl(hint));
      keepaliveWsRef.current = ws;
      setKeepalive((prev) => ({
        ...prev,
        status: hasConnectedOnceRef.current ? 'reconnecting' : 'connecting',
      }));

      ws.addEventListener('open', () => {
        if (!keepaliveActiveRef.current || keepaliveWsRef.current !== ws) {
          ws.close(1000, 'stale');
          return;
        }
        const wasReconnect = hasConnectedOnceRef.current;
        hasConnectedOnceRef.current = true;
        reconnectAttemptsRef.current = 0;

        let resumeMs: number | null = null;
        if (resumeStartedAtRef.current !== null) {
          resumeMs = round1(performance.now() - resumeStartedAtRef.current);
          resumeStartedAtRef.current = null;
          appendLog(`切回前台恢复连接，耗时 ${resumeMs}ms`);
        } else {
          appendLog(wasReconnect ? 'WSS 保活重连成功' : `WSS 保活建连成功 (${hint})`);
        }

        setKeepalive((prev) => ({
          ...prev,
          status: 'connected',
          reconnects: wasReconnect ? prev.reconnects + 1 : prev.reconnects,
          lastResumeReconnectMs: resumeMs ?? prev.lastResumeReconnectMs,
        }));
        sendKeepalivePing();
      });

      ws.addEventListener('message', (event) => {
        if (!keepaliveActiveRef.current || keepaliveWsRef.current !== ws) {
          return;
        }
        if (event.data === PROBE_PING_RESPONSE && pendingPingSentAtRef.current !== null) {
          const rtt = round1(performance.now() - pendingPingSentAtRef.current);
          pendingPingSentAtRef.current = null;
          if (pongTimeoutRef.current !== null) {
            window.clearTimeout(pongTimeoutRef.current);
            pongTimeoutRef.current = null;
          }
          setKeepalive((prev) => ({
            ...prev,
            pongsReceived: prev.pongsReceived + 1,
            lastPingMs: rtt,
          }));
        }
      });

      ws.addEventListener('close', (event) => {
        if (keepaliveWsRef.current === ws) {
          keepaliveWsRef.current = null;
        }
        if (pongTimeoutRef.current !== null) {
          window.clearTimeout(pongTimeoutRef.current);
          pongTimeoutRef.current = null;
        }
        pendingPingSentAtRef.current = null;
        if (!keepaliveActiveRef.current) {
          return;
        }
        setKeepalive((prev) => ({
          ...prev,
          status: 'reconnecting',
          disconnects: prev.disconnects + 1,
          lastCloseCode: event.code,
        }));
        const attempt = reconnectAttemptsRef.current;
        reconnectAttemptsRef.current += 1;
        const baseDelay = Math.min(15_000, 1000 * 2 ** Math.min(attempt, 4));
        const jitter = Math.floor(Math.random() * 400);
        const delayMs = baseDelay + jitter;
        appendLog(`保活连接关闭 (code=${event.code})，${delayMs}ms 后重连`);
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = null;
          openKeepaliveSocket(keepaliveHintRef.current);
        }, delayMs);
      });
    },
    [appendLog, sendKeepalivePing],
  );

  useEffect(() => {
    const onVisibilityChange = () => {
      if (!keepaliveActiveRef.current || document.visibilityState !== 'visible') {
        return;
      }
      const ws = keepaliveWsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        resumeStartedAtRef.current = performance.now();
        appendLog('检测到切回前台且连接已断开，立即触发重连');
        if (reconnectTimerRef.current !== null) {
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = null;
        }
        openKeepaliveSocket(keepaliveHintRef.current);
        return;
      }
      appendLog('检测到切回前台，发送即时心跳校验连接存活');
      sendKeepalivePing();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [appendLog, openKeepaliveSocket, sendKeepalivePing]);

  const startKeepalive = useCallback(() => {
    clearKeepaliveTimers();
    keepaliveWsRef.current?.close(1000, 'restart');
    keepaliveWsRef.current = null;

    keepaliveActiveRef.current = true;
    keepaliveHintRef.current = selectedHint;
    keepaliveStartMsRef.current = Date.now();
    hasConnectedOnceRef.current = false;
    reconnectAttemptsRef.current = 0;
    resumeStartedAtRef.current = null;

    setKeepalive({
      ...createInitialKeepalive(selectedHint),
      running: true,
      status: 'connecting',
    });
    appendLog(`启动 5 分钟保活测试 (${selectedHint})，每 22s 发送 ping`);

    openKeepaliveSocket(selectedHint);

    pingIntervalRef.current = window.setInterval(() => {
      sendKeepalivePing();
    }, KEEPALIVE_PING_INTERVAL_MS);

    tickIntervalRef.current = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - keepaliveStartMsRef.current) / 1000);
      if (elapsed >= KEEPALIVE_DURATION_SEC) {
        setKeepalive((prev) => ({ ...prev, elapsedSec: KEEPALIVE_DURATION_SEC }));
        stopKeepalive(true);
        return;
      }
      setKeepalive((prev) => ({ ...prev, elapsedSec: elapsed }));
    }, 1000);
  }, [appendLog, clearKeepaliveTimers, openKeepaliveSocket, selectedHint, sendKeepalivePing, stopKeepalive]);

  const runHttpComparison = useCallback(async () => {
    setHttpRunning(true);
    setHttpError(null);
    const nextResults: HttpProbeEntry[] = [];
    try {
      for (const hint of ['default', 'apac'] as const) {
        const t1 = performance.now();
        const res1 = await fetch(`/api/probe?hint=${hint}`, { cache: 'no-store' });
        if (!res1.ok) {
          throw new Error(`/api/probe?hint=${hint} 返回 HTTP ${res1.status}`);
        }
        const firstPayload = (await res1.json()) as ProbeApiPayload;
        const firstRttMs = round1(performance.now() - t1);

        const t2 = performance.now();
        const res2 = await fetch(`/api/probe?hint=${hint}`, { cache: 'no-store' });
        if (!res2.ok) {
          throw new Error(`/api/probe?hint=${hint} 复测返回 HTTP ${res2.status}`);
        }
        const secondPayload = (await res2.json()) as ProbeApiPayload;
        const secondRttMs = round1(performance.now() - t2);

        nextResults.push({
          hint,
          firstRttMs,
          secondRttMs,
          firstPayload,
          secondPayload,
        });
        appendLog(
          `HTTP ${hint}: colo=${firstPayload.edgeColo ?? 'local'}, 首/复 ${firstRttMs}/${secondRttMs}ms, 名录冷启=${firstPayload.dataset.coldInitMs}ms, 池=${firstPayload.dataset.activePoolSize}`,
        );
      }
      setHttpResults(nextResults);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      setHttpError(msg);
      appendLog(`HTTP 探测失败: ${msg}`);
    } finally {
      setHttpRunning(false);
    }
  }, [appendLog]);

  const runWsBurst = useCallback(async () => {
    setBurstRunning(true);
    setBurstError(null);
    const hint = selectedHint;
    appendLog(`开始 WSS 突发探测 (${hint})...`);

    try {
      const result = await new Promise<WsBurstResult>((resolve, reject) => {
        const ws = new WebSocket(buildProbeWsUrl(hint));
        const startedAt = performance.now();
        let handshakeMs = 0;
        let edgeColo: string | null = null;
        let datasetColdInitMs = 0;
        let datasetSampleEvalMs = 0;
        let activePoolSize = 0;
        let dataAsOf = '';

        const pingSamples: number[] = [];
        const echoSamples: number[] = [];
        let attachmentAllOk = true;
        let step: 'opening' | 'ping' | 'echo' | 'done' = 'opening';
        let pingSentCount = 0;
        let echoSentCount = 0;
        let currentSentAt = 0;

        const guardTimer = window.setTimeout(() => {
          ws.close(4000, 'burst-timeout');
          reject(new Error('WSS 探测超时（25 秒）'));
        }, 25_000);

        const cleanup = () => {
          window.clearTimeout(guardTimer);
        };

        const sendNextPing = () => {
          if (pingSentCount >= BURST_PING_COUNT) {
            step = 'echo';
            sendNextEcho();
            return;
          }
          pingSentCount += 1;
          currentSentAt = performance.now();
          ws.send(PROBE_PING_REQUEST);
        };

        const sendNextEcho = () => {
          if (echoSentCount >= BURST_ECHO_COUNT) {
            step = 'done';
            cleanup();
            ws.close(1000, 'burst-done');
            resolve({
              hint,
              edgeColo,
              handshakeMs,
              pingStats: summarizeRtt(pingSamples, BURST_PING_COUNT),
              echoStats: summarizeRtt(echoSamples, BURST_ECHO_COUNT),
              attachmentAllOk,
              datasetColdInitMs,
              datasetSampleEvalMs,
              activePoolSize,
              dataAsOf,
            });
            return;
          }
          const seq = echoSentCount;
          echoSentCount += 1;
          currentSentAt = performance.now();
          ws.send(JSON.stringify({ type: 'echo', seq, sentAt: Date.now() }));
        };

        ws.addEventListener('open', () => {
          handshakeMs = round1(performance.now() - startedAt);
          step = 'ping';
          sendNextPing();
        });

        ws.addEventListener('message', (event) => {
          if (typeof event.data !== 'string') {
            return;
          }
          if (event.data === PROBE_PING_RESPONSE && step === 'ping') {
            pingSamples.push(round1(performance.now() - currentSentAt));
            sendNextPing();
            return;
          }
          let parsed: ProbeServerMessage;
          try {
            parsed = JSON.parse(event.data) as ProbeServerMessage;
          } catch {
            return;
          }
          if (parsed.type === 'welcome') {
            edgeColo = parsed.edgeColo;
            datasetColdInitMs = parsed.dataset.coldInitMs;
            datasetSampleEvalMs = parsed.dataset.sampleEvalMs;
            activePoolSize = parsed.dataset.activePoolSize;
            dataAsOf = parsed.dataset.dataAsOf;
          } else if (parsed.type === 'echo_ack' && step === 'echo') {
            echoSamples.push(round1(performance.now() - currentSentAt));
            if (!parsed.attachmentOk) {
              attachmentAllOk = false;
            }
            sendNextEcho();
          }
        });

        ws.addEventListener('error', () => {
          if (step !== 'done') {
            cleanup();
            reject(new Error('WSS 连接错误（请检查网络或 Origin 白名单）'));
          }
        });

        ws.addEventListener('close', (event) => {
          if (step !== 'done') {
            cleanup();
            reject(new Error(`WSS 意外关闭 (code=${event.code})`));
          }
        });
      });

      setBurstResult(result);
      appendLog(
        `WSS ${result.hint}: 握手 ${result.handshakeMs}ms, ping 中位 ${result.pingStats.medianMs}ms, echo 中位 ${result.echoStats.medianMs}ms, attachment=${result.attachmentAllOk ? 'OK' : 'FAIL'}`,
      );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      setBurstError(msg);
      appendLog(`WSS 探测失败: ${msg}`);
    } finally {
      setBurstRunning(false);
    }
  }, [appendLog, selectedHint]);

  const handleCopyReport = useCallback(async () => {
    const lines: string[] = [
      `VP 联机网络基线探测报告`,
      `时间: ${new Date().toISOString()}`,
      `站点: ${window.location.origin} | 视口: ${window.innerWidth}x${window.innerHeight}`,
      `UA: ${navigator.userAgent}`,
      '',
      '--- 1. HTTP + DO 名录冷启对比 ---',
    ];
    if (httpResults.length === 0) {
      lines.push('尚未执行');
    } else {
      for (const item of httpResults) {
        lines.push(
          `[${item.hint}] colo=${item.firstPayload.edgeColo ?? 'local'} country=${item.firstPayload.edgeCountry ?? '-'} | 首/复 RTT=${item.firstRttMs}/${item.secondRttMs}ms | coldInit=${item.firstPayload.dataset.coldInitMs}ms eval=${item.firstPayload.dataset.sampleEvalMs}ms warm=${String(item.firstPayload.dataset.isolateWarm)}->${String(item.secondPayload.dataset.isolateWarm)} | pool=${item.firstPayload.dataset.activePoolSize} (${item.firstPayload.dataset.dataAsOf})`,
        );
      }
    }

    lines.push('', '--- 2. WSS 突发探测 ---');
    if (!burstResult) {
      lines.push('尚未执行');
    } else {
      lines.push(
        `[${burstResult.hint}] colo=${burstResult.edgeColo ?? 'local'} | 握手=${burstResult.handshakeMs}ms | attachment=${burstResult.attachmentAllOk ? 'OK' : 'FAIL'}`,
        `autoResponse ping: ${formatRttSummary(burstResult.pingStats)}`,
        `DO wake echo: ${formatRttSummary(burstResult.echoStats)}`,
      );
    }

    lines.push('', '--- 3. 5 分钟保活与切后台 ---');
    lines.push(
      `[${keepalive.hint}] 状态=${keepalive.status} | 已运行=${keepalive.elapsedSec}s/${KEEPALIVE_DURATION_SEC}s | pong=${keepalive.pongsReceived}/${keepalive.pingsSent} (超时=${keepalive.pingTimeouts}) | 断连=${keepalive.disconnects} 重连=${keepalive.reconnects} lastClose=${keepalive.lastCloseCode ?? '-'} | 切后台恢复=${keepalive.lastResumeReconnectMs !== null ? `${keepalive.lastResumeReconnectMs}ms` : '-'}`,
    );

    const ok = await copyTextWithFallback(lines.join('\n'));
    setCopyStatus(ok ? '已复制纯文本报告' : '复制失败，请手动选中日志');
    window.setTimeout(() => setCopyStatus(null), 3000);
  }, [burstResult, httpResults, keepalive]);

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <button type="button" className={styles.button} onClick={onExit}>
              返回主页
            </button>
            <h1 className={styles.title}>联机基线探测</h1>
          </div>
          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.button}
              onClick={() => toggleTheme()}
            >
              {theme === 'day' ? '切夜间' : '切日间'}
            </button>
            <button type="button" className={styles.button} onClick={() => void handleCopyReport()}>
              复制报告
            </button>
          </div>
        </header>

        {copyStatus && <p className={styles.copyNotice}>{copyStatus}</p>}

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>1. HTTP + DO 名录冷启对比（default vs apac）</h2>
            <button
              type="button"
              className={`${styles.button} ${styles.buttonPrimary}`}
              disabled={httpRunning}
              onClick={() => void runHttpComparison()}
            >
              {httpRunning ? '探测中...' : '运行对比'}
            </button>
          </div>
          <p className={styles.muted}>
            验证 Workers 路由、边缘机房（colo）、默认放置与 apac 延迟差异，以及 DO 加载 460 KB 名录耗时（全程只读，不写 SQLite）。
          </p>
          {httpError && <span className={`${styles.badge} ${styles.badgeError}`}>{httpError}</span>}
          {httpResults.length > 0 && (
            <div className={styles.metricsGrid}>
              {httpResults.map((item) => (
                <div key={item.hint} className={styles.metric}>
                  <span className={styles.metricLabel}>
                    {item.hint}（{item.firstPayload.edgeColo ?? 'local'}）
                  </span>
                  <span className={styles.metricValue}>
                    首 {item.firstRttMs}ms / 复 {item.secondRttMs}ms
                  </span>
                  <span className={styles.metricLabel}>
                    冷启 {item.firstPayload.dataset.coldInitMs}ms · 判定 {item.firstPayload.dataset.sampleEvalMs}ms · 池 {item.firstPayload.dataset.activePoolSize}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>2. WSS 握手、免唤醒 Ping 与 DO 唤醒 Echo</h2>
            <div className={styles.controls}>
              <div className={styles.hintToggle} role="group" aria-label="选择放置提示">
                {(['default', 'apac'] as const).map((hint) => (
                  <button
                    key={hint}
                    type="button"
                    className={
                      selectedHint === hint
                        ? `${styles.hintOption} ${styles.hintOptionActive}`
                        : styles.hintOption
                    }
                    disabled={burstRunning || keepalive.running}
                    onClick={() => setSelectedHint(hint)}
                  >
                    {hint}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`${styles.button} ${styles.buttonPrimary}`}
                disabled={burstRunning}
                onClick={() => void runWsBurst()}
              >
                {burstRunning ? '测速中...' : '开始 WSS 测速'}
              </button>
            </div>
          </div>
          <p className={styles.muted}>
            发送 {BURST_PING_COUNT} 次边缘自动回复 ping（不唤醒 DO）+ {BURST_ECHO_COUNT} 次唤醒 DO 的 echo 并核验 WebSocket Attachment。
          </p>
          {burstError && <span className={`${styles.badge} ${styles.badgeError}`}>{burstError}</span>}
          {burstResult && (
            <div className={styles.metricsGrid}>
              <div className={styles.metric}>
                <span className={styles.metricLabel}>握手耗时（{burstResult.edgeColo ?? 'local'}）</span>
                <span className={styles.metricValue}>{burstResult.handshakeMs} ms</span>
              </div>
              <div className={styles.metric}>
                <span className={styles.metricLabel}>免唤醒 ping RTT</span>
                <span className={styles.metricValue}>{formatRttSummary(burstResult.pingStats)}</span>
              </div>
              <div className={styles.metric}>
                <span className={styles.metricLabel}>DO 唤醒 echo RTT</span>
                <span className={styles.metricValue}>{formatRttSummary(burstResult.echoStats)}</span>
              </div>
              <div className={styles.metric}>
                <span className={styles.metricLabel}>Attachment / 名录</span>
                <span className={styles.metricValue}>
                  {burstResult.attachmentAllOk ? 'OK' : 'FAIL'} · {burstResult.activePoolSize} 人 ({burstResult.dataAsOf})
                </span>
              </div>
            </div>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>3. 5 分钟保活与手机切后台重连测试</h2>
            <div className={styles.controls}>
              <span
                className={
                  keepalive.status === 'connected' || keepalive.status === 'completed'
                    ? `${styles.badge} ${styles.badgeOk}`
                    : keepalive.status === 'reconnecting' || keepalive.status === 'connecting'
                      ? `${styles.badge} ${styles.badgeWarn}`
                      : styles.badge
                }
              >
                {keepalive.status}
              </span>
              {keepalive.running ? (
                <button
                  type="button"
                  className={`${styles.button} ${styles.buttonDanger}`}
                  onClick={() => stopKeepalive(false)}
                >
                  停止保活
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.button} ${styles.buttonActive}`}
                  onClick={startKeepalive}
                >
                  启动 5 分钟保活（{selectedHint}）
                </button>
              )}
            </div>
          </div>
          <p className={styles.muted}>
            每 22 秒发一次 ping。可在运行期间锁屏或切去微信 30 秒再切回，观察是否自动重连及恢复耗时。
          </p>
          <div className={styles.metricsGrid}>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>已运行</span>
              <span className={styles.metricValue}>
                {keepalive.elapsedSec}s / {KEEPALIVE_DURATION_SEC}s
              </span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>心跳成功 / 发送</span>
              <span className={styles.metricValue}>
                {keepalive.pongsReceived} / {keepalive.pingsSent}（超时 {keepalive.pingTimeouts}）
              </span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>断连 / 重连</span>
              <span className={styles.metricValue}>
                {keepalive.disconnects} / {keepalive.reconnects}（code {keepalive.lastCloseCode ?? '-'}）
              </span>
            </div>
            <div className={styles.metric}>
              <span className={styles.metricLabel}>最近 Ping / 切回恢复</span>
              <span className={styles.metricValue}>
                {keepalive.lastPingMs !== null ? `${keepalive.lastPingMs}ms` : '-'} /{' '}
                {keepalive.lastResumeReconnectMs !== null
                  ? `${keepalive.lastResumeReconnectMs}ms`
                  : '-'}
              </span>
            </div>
          </div>
        </section>

        <section className={styles.card}>
          <h2 className={styles.cardTitle}>事件日志</h2>
          <pre className={styles.logBox}>
            {logs.length > 0 ? logs.join('\n') : '等待操作...'}
          </pre>
        </section>
      </div>
    </div>
  );
}
