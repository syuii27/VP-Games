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
  type CsGuessStandingEntry,
} from '../multiplayer';
import { DEFAULT_POOL_CONFIG } from '../poolConfig';
import baseStyles from './CsGuessGame.module.css';
import { GuessTable } from './GuessTable';
import {
  IconBack,
  IconCheck,
  IconClose,
  IconCopy,
  IconMoon,
  IconRevealMark,
  IconRules,
  IconSun,
} from './Icons';
import { RulesModal } from './Modals';
import modalStyles from './Modals.module.css';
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

function countExactInGrid(grid: CsGuessCellCompact | undefined): number {
  if (!grid) return 0;
  let exact = 0;
  for (const status of compactGridStatuses(grid)) {
    if (status === 'exact') exact += 1;
  }
  return exact;
}

function formatRaceStepText(prog: CsGuessPlayerProgressView, maxGuesses: number): string {
  if (prog.status === 'forfeited') return '弃';
  if (prog.status === 'exhausted') return '满';
  if (prog.status === 'left') return '离';
  return `${prog.guessCount}/${maxGuesses}`;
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
        <span className={styles.badgeGlyph}>观</span>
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
  const shapeClass = badgeIndex > 4 ? styles.badgeRound : '';
  return (
    <span
      className={`${styles.playerBadge} ${small ? styles.playerBadgeSmall : ''} ${toneClass} ${shapeClass}`}
      aria-label={`参赛席 ${badgeIndex} 号`}
    >
      <span className={styles.badgeGlyph}>{badgeIndex}</span>
    </span>
  );
}

function roundStatusLabel(status: CsGuessPlayerRoundStatus): string {
  switch (status) {
    case 'won':
      return '猜中';
    case 'forfeited':
      return '已放弃';
    case 'exhausted':
      return '已用尽';
    case 'left':
      return '已离开';
    default:
      return '作答中';
  }
}

