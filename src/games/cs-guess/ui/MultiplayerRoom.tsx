import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  NICKNAME_MAX_LENGTH,
  WS_CLOSE_CODE,
  sanitizeNickname,
  type PublicMember,
  type RoomViewSnapshot,
} from '../../../multiplayer';
import {
  RoomClient,
  clearRoomSession,
  describeCloseCode,
  fetchRoomSummaryApi,
  joinRoomApi,
  readRoomSession,
  readSavedNickname,
  saveNickname,
  saveRoomSession,
  type RoomClientCloseInfo,
  type RoomConnectionStatus,
} from '../../../multiplayer/client';
import { getTheme, subscribeTheme, toggleTheme } from '../../../styles/theme';
import type { ThemeMode } from '../../../styles/tokens';
import { CS_GUESS_DATASET, getDefaultCsGuessData } from '../data';
import { REGION_LABELS, type CellStatus, type GuessRow, type RoundOutcome } from '../engine';
import {
  type CsGuessCellCompact,
  type CsGuessMpSettings,
  type CsGuessMpViewerState,
  type CsGuessPlayerProgressView,
  type CsGuessPlayerRoundStatus,
  type CsGuessRoundDurationSec,
  type CsGuessRoundsTotal,
} from '../multiplayer';
import baseStyles from './CsGuessGame.module.css';
import { GuessTable } from './GuessTable';
import { IconBack, IconClose, IconCopy, IconMoon, IconSun } from './Icons';
import styles from './MultiplayerRoom.module.css';
import { SearchBar } from './SearchBar';
import { useVisualViewport } from './useVisualViewport';

interface MultiplayerRoomProps {
  readonly roomCode: string;
  readonly onExitHome: () => void;
  readonly onLeaveToSolo: () => void;
}

const DURATION_OPTIONS: readonly CsGuessRoundDurationSec[] = [90, 120];
const ROUNDS_OPTIONS: readonly CsGuessRoundsTotal[] = [3, 5, 7];