function hasWinTie(standings: readonly CsGuessStandingEntry[]): boolean {
  const seen = new Set<number>();
  for (const item of standings) {
    if (item.wins <= 0) continue;
    if (seen.has(item.wins)) return true;
    seen.add(item.wins);
  }
  return false;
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
  const { activePool, labels, dataAsOfName } = preparedData;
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
  const [showRulesModal, setShowRulesModal] = useState(false);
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

  useEffect(() => {
    setSession(readRoomSession(roomCode));
    setSnapshot(null);
    setCloseInfo(null);
    setJoinError(null);
  }, [roomCode]);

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
            setJoinError('座位凭证已过期，请重新加入。');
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
        if (notice.code === 'round-ended' || notice.code === 'match-ended') {
          return;
        }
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

  const myRowsCount = snapshot?.game.currentRound?.myRows.length ?? 0;
  useEffect(() => {
    if (myRowsCount > lastRowCount) {
      setLastSubmittedIndex(myRowsCount - 1);
    } else if (myRowsCount === 0) {
      setLastSubmittedIndex(null);
    }
    setLastRowCount(myRowsCount);
  }, [myRowsCount, lastRowCount]);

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
    setCopyFeedback(ok ? (kind === 'link' ? '已复制链接' : '已复制房间码') : '复制失败');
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
      showTransientBanner('昵称需为 1–12 个字符');
      return;
    }
    saveNickname(cleaned);
    clientRef.current?.sendNickname(cleaned);
    showTransientBanner('已保存昵称');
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
  const opponentProgressList = useMemo(() => {
    if (!currentRound || !snapshot) return [];
    const opponents = currentRound.players.filter((p) => p.playerId !== snapshot.selfId);
    if (opponents.length <= 5) return opponents;
    // In 7-8 player rooms, surface active leaders first so narrow mobile slots never hide contenders.
    return [...opponents].sort((a, b) => {
      const aActive = a.status === 'playing' ? 0 : 1;
      const bActive = b.status === 'playing' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const aExact = countExactInGrid(a.grids[a.grids.length - 1]);
      const bExact = countExactInGrid(b.grids[b.grids.length - 1]);
      if (aExact !== bExact) return bExact - aExact;
      if (a.guessCount !== b.guessCount) return b.guessCount - a.guessCount;
      const aBadge = membersById.get(a.playerId)?.badgeIndex ?? 99;
      const bBadge = membersById.get(b.playerId)?.badgeIndex ?? 99;
      return aBadge - bBadge;
    });
  }, [currentRound, membersById, snapshot]);

  const handleSubmitGuess = useCallback(
    (playerId: string) => {
      if (pendingActionId !== null) return;
      const actId = clientRef.current?.sendAction({ kind: 'guess', playerId }) ?? null;
      if (actId) {
        setPendingActionId(actId);
        setActionError(null);
      }
    },
    [pendingActionId],
  );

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

  const renderProgressRow = (
    prog: CsGuessPlayerProgressView,
    revealedRows: readonly GuessRow[] | null,
  ) => {
    const member = membersById.get(prog.playerId);
    const displayName = member?.nickname ?? '已离房';
    const isExpanded = expandedReviewIds.has(prog.playerId);
    const hasRevealed = revealedRows !== null && revealedRows.length > 0;

    return (
      <div key={prog.playerId} className={styles.flatRowBlock}>
        <div className={styles.reviewHead}>
          <div className={styles.memberIdentity}>
            <PlayerBadge badgeIndex={member?.badgeIndex ?? null} />
            <span className={styles.memberName}>{displayName}</span>
            {prog.playerId === snapshot?.selfId && <span className={styles.tag}>我</span>}
          </div>
          <div className={styles.tagRow}>
            <span className={styles.sectionMeta}>
              {prog.guessCount}/{currentRound?.maxGuesses ?? 8} · {roundStatusLabel(prog.status)}
              {prog.status === 'won' && prog.elapsedMs !== null
                ? ` · ${formatElapsedSec(prog.elapsedMs)}`
                : ''}
            </span>
            {hasRevealed && (
              <button
                type="button"
                className={styles.smallActionButton}
                onClick={() => toggleExpandReview(prog.playerId)}
              >
                {isExpanded ? '收起' : '明细'}
              </button>
            )}
          </div>
        </div>

        {prog.grids.length > 0 && (
          <div className={styles.reviewMatrix} aria-label={`${displayName} 的猜测轨迹`}>
            {prog.grids.map((grid, idx) => (
              <div key={idx} className={styles.miniRow}>
                {compactGridStatuses(grid).map((st, cIdx) => (
                  <span key={cIdx} className={pipClass(st, true)} />
                ))}
              </div>
            ))}
          </div>
        )}

        {hasRevealed && isExpanded && (
          <div className={styles.revealedGuessList}>
            {revealedRows.map((row, idx) => (
              <div key={row.playerId} className={styles.revealedGuessRow}>
                <span className={styles.revealedGuessName}>
                  {idx + 1}. {row.nickname.value}
                </span>
                <span className={styles.sectionMeta}>
                  {row.team.shortValue} · {row.country.shortValue} · {row.age.value} 岁
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderStandingRows = (standings: readonly CsGuessStandingEntry[]) => {
    const showTieBreak = hasWinTie(standings);
    return (
      <div className={styles.flatCard}>
        {standings.map((entry, idx) => {
          const member = membersById.get(entry.playerId);
          return (
            <div key={entry.playerId} className={styles.flatRow}>
              <div className={styles.memberIdentity}>
                <span className={styles.standingRank}>#{idx + 1}</span>
                <PlayerBadge badgeIndex={member?.badgeIndex ?? null} small />
                <span className={styles.memberName}>{member?.nickname ?? '已离房'}</span>
              </div>
              <div className={styles.standingMetrics}>
                <span className={styles.standingWins}>{entry.wins} 胜</span>
                {showTieBreak && entry.wins > 0 && entry.avgWinGuesses !== null && (
                  <span>
                    均 {entry.avgWinGuesses} 步 · {formatElapsedSec(entry.avgWinElapsedMs)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const renderSettingsPicker = (editable: boolean) => {
    if (!snapshot) return null;
    return (
      <div className={`${styles.flatCard} ${styles.flatCardPadded}`}>
        <div className={styles.fieldGroup}>
          <span className={styles.fieldLabel}>每局时长</span>
          <div className={styles.optionPills}>
            {DURATION_OPTIONS.map((sec) => (
              <button
                key={sec}
                type="button"
                disabled={!editable}
                aria-pressed={snapshot.settings.roundDurationSec === sec}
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
          <span className={styles.fieldLabel}>每轮局数</span>
          <div className={styles.optionPills}>
            {ROUNDS_OPTIONS.map((count) => (
              <button
                key={count}
                type="button"
                disabled={!editable}
                aria-pressed={snapshot.settings.roundsTotal === count}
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
      </div>
    );
  };

  const showRoomSubBar =
    snapshot !== null && (snapshot.phase === 'round_end' || snapshot.phase === 'match_end');

  return (
    <div className={baseStyles.backdrop}>
      <div className={baseStyles.notebook}>
        {/* Unified header identical to single-player mode: back + theme | centered "弗一把" | timer or rules */}
        <header className={baseStyles.header}>
          <div className={baseStyles.headerLeft}>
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

          <h1 className={baseStyles.title}>弗一把</h1>

          <div className={baseStyles.headerActions}>
            {snapshot?.phase === 'playing' && remainingSec !== null ? (
              <span
                className={`${styles.timerPill} ${remainingSec <= 15 ? styles.timerPillUrgent : ''}`}
                role="timer"
                aria-label={`剩余 ${remainingSec} 秒`}
              >
                {formatCountdown(remainingSec)}
              </span>
            ) : (
              <button
                type="button"
                className={baseStyles.iconButton}
                onClick={() => setShowRulesModal(true)}
                aria-label="玩法说明"
                title="玩法说明"
              >
                <IconRules />
              </button>
            )}
          </div>
        </header>

        {showRoomSubBar && snapshot && (
          <div className={styles.roomSubBar}>
            <button
              type="button"
              className={styles.roomCodeChip}
              onClick={() => void handleCopyInvite('link')}
              aria-label={`房间码 ${roomCode}，点击复制邀请链接`}
            >
              <span>{roomCode}</span>
              <IconCopy />
            </button>
            <span className={styles.roomMetaText}>
              {snapshot.game.roundNumber}/{snapshot.game.roundsTotal} 局
            </span>
          </div>
        )}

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
            <span>{connStatus === 'reconnecting' ? '正在重连...' : '连接已断开'}</span>
            {connStatus === 'disconnected' && (
              <button
                type="button"
                className={styles.smallActionButton}
                onClick={() => clientRef.current?.manualReconnect()}
              >
                重连
              </button>
            )}
          </div>
        )}

        {session && connStatus === 'closed' && closeInfo && !closeInfo.retryable && (
          <div className={styles.scrollBody}>
            <section className={styles.section}>
              <h2 className={styles.sectionTitle}>连接已结束</h2>
              <div className={`${styles.flatCard} ${styles.flatCardPadded}`}>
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
                      回到单人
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
            </section>
          </div>
        )}

        {/* Direct /room/<code> join card */}
        {!session && (
          <div className={styles.scrollBody}>
            <section className={styles.inviteHero}>
              <span className={styles.sectionMeta}>
                {joinSummary
                  ? `房间 · ${joinSummary.playerCount}/${joinSummary.maxPlayers} 人`
                  : '加入房间'}
              </span>
              <div className={styles.inviteCodeDisplay}>{roomCode}</div>
            </section>

            <section className={styles.section}>
              <div className={`${styles.flatCard} ${styles.flatCardPadded}`}>
                <label className={styles.fieldGroup}>
                  <span className={styles.fieldLabel}>昵称</span>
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
                    placeholder="friberg"
                  />
                </label>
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
                        ? '加入观战'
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
            </section>
          </div>
        )}

        {session && !snapshot && connStatus !== 'closed' && (
          <div className={styles.scrollBody}>
            <section className={styles.inviteHero}>
              <span className={styles.sectionMeta}>正在连接</span>
              <div className={styles.inviteCodeDisplay}>{roomCode}</div>
            </section>
          </div>
        )}

        {/* LOBBY VIEW */}
        {snapshot && snapshot.phase === 'lobby' && (
          <>
            <div className={styles.scrollBody}>
              <section className={styles.inviteHero} aria-label="房间码">
                <span className={styles.sectionMeta}>
                  房间码 · {playersList.length}/{snapshot.maxPlayers} 人
                </span>
                <div className={styles.inviteCodeDisplay}>{snapshot.roomCode}</div>
                <div className={styles.inviteActions}>
                  <button
                    type="button"
                    className={styles.secondaryAction}
                    onClick={() => void handleCopyInvite('link')}
                  >
                    复制链接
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

              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>规则设置</h2>
                {renderSettingsPicker(isHost)}
              </section>

              <section className={styles.section}>
                <h2 className={styles.sectionTitle}>昵称</h2>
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
                    placeholder={selfMember?.nickname ?? 'friberg'}
                  />
                  <button
                    type="button"
                    className={`${styles.secondaryAction} ${styles.saveNameBtn}`}
                    onClick={handleSaveNickname}
                  >
                    保存
                  </button>
                </div>
              </section>

              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <h2 className={styles.sectionTitle}>参赛席</h2>
                  <div className={styles.sectionHeaderRight}>
                    <span className={styles.sectionMeta}>
                      {playersList.length}/{snapshot.maxPlayers} 人
                    </span>
                    {snapshot.selfRole === 'spectator' ? (
                      <button
                        type="button"
                        className={styles.smallActionButton}
                        disabled={playersList.length >= snapshot.maxPlayers}
                        onClick={() => clientRef.current?.sendSwitchRole('player')}
                      >
                        {playersList.length >= snapshot.maxPlayers ? '已满' : '加入参赛'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={styles.smallActionButton}
                        onClick={() => clientRef.current?.sendSwitchRole('spectator')}
                      >
                        切至观战
                      </button>
                    )}
                  </div>
                </div>
                <div className={styles.flatCard}>
                  {playersList.map((member) => (
                    <div
                      key={member.playerId}
                      className={`${styles.flatRow} ${member.connected ? '' : styles.flatRowOffline}`}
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
                    <div className={styles.sectionHeader}>
                      <h3 className={styles.sectionTitle}>观战席</h3>
                      <span className={styles.sectionMeta}>{spectatorsList.length} 人</span>
                    </div>
                    <div className={styles.flatCard}>
                      {spectatorsList.map((member) => (
                        <div
                          key={member.playerId}
                          className={`${styles.flatRow} ${member.connected ? '' : styles.flatRowOffline}`}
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
              </section>
            </div>

            <footer className={styles.footerDock}>
              {isHost ? (
                <button
                  type="button"
                  className={styles.primaryAction}
                  disabled={onlinePlayerCount < 2 || connStatus !== 'connected'}
                  onClick={() => clientRef.current?.sendStartGame()}
                >
                  {onlinePlayerCount < 2
                    ? `等待好友加入（${onlinePlayerCount}/2）`
                    : '开始对局'}
                </button>
              ) : (
                <p className={styles.footerHint}>等待房主开始</p>
              )}
            </footer>
          </>
        )}

        {/* PLAYING VIEW */}
        {snapshot && snapshot.phase === 'playing' && currentRound && (
          <>
            {currentRound.myStatus !== null ? (
              <>
                {(() => {
                  const count = opponentProgressList.length;
                  const densityClass =
                    count <= 1
                      ? ''
                      : count === 2
                        ? styles.raceDensityTwo
                        : count === 3
                          ? styles.raceDensityThree
                          : count <= 5
                            ? styles.raceDensityCompact
                            : styles.raceDensityDense;
                  const narrowHiddenCount = count > 5 ? count - 4 : 0;
                  return (
                    <div className={styles.raceStrip} aria-label="对手实时进度">
                      <div className={`${styles.raceStripTrack} ${densityClass}`}>
                        {count === 0 ? (
                          <span className={styles.raceStripEmpty}>暂无其他在场对手</span>
                        ) : (
                          opponentProgressList.map((prog, index) => {
                            const member = membersById.get(prog.playerId);
                            const displayName = member?.nickname ?? '玩家';
                            const latestGrid = prog.grids[prog.grids.length - 1];
                            const isOut = prog.status !== 'playing';
                            const stepText = formatRaceStepText(prog, currentRound.maxGuesses);
                            const hideOnNarrow = narrowHiddenCount > 0 && index >= 4;
                            return (
                              <button
                                key={prog.playerId}
                                type="button"
                                className={`${styles.raceChip} ${
                                  isOut ? styles.raceChipOut : ''
                                } ${hideOnNarrow ? styles.raceChipHideNarrow : ''}`}
                                title={`${displayName} · ${stepText}`}
                                aria-label={`${displayName}，${stepText}`}
                                onClick={() => setShowRaceDrawer(true)}
                              >
                                <PlayerBadge badgeIndex={member?.badgeIndex ?? null} small />
                                <span className={styles.raceChipName}>{displayName}</span>
                                <span className={styles.raceChipSteps}>{stepText}</span>
                                {latestGrid && (
                                  <span
                                    className={`${styles.miniRow} ${styles.raceChipPips}`}
                                    aria-hidden="true"
                                  >
                                    {compactGridStatuses(latestGrid).map((st, idx) => (
                                      <span key={idx} className={pipClass(st, false)} />
                                    ))}
                                  </span>
                                )}
                              </button>
                            );
                          })
                        )}
                        {narrowHiddenCount > 0 && (
                          <button
                            type="button"
                            className={styles.raceMoreChip}
                            aria-label={`还有 ${narrowHiddenCount} 名对手，点击查看全场战况`}
                            onClick={() => setShowRaceDrawer(true)}
                          >
                            +{narrowHiddenCount}
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        className={styles.raceDrawerButton}
                        onClick={() => setShowRaceDrawer(true)}
                      >
                        战况
                      </button>
                    </div>
                  );
                })()}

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
                      revealConfirmHint="再点一次放弃本轮"
                      disabled={connStatus !== 'connected' || pendingActionId !== null}
                      externalNotice={actionError}
                      hideFinishedBar
                    />
                  ) : (
                    <div className={styles.waitFootBar} role="status">
                      <span>本轮已结束，等待本局结算</span>
                      <button
                        type="button"
                        className={styles.smallActionButton}
                        onClick={() => setShowRaceDrawer(true)}
                      >
                        战况
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className={styles.scrollBody}>
                <section className={styles.section}>
                  <div className={styles.sectionHeader}>
                    <h2 className={styles.sectionTitle}>
                      观战中 · 第 {currentRound.roundNumber}/{snapshot.game.roundsTotal} 局
                    </h2>
                    <span className={styles.sectionMeta}>局间可上桌</span>
                  </div>
                  <div className={styles.flatCard}>
                    {currentRound.players.map((prog) => renderProgressRow(prog, null))}
                  </div>
                </section>
              </div>
            )}
          </>
        )}

        {/* ROUND END VIEW — editorial hero matching single-player SettlementModal */}
        {snapshot && snapshot.phase === 'round_end' && currentRound && (
          <>
            <div className={styles.scrollBody}>
              {currentRound.targetSummary && (
                <div className={styles.settlementBlock}>
                  <section className={styles.settlementHero} aria-label="本局结算">
                    <div className={modalStyles.kickerRow}>
                      {currentRound.winnerId ? (
                        <span className={modalStyles.winMark} aria-hidden="true">
                          <span className={modalStyles.winRing} />
                          <IconCheck />
                        </span>
                      ) : (
                        <span className={modalStyles.neutralMark} aria-hidden="true">
                          <IconRevealMark />
                        </span>
                      )}
                      <span className={modalStyles.kickerText}>
                        {(() => {
                          if (!currentRound.winnerId) {
                            return currentRound.endReason === 'timeout'
                              ? '时间到，答案是'
                              : '无人猜中，答案是';
                          }
                          const winnerName =
                            membersById.get(currentRound.winnerId)?.nickname ?? '玩家';
                          const wp = currentRound.players.find(
                            (p) => p.playerId === currentRound.winnerId,
                          );
                          return wp
                            ? `${winnerName} 第 ${wp.guessCount} 次猜中 · ${formatElapsedSec(wp.elapsedMs)}`
                            : `${winnerName} 猜中`;
                        })()}
                      </span>
                    </div>
                    <h2 className={modalStyles.heroName}>
                      {currentRound.targetSummary.nickname}
                    </h2>
                    <p className={modalStyles.heroMeta}>
                      {currentRound.targetSummary.isActive
                        ? `${currentRound.targetSummary.teamName} · ${currentRound.targetSummary.role} · ${currentRound.targetSummary.statusLabel}`
                        : `${currentRound.targetSummary.role} · 已退役`}
                    </p>
                  </section>

                  {(() => {
                    const spotlightId = currentRound.winnerId ?? snapshot.selfId;
                    const spotlight = spotlightId
                      ? currentRound.players.find((p) => p.playerId === spotlightId)
                      : null;
                    if (!spotlight || spotlight.grids.length === 0) return null;
                    return (
                      <div className={modalStyles.journeyWrap} aria-hidden="true">
                        {spotlight.grids.map((grid, idx) => (
                          <div key={idx} className={modalStyles.journeyRow}>
                            {compactGridStatuses(grid).map((st, cIdx) => (
                              <span
                                key={cIdx}
                                className={`${modalStyles.journeyPip} ${
                                  st === 'exact'
                                    ? modalStyles.pipExact
                                    : st === 'close'
                                      ? modalStyles.pipClose
                                      : modalStyles.pipMiss
                                }`}
                              />
                            ))}
                          </div>
                        ))}
                      </div>
                    );
                  })()}

                  <dl className={modalStyles.dossierPanel}>
                    <div className={modalStyles.dossierCell}>
                      <dt>国家或地区</dt>
                      <dd>
                        {currentRound.targetSummary.countryName}（
                        {REGION_LABELS[currentRound.targetSummary.region]}）
                      </dd>
                    </div>
                    <div className={modalStyles.dossierCell}>
                      <dt>年龄</dt>
                      <dd className={modalStyles.tabular}>
                        {currentRound.targetSummary.age} 岁
                      </dd>
                    </div>
                    <div className={modalStyles.dossierCell}>
                      <dt>Major 夺冠</dt>
                      <dd className={modalStyles.tabular}>
                        {currentRound.targetSummary.majorChampionships} 冠
                      </dd>
                    </div>
                    <div className={modalStyles.dossierCell}>
                      <dt>Major 参赛</dt>
                      <dd className={modalStyles.tabular}>
                        {currentRound.targetSummary.majorAppearances} 届
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              <section className={styles.section}>
                <div className={styles.sectionHeader}>
                  <h3 className={styles.sectionTitle}>本局复盘</h3>
                  <span className={styles.sectionMeta}>
                    第 {currentRound.roundNumber}/{snapshot.game.roundsTotal} 局
                  </span>
                </div>
                <div className={styles.flatCard}>
                  {currentRound.players.map((prog) =>
                    renderProgressRow(
                      prog,
                      currentRound.revealedRowsByPlayer?.[prog.playerId] ?? null,
                    ),
                  )}
                </div>
              </section>

              <section className={styles.section}>
                <h3 className={styles.sectionTitle}>本轮比分</h3>
                {renderStandingRows(snapshot.game.standings)}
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
                  {playersList.length >= snapshot.maxPlayers ? '参赛席已满' : '加入下一局'}
                </button>
              )}

              {isHost ? (
                <div className={styles.actionStack}>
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
                      ? `等待好友（${onlinePlayerCount}/2）`
                      : '下一局'}
                  </button>
                  <div className={styles.buttonRow}>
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
                </div>
              ) : (
                <p className={styles.footerHint}>等待房主开启下一局</p>
              )}
            </footer>
          </>
        )}

        {/* MATCH END VIEW — cleanly stacked editorial hero + flat hairline lists */}
        {snapshot && snapshot.phase === 'match_end' && snapshot.game.matchSummary && (
          <>
            <div className={styles.scrollBody}>
              <section className={styles.settlementHero} aria-label="大局结算">
                <div className={modalStyles.kickerRow}>
                  {snapshot.game.matchSummary.championId ? (
                    <span className={modalStyles.winMark} aria-hidden="true">
                      <span className={modalStyles.winRing} />
                      <IconCheck />
                    </span>
                  ) : (
                    <span className={modalStyles.neutralMark} aria-hidden="true">
                      <IconRevealMark />
                    </span>
                  )}
                  <span className={modalStyles.kickerText}>
                    第 {snapshot.game.matchNumber} 轮 ·{' '}
                    {snapshot.game.matchSummary.earlyClinch
                      ? '提前锁冠'
                      : `${snapshot.game.matchSummary.roundsPlayed} 局结算`}
                  </span>
                </div>
                <h2 className={`${modalStyles.heroName} ${styles.championTitleRow}`}>
                  {snapshot.game.matchSummary.championId ? (
                    <>
                      <PlayerBadge
                        badgeIndex={
                          membersById.get(snapshot.game.matchSummary.championId)?.badgeIndex ?? null
                        }
                      />
                      <span>
                        {snapshot.game.matchSummary.tiedChampionIds.length > 1
                          ? snapshot.game.matchSummary.tiedChampionIds
                              .map((id) => membersById.get(id)?.nickname ?? '玩家')
                              .join(' / ')
                          : (membersById.get(snapshot.game.matchSummary.championId)?.nickname ??
                            '玩家')}
                      </span>
                    </>
                  ) : (
                    '本轮无人登顶'
                  )}
                </h2>
              </section>

              <section className={styles.section}>
                <h3 className={styles.sectionTitle}>本轮比分</h3>
                {renderStandingRows(snapshot.game.matchSummary.standings)}
              </section>

              {snapshot.game.roundHistory.length > 0 && (
                <section className={styles.section}>
                  <h3 className={styles.sectionTitle}>历局题目</h3>
                  <div className={styles.flatCard}>
                    {snapshot.game.roundHistory.map((item) => (
                      <div key={item.roundNumber} className={styles.flatRow}>
                        <div className={styles.memberIdentity}>
                          <span className={styles.standingRank}>R{item.roundNumber}</span>
                          <span className={styles.memberName}>{item.targetSummary.nickname}</span>
                        </div>
                        <div className={styles.standingMetrics}>
                          {item.winnerId
                            ? `${membersById.get(item.winnerId)?.nickname ?? '玩家'} · ${
                                item.winnerGuessCount ?? '-'
                              } 步`
                            : '无人猜中'}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {isHost && (
                <section className={styles.section}>
                  <h3 className={styles.sectionTitle}>下一轮设置</h3>
                  {renderSettingsPicker(true)}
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

              {isHost ? (
                <div className={styles.actionStack}>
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
                      ? `等待好友（${onlinePlayerCount}/2）`
                      : '再来一轮'}
                  </button>
                  <div className={styles.buttonRow}>
                    <button
                      type="button"
                      className={styles.secondaryAction}
                      onClick={() => clientRef.current?.sendReturnLobby()}
                    >
                      返回大厅
                    </button>
                    <button
                      type="button"
                      className={styles.secondaryAction}
                      onClick={() => handleLeave('solo')}
                    >
                      退出房间
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.secondaryAction}
                  onClick={() => handleLeave('solo')}
                >
                  退出房间
                </button>
              )}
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
              <h2 className={styles.drawerTitle}>
                第 {currentRound.roundNumber}/{snapshot.game.roundsTotal} 局战况
              </h2>
              <button
                type="button"
                className={modalStyles.closeButton}
                onClick={() => setShowRaceDrawer(false)}
                aria-label="关闭"
              >
                <IconClose />
              </button>
            </div>
            <div className={styles.drawerBody}>
              <div className={styles.flatCard}>
                {currentRound.players.map((prog) => renderProgressRow(prog, null))}
              </div>
            </div>
          </div>
        </div>
      )}

      {showRulesModal && (
        <RulesModal
          dataAsOfName={dataAsOfName}
          activePoolSize={activePool.players.length}
          tier1Teams={activePool.qualifyingTeamIds.size}
          maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
          onClose={() => setShowRulesModal(false)}
        />
      )}
    </div>
  );
}