function formatCountdown(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatElapsedSec(ms: number | null): string {
  if (ms === null) return '-';
  return `${(ms / 1000).toFixed(1)}s`;
}

function pipClass(status: CellStatus, large: boolean): string {
  const base = large ? `${styles.miniPip} ${styles.miniPipLarge}` : styles.miniPip;
  if (status === 'exact') return `${base} ${styles.miniPipExact}`;
  if (status === 'close') return `${base} ${styles.miniPipClose}`;
  return `${base} ${styles.miniPipMiss}`;
}

function compactGridStatuses(grid: CsGuessCellCompact): readonly CellStatus[] {
  return [
    grid.nickname,
    grid.team,
    grid.country,
    grid.age,
    grid.role,
    grid.majorChampionships,
    grid.majorAppearances,
    grid.status,
  ];
}

function PlayerBadge({
  badgeIndex,
  small = false,
}: {
  readonly badgeIndex: number | null;
  readonly small?: boolean;
}) {
  if (badgeIndex === null) {
    return (
      <span
        className={`${styles.playerBadge} ${small ? styles.playerBadgeSmall : ''}`}
        aria-label="观战席"
      >
        观
      </span>
    );
  }
  const toneIndex = ((badgeIndex - 1) % 4) + 1;
  const toneClass =
    toneIndex === 1
      ? styles.badgeTone1
      : toneIndex === 2
        ? styles.badgeTone2
        : toneIndex === 3
          ? styles.badgeTone3
          : styles.badgeTone4;
  const shapeClass = badgeIndex > 4 ? styles.badgeSquare : '';
  return (
    <span
      className={`${styles.playerBadge} ${small ? styles.playerBadgeSmall : ''} ${toneClass} ${shapeClass}`}
      aria-label={`参赛席 ${badgeIndex} 号`}
    >
      {badgeIndex}
    </span>
  );
}

function roundStatusLabel(status: CsGuessPlayerRoundStatus): string {
  switch (status) {
    case 'won':
      return '已猜中';
    case 'forfeited':
      return '已放弃';
    case 'exhausted':
      return '8次用尽';
    case 'left':
      return '已离开';
    default:
      return '作答中';
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function mapMyStatusToOutcome(status: CsGuessPlayerRoundStatus | null): RoundOutcome {
  if (status === 'won') return 'won';
  if (status === 'forfeited') return 'revealed';
  if (status === 'exhausted' || status === 'left') return 'lost';
  return 'playing';
}

export function MultiplayerRoom({
  roomCode,
  onExitHome,
  onLeaveToSolo,
}: MultiplayerRoomProps) {
  const preparedData = useMemo(() => getDefaultCsGuessData(), []);
  const { activePool, labels } = preparedData;
  const { viewportHeight, keyboardOffset } = useVisualViewport();

  const [theme, setThemeState] = useState<ThemeMode>(() => getTheme());
  useEffect(() => subscribeTheme(setThemeState), []);

  const [session, setSession] = useState(() => readRoomSession(roomCode));
  const [joinNickname, setJoinNickname] = useState<string>(() => readSavedNickname() ?? '');
  const [joinSummary, setJoinSummary] = useState<{
    readonly phase: string;
    readonly playerCount: number;
    readonly maxPlayers: number;
  } | null>(null);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  const [connStatus, setConnStatus] = useState<RoomConnectionStatus>('idle');
  const [closeInfo, setCloseInfo] = useState<RoomClientCloseInfo | null>(null);
  const [snapshot, setSnapshot] = useState<RoomViewSnapshot<
    CsGuessMpViewerState,
    CsGuessMpSettings
  > | null>(null);
  const [bannerText, setBannerText] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [showRaceDrawer, setShowRaceDrawer] = useState(false);
  const [expandedReviewIds, setExpandedReviewIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [editingNickname, setEditingNickname] = useState<string>(() => readSavedNickname() ?? '');
  const [lastRowCount, setLastRowCount] = useState(0);
  const [lastSubmittedIndex, setLastSubmittedIndex] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  const clientRef = useRef<RoomClient<CsGuessMpViewerState, CsGuessMpSettings> | null>(null);
  const clockOffsetRef = useRef(0);
  const bannerTimerRef = useRef<number | null>(null);

  const showTransientBanner = useCallback((message: string) => {
    setBannerText(message);
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    bannerTimerRef.current = window.setTimeout(() => {
      setBannerText(null);
      bannerTimerRef.current = null;
    }, 4000);
  }, []);

  useEffect(() => {
    return () => {
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
    };
  }, []);

  // Refresh session state whenever roomCode changes.
  useEffect(() => {
    setSession(readRoomSession(roomCode));
    setSnapshot(null);
    setCloseInfo(null);
    setJoinError(null);
  }, [roomCode]);

  // If this device has no seatToken for this room yet, fetch room summary for the join card.
  useEffect(() => {
    if (session) return;
    let cancelled = false;
    void fetchRoomSummaryApi(roomCode).then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setJoinSummary({
          phase: res.data.phase,
          playerCount: res.data.playerCount,
          maxPlayers: res.data.maxPlayers,
        });
      } else {
        setJoinError(res.message);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomCode, session]);

  // Manage live RoomClient lifecycle once seatToken is held.
  useEffect(() => {
    if (!session) return;
    const client = new RoomClient<CsGuessMpViewerState, CsGuessMpSettings>({
      roomCode,
      seatToken: session.seatToken,
      dataAsOf: CS_GUESS_DATASET.meta.dataAsOf,
      onStatus: (nextStatus, info) => {
        setConnStatus(nextStatus);
        if (info) {
          setCloseInfo(info);
          if (info.code === WS_CLOSE_CODE.AUTH_FAILED) {
            clearRoomSession(roomCode);
            setSession(null);
            setSnapshot(null);
            setJoinError('座位凭证已过期，请重新加入房间。');
          }
        } else if (nextStatus === 'connected') {
          setCloseInfo(null);
        }
      },
      onSnapshot: (nextSnap) => {
        clockOffsetRef.current = nextSnap.serverNow - Date.now();
        setSnapshot(nextSnap);
        setPendingActionId(null);
        setActionError(null);
        const me = nextSnap.members.find((m) => m.playerId === nextSnap.selfId);
        if (me) {
          setEditingNickname((prev) => (prev.length === 0 ? me.nickname : prev));
        }
      },
      onNotice: (notice) => {
        showTransientBanner(notice.message);
      },
      onError: (error) => {
        setPendingActionId(null);
        setActionError(error.message);
        showTransientBanner(error.message);
      },
    });
    clientRef.current = client;
    client.connect();

    return () => {
      client.dispose();
      if (clientRef.current === client) {
        clientRef.current = null;
      }
    };
  }, [roomCode, session, showTransientBanner]);

  // Track fresh submitted row animation index in playing phase.
  const myRowsCount = snapshot?.game.currentRound?.myRows.length ?? 0;
  useEffect(() => {
    if (myRowsCount > lastRowCount) {
      setLastSubmittedIndex(myRowsCount - 1);
    } else if (myRowsCount === 0) {
      setLastSubmittedIndex(null);
    }
    setLastRowCount(myRowsCount);
  }, [myRowsCount, lastRowCount]);

  // Sync smooth quiet countdown using server clock offset.
  useEffect(() => {
    const deadline = snapshot?.phase === 'playing' ? snapshot.roundDeadlineAt : null;
    if (deadline === null || deadline === undefined) {
      setRemainingSec(null);
      return;
    }
    const update = () => {
      const serverEst = Date.now() + clockOffsetRef.current;
      setRemainingSec(Math.max(0, Math.ceil((deadline - serverEst) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [snapshot?.phase, snapshot?.roundDeadlineAt]);

  useEffect(() => {
    if (!showRaceDrawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRaceDrawer(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showRaceDrawer]);

  const handleJoinRoom = async () => {
    if (joinBusy) return;
    setJoinBusy(true);
    setJoinError(null);
    const cleaned = sanitizeNickname(joinNickname);
    if (cleaned) {
      saveNickname(cleaned);
    }
    try {
      const res = await joinRoomApi(roomCode, { nickname: cleaned ?? undefined });
      if (!res.ok) {
        setJoinError(res.message);
        return;
      }
      const nextSession = {
        playerId: res.data.playerId,
        seatToken: res.data.seatToken,
        savedAt: Date.now(),
      };
      saveRoomSession(roomCode, nextSession);
      setSession(nextSession);
    } catch {
      setJoinError('网络连接失败，请稍后重试。');
    } finally {
      setJoinBusy(false);
    }
  };

  const handleCopyInvite = async (kind: 'link' | 'code') => {
    const text = kind === 'link' ? `${window.location.origin}/room/${roomCode}` : roomCode;
    const ok = await copyText(text);
    setCopyFeedback(ok ? (kind === 'link' ? '已复制邀请链接' : '已复制房间码') : '复制失败');
    window.setTimeout(() => setCopyFeedback(null), 2400);
  };

  const handleLeave = (target: 'solo' | 'home') => {
    clientRef.current?.leaveRoom();
    clearRoomSession(roomCode);
    if (target === 'home') {
      onExitHome();
    } else {
      onLeaveToSolo();
    }
  };

  const handleSaveNickname = () => {
    const cleaned = sanitizeNickname(editingNickname);
    if (!cleaned) {
      showTransientBanner('昵称需为 1–12 个有效字符');
      return;
    }
    saveNickname(cleaned);
    clientRef.current?.sendNickname(cleaned);
    showTransientBanner('已更新昵称');
  };

  const membersById = useMemo(() => {
    const map = new Map<string, PublicMember>();
    for (const m of snapshot?.members ?? []) {
      map.set(m.playerId, m);
    }
    return map;
  }, [snapshot?.members]);

  const playersList = useMemo(
    () => (snapshot?.members ?? []).filter((m) => m.role === 'player'),
    [snapshot?.members],
  );
  const spectatorsList = useMemo(
    () => (snapshot?.members ?? []).filter((m) => m.role === 'spectator'),
    [snapshot?.members],
  );
  const onlinePlayerCount = useMemo(
    () => playersList.filter((m) => m.connected).length,
    [playersList],
  );

  const isHost = snapshot !== null && snapshot.selfId !== null && snapshot.selfId === snapshot.hostId;
  const selfMember = snapshot?.selfId ? membersById.get(snapshot.selfId) ?? null : null;
  const currentRound = snapshot?.game.currentRound ?? null;
  const guessedIds = useMemo(
    () => new Set(currentRound?.myGuessIds ?? []),
    [currentRound?.myGuessIds],
  );

  const handleSubmitGuess = useCallback((playerId: string) => {
    if (pendingActionId !== null) return;
    const actId = clientRef.current?.sendAction({ kind: 'guess', playerId }) ?? null;
    if (actId) {
      setPendingActionId(actId);
      setActionError(null);
    }
  }, [pendingActionId]);

  const handleForfeit = useCallback(() => {
    if (pendingActionId !== null) return;
    const actId = clientRef.current?.sendAction({ kind: 'forfeit' }) ?? null;
    if (actId) {
      setPendingActionId(actId);
      setActionError(null);
    }
  }, [pendingActionId]);

  const dockStyle = keyboardOffset > 0 ? { paddingBottom: `${keyboardOffset + 12}px` } : undefined;

  const toggleExpandReview = (playerId: string) => {
    setExpandedReviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  const renderMemberProgressCard = (
    prog: CsGuessPlayerProgressView,
    revealedRows: readonly GuessRow[] | null,
  ) => {
    const member = membersById.get(prog.playerId);
    const displayName = member?.nickname ?? '已离房成员';
    const isExpanded = expandedReviewIds.has(prog.playerId);
    const hasRevealed = revealedRows !== null && revealedRows.length > 0;

    return (
      <div key={prog.playerId} className={styles.reviewCard}>
        <div className={styles.reviewHead}>
          <div className={styles.memberIdentity}>
            <PlayerBadge badgeIndex={member?.badgeIndex ?? null} />
            <span className={styles.memberName}>{displayName}</span>
            {prog.playerId === snapshot?.selfId && <span className={styles.tag}>我</span>}
          </div>
          <div className={styles.tagRow}>
            <span className={styles.panelMeta}>
              {prog.guessCount}/{currentRound?.maxGuesses ?? 8} · {roundStatusLabel(prog.status)}
              {prog.status === 'won' && prog.elapsedMs !== null
                ? ` (${formatElapsedSec(prog.elapsedMs)})`
                : ''}
            </span>
            {hasRevealed && (
              <button
                type="button"
                className={styles.bannerActionButton}
                onClick={() => toggleExpandReview(prog.playerId)}
              >
                {isExpanded ? '收起' : '明细'}
              </button>
            )}
          </div>
        </div>

        {prog.grids.length > 0 ? (
          <div className={styles.reviewMatrix} aria-label={`${displayName} 的猜测色块轨迹`}>
            {prog.grids.map((grid, idx) => (
              <div key={idx} className={styles.miniRow}>
                {compactGridStatuses(grid).map((st, cIdx) => (
                  <span key={cIdx} className={pipClass(st, true)} />
                ))}
              </div>
            ))}
          </div>
        ) : (
          <p className={styles.helperNote}>尚未提交猜测</p>
        )}

        {hasRevealed && isExpanded && (
          <div className={styles.revealedGuessList}>
            {revealedRows.map((row, idx) => (
              <div key={row.playerId} className={styles.revealedGuessRow}>
                <span className={styles.revealedGuessName}>
                  {idx + 1}. {row.nickname.value}
                </span>
                <span className={styles.panelMeta}>
                  {row.team.shortValue} · {row.country.shortValue} · {row.age.value}岁
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={baseStyles.backdrop}>
      <div className={baseStyles.notebook}>
        <header className={styles.roomHeader}>
          <div className={styles.roomHeaderLeft}>
            <button
              type="button"
              className={baseStyles.backButton}
              onClick={() => handleLeave('solo')}
              aria-label="退出联机房间"
            >
              <IconBack className={baseStyles.backIcon} />
              <span className={baseStyles.backLabel}>退房</span>
            </button>
            <button
              type="button"
              className={baseStyles.iconButton}
              onClick={() => toggleTheme()}
              aria-label={theme === 'night' ? '切换日间模式' : '切换夜间模式'}
            >
              {theme === 'night' ? <IconSun /> : <IconMoon />}
            </button>
          </div>

          <button
            type="button"
            className={styles.roomCodeButton}
            onClick={() => void handleCopyInvite('link')}
            title="点击复制邀请链接"
            aria-label={`房间码 ${roomCode}，点击复制邀请链接`}
          >
            <span>{roomCode}</span>
            <IconCopy />
          </button>

          <div className={styles.roomHeaderRight}>
            {snapshot?.phase === 'playing' && remainingSec !== null ? (
              <span
                className={`${styles.timerPill} ${remainingSec <= 15 ? styles.timerPillUrgent : ''}`}
                role="timer"
                aria-label={`剩余 ${remainingSec} 秒`}
              >
                {formatCountdown(remainingSec)}
              </span>
            ) : snapshot ? (
              <span className={styles.roundTag}>
                {snapshot.game.roundNumber > 0
                  ? `第 ${snapshot.game.roundNumber}/${snapshot.game.roundsTotal} 局`
                  : `${playersList.length}/${snapshot.maxPlayers} 人`}
              </span>
            ) : (
              <span className={styles.roundTag}>联机</span>
            )}
          </div>
        </header>

        {copyFeedback && (
          <div className={styles.statusBanner} role="status" aria-live="polite">
            <span>{copyFeedback}</span>
          </div>
        )}

        {bannerText && !copyFeedback && (
          <div className={styles.statusBanner} role="status" aria-live="polite">
            <span>{bannerText}</span>
          </div>
        )}

        {session && (connStatus === 'reconnecting' || connStatus === 'disconnected') && (
          <div className={`${styles.statusBanner} ${styles.statusBannerWarn}`} role="status">
            <span>
              {connStatus === 'reconnecting'
                ? '连接中断，正在自动重连...'
                : '连接已断开，可手动重连恢复座位'}
            </span>
            {connStatus === 'disconnected' && (
              <button
                type="button"
                className={styles.bannerActionButton}
                onClick={() => clientRef.current?.manualReconnect()}
              >
                重连
              </button>
            )}
          </div>
        )}

        {session && connStatus === 'closed' && closeInfo && !closeInfo.retryable && (
          <div className={styles.scrollBody}>
            <div className={styles.panel}>
              <h2 className={styles.panelTitle}>连接已结束</h2>
              <p className={styles.helperNote}>{describeCloseCode(closeInfo.code)}</p>
              <div className={styles.buttonRow}>
                {closeInfo.code === WS_CLOSE_CODE.VERSION_MISMATCH ? (
                  <button
                    type="button"
                    className={styles.primaryAction}
                    onClick={() => window.location.reload()}
                  >
                    刷新页面
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primaryAction}
                    onClick={() => handleLeave('solo')}
                  >
                    回到单人模式
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={() => handleLeave('home')}
                >
                  返回主页
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Direct /room/<code> join card when no seatToken is stored on this device */}
        {!session && (
          <div className={styles.scrollBody}>
            <div className={styles.panel}>
              <div className={styles.panelHeader}>
                <h2 className={styles.panelTitle}>加入联机房间</h2>
                <span className={styles.panelMeta}>
                  {joinSummary
                    ? `${joinSummary.playerCount}/${joinSummary.maxPlayers} 人 · ${
                        joinSummary.phase === 'playing' ? '对局进行中' : '等待中'
                      }`
                    : '读取中...'}
                </span>
              </div>
              <div className={styles.inviteCodeDisplay}>{roomCode}</div>
              <label className={styles.fieldGroup}>
                <span className={styles.fieldLabel}>昵称（可选，留空自动分配）</span>
                <input
                  type="text"
                  className={styles.textInput}
                  maxLength={NICKNAME_MAX_LENGTH}
                  value={joinNickname}
                  onChange={(e) => setJoinNickname(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleJoinRoom();
                    }
                  }}
                  placeholder="输入你的昵称"
                />
              </label>
              {joinSummary?.phase === 'playing' && (
                <p className={styles.helperNote}>
                  本局正在进行中，加入后先观战实时进度，本局结束即可一键上桌。
                </p>
              )}
              {joinError && (
                <p className={styles.inlineError} role="alert">
                  {joinError}
                </p>
              )}
              <div className={styles.buttonRow}>
                <button
                  type="button"
                  className={styles.primaryAction}
                  disabled={joinBusy}
                  onClick={() => void handleJoinRoom()}
                >
                  {joinBusy
                    ? '正在加入...'
                    : joinSummary?.phase === 'playing'
                      ? '进入观战席'
                      : '加入房间'}
                </button>
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={onLeaveToSolo}
                >
                  单人游玩
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Connecting placeholder before first state snapshot arrives */}
        {session && !snapshot && connStatus !== 'closed' && (
          <div className={styles.scrollBody}>
            <div className={styles.panel}>
              <h2 className={styles.panelTitle}>正在同步房间状态...</h2>
              <p className={styles.helperNote}>房间码 {roomCode}</p>
            </div>
          </div>
        )}

        {/* LOBBY VIEW */}
        {snapshot && snapshot.phase === 'lobby' && (
          <>
            <div className={styles.scrollBody}>
              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2 className={styles.panelTitle}>邀请好友同题竞速</h2>
                  <span className={styles.panelMeta}>2–{snapshot.maxPlayers} 人</span>
                </div>
                <div className={styles.inviteCodeDisplay}>{snapshot.roomCode}</div>
                <div className={styles.buttonRow}>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => void handleCopyInvite('link')}
                  >
                    复制邀请链接
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => void handleCopyInvite('code')}
                  >
                    复制房间码
                  </button>
                </div>
              </section>

              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2 className={styles.panelTitle}>房间规则</h2>
                  <span className={styles.panelMeta}>{isHost ? '房主可调' : '由房主设定'}</span>
                </div>
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>小局时长</span>
                  <div className={styles.optionPills}>
                    {DURATION_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={!isHost}
                        className={`${styles.pillButton} ${
                          snapshot.settings.roundDurationSec === sec ? styles.pillButtonActive : ''
                        }`}
                        onClick={() =>
                          clientRef.current?.sendUpdateSettings({
                            ...snapshot.settings,
                            roundDurationSec: sec,
                          })
                        }
                      >
                        {sec} 秒
                      </button>
                    ))}
                  </div>
                </div>
                <div className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>每轮局数（提前锁冠即结束）</span>
                  <div className={styles.optionPills}>
                    {ROUNDS_OPTIONS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        disabled={!isHost}
                        className={`${styles.pillButton} ${
                          snapshot.settings.roundsTotal === count ? styles.pillButtonActive : ''
                        }`}
                        onClick={() =>
                          clientRef.current?.sendUpdateSettings({
                            ...snapshot.settings,
                            roundsTotal: count,
                          })
                        }
                      >
                        {count} 局
                      </button>
                    ))}
                  </div>
                </div>
              </section>

              <section className={styles.panel}>
                <h2 className={styles.panelTitle}>我的昵称</h2>
                <div className={styles.nicknameEditRow}>
                  <input
                    type="text"
                    className={styles.textInput}
                    maxLength={NICKNAME_MAX_LENGTH}
                    value={editingNickname}
                    onChange={(e) => setEditingNickname(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveNickname();
                      }
                    }}
                    placeholder={selfMember?.nickname ?? '输入昵称'}
                  />
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={handleSaveNickname}
                  >
                    保存
                  </button>
                </div>
              </section>

              <section className={styles.panel}>
                <div className={styles.panelHeader}>
                  <h2 className={styles.panelTitle}>参赛席</h2>
                  <span className={styles.panelMeta}>
                    {playersList.length} / {snapshot.maxPlayers}
                  </span>
                </div>
                <div className={styles.memberList}>
                  {playersList.map((member) => (
                    <div
                      key={member.playerId}
                      className={`${styles.memberRow} ${member.connected ? '' : styles.memberRowOffline}`}
                    >
                      <div className={styles.memberIdentity}>
                        <PlayerBadge badgeIndex={member.badgeIndex} />
                        <span className={styles.memberName}>{member.nickname}</span>
                      </div>
                      <div className={styles.tagRow}>
                        {member.playerId === snapshot.selfId && <span className={styles.tag}>我</span>}
                        {member.isHost && (
                          <span className={`${styles.tag} ${styles.tagHost}`}>房主</span>
                        )}
                        {!member.connected && (
                          <span className={`${styles.tag} ${styles.tagOffline}`}>离线</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {spectatorsList.length > 0 && (
                  <>
                    <div className={styles.panelHeader}>
                      <h3 className={styles.panelTitle}>候补观战</h3>
                      <span className={styles.panelMeta}>{spectatorsList.length} 人</span>
                    </div>
                    <div className={styles.memberList}>
                      {spectatorsList.map((member) => (
                        <div
                          key={member.playerId}
                          className={`${styles.memberRow} ${member.connected ? '' : styles.memberRowOffline}`}
                        >
                          <div className={styles.memberIdentity}>
                            <PlayerBadge badgeIndex={null} />
                            <span className={styles.memberName}>{member.nickname}</span>
                          </div>
                          <div className={styles.tagRow}>
                            {member.playerId === snapshot.selfId && (
                              <span className={styles.tag}>我</span>
                            )}
                            {member.isHost && (
                              <span className={`${styles.tag} ${styles.tagHost}`}>房主</span>
                            )}
                            {!member.connected && (
                              <span className={`${styles.tag} ${styles.tagOffline}`}>离线</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className={styles.buttonRow}>
                  {snapshot.selfRole === 'spectator' ? (
                    <button
                      type="button"
                      className={styles.secondaryAction}
                      disabled={playersList.length >= snapshot.maxPlayers}
                      onClick={() => clientRef.current?.sendSwitchRole('player')}
                    >
                      {playersList.length >= snapshot.maxPlayers ? '参赛席已满' : '加入参赛席'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.secondaryAction}
                      onClick={() => clientRef.current?.sendSwitchRole('spectator')}
                    >
                      暂离观战
                    </button>
                  )}
                </div>
              </section>
            </div>

            <footer className={styles.footerDock}>
              {isHost ? (
                <>
                  <button
                    type="button"
                    className={styles.primaryAction}
                    disabled={onlinePlayerCount < 2 || connStatus !== 'connected'}
                    onClick={() => clientRef.current?.sendStartGame()}
                  >
                    {onlinePlayerCount < 2
                      ? `等待好友加入（当前 ${onlinePlayerCount}/2 在线）`
                      : `开始竞速（${snapshot.settings.roundsTotal} 局 · ${snapshot.settings.roundDurationSec}s）`}
                  </button>
                </>
              ) : (
                <p className={styles.helperNote}>等待房主开始对局...</p>
              )}
            </footer>
          </>
        )}

        {/* PLAYING VIEW */}
        {snapshot && snapshot.phase === 'playing' && currentRound && (
          <>
            <div className={styles.raceStrip} aria-label="全场实时进度">
              <div className={styles.raceStripScroll}>
                {currentRound.players.map((prog) => {
                  const member = membersById.get(prog.playerId);
                  const latestGrid = prog.grids[prog.grids.length - 1];
                  const isOut = prog.status !== 'playing';
                  return (
                    <button
                      key={prog.playerId}
                      type="button"
                      className={`${styles.raceChip} ${
                        prog.playerId === snapshot.selfId ? styles.raceChipSelf : ''
                      } ${isOut ? styles.raceChipOut : ''}`}
                      onClick={() => setShowRaceDrawer(true)}
                    >
                      <PlayerBadge badgeIndex={member?.badgeIndex ?? null} small />
                      <span className={styles.raceChipName}>
                        {member?.nickname ?? '玩家'}
                      </span>
                      <span className={styles.raceChipSteps}>
                        {prog.status === 'forfeited'
                          ? '弃'
                          : prog.status === 'exhausted'
                            ? '满'
                            : `${prog.guessCount}/${currentRound.maxGuesses}`}
                      </span>
                      {latestGrid && (
                        <span className={styles.miniRow} aria-hidden="true">
                          {compactGridStatuses(latestGrid).map((st, idx) => (
                            <span key={idx} className={pipClass(st, false)} />
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                className={styles.raceExpandBtn}
                onClick={() => setShowRaceDrawer(true)}
              >
                战况
              </button>
            </div>

            {currentRound.myStatus !== null ? (
              <>
                <GuessTable
                  rows={currentRound.myRows}
                  outcome={mapMyStatusToOutcome(currentRound.myStatus)}
                  targetSummary={null}
                  maxGuesses={currentRound.maxGuesses}
                  lastSubmittedIndex={lastSubmittedIndex}
                />

                <div className={baseStyles.bottomDock} style={dockStyle}>
                  {currentRound.myStatus === 'playing' ? (
                    <SearchBar
                      key={`${snapshot.game.matchNumber}-${currentRound.roundNumber}`}
                      pool={activePool.players}
                      guessedIds={guessedIds}
                      labels={labels}
                      outcome="playing"
                      guessCount={currentRound.myGuessIds.length}
                      maxGuesses={currentRound.maxGuesses}
                      viewportHeight={viewportHeight}
                      cancelRevealSignal={0}
                      onRevealConfirmChange={() => {}}
                      onSubmitGuess={handleSubmitGuess}
                      onRevealAnswer={handleForfeit}
                      onRestart={() => {}}
                      onOpenSettlement={() => {}}
                      revealButtonLabel="放弃本轮"
                      revealConfirmHint="再点一次放弃本轮（本局结束后统一揭晓答案）"
                      disabled={connStatus !== 'connected' || pendingActionId !== null}
                      externalNotice={actionError}
                      hideFinishedBar
                    />
                  ) : (
                    <div className={styles.waitFootBar} role="status">
                      <span>
                        {currentRound.myStatus === 'forfeited'
                          ? '已放弃本轮，等待本局结束统一揭晓答案'
                          : '8 次机会已用完，等待本局结束统一揭晓答案'}
                      </span>
                      <button
                        type="button"
                        className={styles.bannerActionButton}
                        onClick={() => setShowRaceDrawer(true)}
                      >
                        看战况
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              /* Spectator / latecomer live de-identified matrix view */
              <div className={styles.scrollBody}>
                <div className={styles.panel}>
                  <div className={styles.panelHeader}>
                    <h2 className={styles.panelTitle}>
                      观战中 · 第 {currentRound.roundNumber}/{snapshot.game.roundsTotal} 局
                    </h2>
                    <span className={styles.panelMeta}>本局结束可上桌</span>
                  </div>
                  <p className={styles.helperNote}>
                    仅显示各参赛者的猜测次数与色块轮廓，答案与具体人名将在本局结算时统一公开。
                  </p>
                  {currentRound.players.map((prog) => renderMemberProgressCard(prog, null))}
                </div>
              </div>
            )}
          </>
        )}

        {/* ROUND END VIEW */}
        {snapshot && snapshot.phase === 'round_end' && currentRound && (
          <>
            <div className={styles.scrollBody}>
              <section
                className={`${styles.winnerBanner} ${
                  currentRound.winnerId ? '' : styles.winnerBannerNeutral
                }`}
              >
                <span className={styles.winnerKicker}>
                  第 {currentRound.roundNumber} / {snapshot.game.roundsTotal} 局结算
                </span>
                <h2 className={styles.winnerHeadline}>
                  {currentRound.winnerId ? (
                    <>
                      <PlayerBadge
                        badgeIndex={membersById.get(currentRound.winnerId)?.badgeIndex ?? null}
                      />
                      <span>
                        {membersById.get(currentRound.winnerId)?.nickname ?? '获胜者'} 抢先猜中
                      </span>
                    </>
                  ) : currentRound.endReason === 'timeout' ? (
                    '时间到，无人猜中'
                  ) : (
                    '全员出局，无人猜中'
                  )}
                </h2>
                {currentRound.winnerId && (
                  <p className={styles.winnerSub}>
                    {(() => {
                      const wp = currentRound.players.find(
                        (p) => p.playerId === currentRound.winnerId,
                      );
                      return wp
                        ? `用时 ${formatElapsedSec(wp.elapsedMs)} · 第 ${wp.guessCount} 次命中`
                        : '';
                    })()}
                  </p>
                )}
              </section>

              {currentRound.targetSummary && (
                <section className={styles.targetCard} aria-label="本局正确答案">
                  <div className={styles.targetHead}>
                    <h3 className={styles.targetName}>{currentRound.targetSummary.nickname}</h3>
                    <span className={styles.targetSub}>
                      {currentRound.targetSummary.teamName} · {currentRound.targetSummary.role} ·{' '}
                      {currentRound.targetSummary.statusLabel}
                    </span>
                  </div>
                  <dl className={styles.targetGrid}>
                    <div className={styles.targetFact}>
                      <dt>国家/地区</dt>
                      <dd>
                        {currentRound.targetSummary.countryShortName}（
                        {REGION_LABELS[currentRound.targetSummary.region]}）
                      </dd>
                    </div>
                    <div className={styles.targetFact}>
                      <dt>年龄</dt>
                      <dd>{currentRound.targetSummary.age} 岁</dd>
                    </div>
                    <div className={styles.targetFact}>
                      <dt>Major 夺冠</dt>
                      <dd>{currentRound.targetSummary.majorChampionships} 冠</dd>
                    </div>
                    <div className={styles.targetFact}>
                      <dt>Major 参赛</dt>
                      <dd>{currentRound.targetSummary.majorAppearances} 届</dd>
                    </div>
                  </dl>
                </section>
              )}

              <section className={styles.panel}>
                <h3 className={styles.panelTitle}>全场复盘（点明细看所猜选手）</h3>
                {currentRound.players.map((prog) =>
                  renderMemberProgressCard(
                    prog,
                    currentRound.revealedRowsByPlayer?.[prog.playerId] ?? null,
                  ),
                )}
              </section>

              <section className={styles.panel}>
                <h3 className={styles.panelTitle}>本轮积分榜</h3>
                <div className={styles.memberList}>
                  {snapshot.game.standings.map((entry, idx) => {
                    const member = membersById.get(entry.playerId);
                    return (
                      <div key={entry.playerId} className={styles.standingRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.standingRank}>#{idx + 1}</span>
                          <PlayerBadge badgeIndex={member?.badgeIndex ?? null} small />
                          <span className={styles.memberName}>
                            {member?.nickname ?? '已离房成员'}
                          </span>
                        </div>
                        <div className={styles.standingMetrics}>
                          <span className={styles.standingWins}>{entry.wins} 胜</span>
                          {entry.avgWinGuesses !== null && (
                            <>
                              {' · '}均 {entry.avgWinGuesses} 步 /{' '}
                              {formatElapsedSec(entry.avgWinElapsedMs)}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            <footer className={styles.footerDock}>
              {snapshot.selfRole === 'spectator' && (
                <button
                  type="button"
                  className={styles.primaryAction}
                  disabled={playersList.length >= snapshot.maxPlayers}
                  onClick={() => clientRef.current?.sendSwitchRole('player')}
                >
                  {playersList.length >= snapshot.maxPlayers
                    ? `参赛席已满 (${playersList.length}/${snapshot.maxPlayers})`
                    : '加入下一局'}
                </button>
              )}

              {isHost ? (
                <div className={styles.buttonRow}>
                  <button
                    type="button"
                    className={styles.primaryAction}
                    disabled={onlinePlayerCount < 2 || connStatus !== 'connected'}
                    onClick={() => {
                      setExpandedReviewIds(new Set());
                      clientRef.current?.sendStartGame();
                    }}
                  >
                    {onlinePlayerCount < 2
                      ? `不足 2 人在线 (${onlinePlayerCount}/2)`
                      : `下一局（第 ${currentRound.roundNumber + 1}/${snapshot.game.roundsTotal} 局）`}
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => clientRef.current?.sendEndMatch()}
                  >
                    结束本轮
                  </button>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => clientRef.current?.sendReturnLobby()}
                  >
                    回大厅
                  </button>
                </div>
              ) : (
                <p className={styles.helperNote}>等待房主开启下一局...</p>
              )}
            </footer>
          </>
        )}

        {/* MATCH END VIEW */}
        {snapshot && snapshot.phase === 'match_end' && snapshot.game.matchSummary && (
          <>
            <div className={styles.scrollBody}>
              <section
                className={`${styles.winnerBanner} ${
                  snapshot.game.matchSummary.championId ? '' : styles.winnerBannerNeutral
                }`}
              >
                <span className={styles.winnerKicker}>
                  第 {snapshot.game.matchNumber} 轮大局结算 · 共{' '}
                  {snapshot.game.matchSummary.roundsPlayed}/{snapshot.game.matchSummary.roundsTotal}{' '}
                  局{snapshot.game.matchSummary.earlyClinch ? '（提前锁冠）' : ''}
                </span>
                <h2 className={styles.winnerHeadline}>
                  {snapshot.game.matchSummary.championId ? (
                    <>
                      <PlayerBadge
                        badgeIndex={
                          membersById.get(snapshot.game.matchSummary.championId)?.badgeIndex ?? null
                        }
                      />
                      <span>
                        {snapshot.game.matchSummary.tiedChampionIds.length > 1
                          ? `并列冠军：${snapshot.game.matchSummary.tiedChampionIds
                              .map((id) => membersById.get(id)?.nickname ?? '玩家')
                              .join(' / ')}`
                          : `本轮冠军：${
                              membersById.get(snapshot.game.matchSummary.championId)?.nickname ??
                              '玩家'
                            }`}
                      </span>
                    </>
                  ) : (
                    '本轮无人登顶'
                  )}
                </h2>
              </section>

              <section className={styles.panel}>
                <h3 className={styles.panelTitle}>最终积分榜</h3>
                <div className={styles.memberList}>
                  {snapshot.game.matchSummary.standings.map((entry, idx) => {
                    const member = membersById.get(entry.playerId);
                    return (
                      <div key={entry.playerId} className={styles.standingRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.standingRank}>#{idx + 1}</span>
                          <PlayerBadge badgeIndex={member?.badgeIndex ?? null} small />
                          <span className={styles.memberName}>
                            {member?.nickname ?? '已离房成员'}
                          </span>
                        </div>
                        <div className={styles.standingMetrics}>
                          <span className={styles.standingWins}>{entry.wins} 胜</span>
                          {entry.avgWinGuesses !== null && (
                            <>
                              {' · '}均 {entry.avgWinGuesses} 步 /{' '}
                              {formatElapsedSec(entry.avgWinElapsedMs)}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {snapshot.game.roundHistory.length > 0 && (
                <section className={styles.panel}>
                  <h3 className={styles.panelTitle}>本轮历局回顾</h3>
                  <div className={styles.memberList}>
                    {snapshot.game.roundHistory.map((item) => (
                      <div key={item.roundNumber} className={styles.standingRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.standingRank}>R{item.roundNumber}</span>
                          <span className={styles.memberName}>{item.targetSummary.nickname}</span>
                        </div>
                        <div className={styles.standingMetrics}>
                          {item.winnerId
                            ? `${membersById.get(item.winnerId)?.nickname ?? '玩家'} · ${
                                item.winnerGuessCount ?? '-'
                              } 步 / ${formatElapsedSec(item.winnerElapsedMs)}`
                            : item.endReason === 'timeout'
                              ? '超时无人中'
                              : '全员出局'}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {isHost && (
                <section className={styles.panel}>
                  <h3 className={styles.panelTitle}>下一轮规则（同房间码，保留防重题）</h3>
                  <div className={styles.optionPills}>
                    {DURATION_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        className={`${styles.pillButton} ${
                          snapshot.settings.roundDurationSec === sec ? styles.pillButtonActive : ''
                        }`}
                        onClick={() =>
                          clientRef.current?.sendUpdateSettings({
                            ...snapshot.settings,
                            roundDurationSec: sec,
                          })
                        }
                      >
                        {sec} 秒
                      </button>
                    ))}
                    {ROUNDS_OPTIONS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        className={`${styles.pillButton} ${
                          snapshot.settings.roundsTotal === count ? styles.pillButtonActive : ''
                        }`}
                        onClick={() =>
                          clientRef.current?.sendUpdateSettings({
                            ...snapshot.settings,
                            roundsTotal: count,
                          })
                        }
                      >
                        {count} 局
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>

            <footer className={styles.footerDock}>
              {snapshot.selfRole === 'spectator' && (
                <button
                  type="button"
                  className={styles.primaryAction}
                  disabled={playersList.length >= snapshot.maxPlayers}
                  onClick={() => clientRef.current?.sendSwitchRole('player')}
                >
                  {playersList.length >= snapshot.maxPlayers ? '参赛席已满' : '加入新一轮'}
                </button>
              )}

              <div className={styles.buttonRow}>
                {isHost && (
                  <button
                    type="button"
                    className={styles.primaryAction}
                    disabled={onlinePlayerCount < 2 || connStatus !== 'connected'}
                    onClick={() => {
                      setExpandedReviewIds(new Set());
                      clientRef.current?.sendStartGame();
                    }}
                  >
                    {onlinePlayerCount < 2
                      ? `等待好友 (${onlinePlayerCount}/2)`
                      : '再来一轮'}
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => clientRef.current?.sendReturnLobby()}
                  >
                    返回大厅
                  </button>
                )}
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={() => handleLeave('solo')}
                >
                  退出房间
                </button>
              </div>
            </footer>
          </>
        )}
      </div>

      {/* Expandable opponent full matrix drawer during playing */}
      {showRaceDrawer && snapshot?.phase === 'playing' && currentRound && (
        <div
          className={styles.drawerScrim}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowRaceDrawer(false);
          }}
        >
          <div
            className={styles.drawerCard}
            role="dialog"
            aria-modal="true"
            aria-label="全场色块战况"
          >
            <div className={styles.drawerHeader}>
              <h2 className={styles.panelTitle}>
                第 {currentRound.roundNumber}/{snapshot.game.roundsTotal} 局实时战况
              </h2>
              <button
                type="button"
                className={baseStyles.iconButton}
                onClick={() => setShowRaceDrawer(false)}
                aria-label="关闭战况"
              >
                <IconClose />
              </button>
            </div>
            <div className={styles.drawerBody}>
              {currentRound.players.map((prog) => renderMemberProgressCard(prog, null))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
