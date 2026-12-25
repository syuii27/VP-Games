import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../../styles/motion';
import { getTheme, subscribeTheme, toggleTheme } from '../../../styles/theme';
import type { ThemeMode } from '../../../styles/tokens';
import type { GameComponentProps } from '../../registry';
import { CS_GUESS_DATASET, getDefaultCsGuessData } from '../data';
import {
  applyRoundOutcomeToStats,
  restoreSavedRound,
  revealAnswer,
  startNewRound,
  submitGuess,
  type GameStats,
  type RoundOutcome,
  type RoundState,
} from '../engine';
import { DEFAULT_POOL_CONFIG } from '../poolConfig';
import { createCsGuessStorage } from '../storage';
import styles from './CsGuessGame.module.css';
import { GuessTable } from './GuessTable';
import {
  IconBack,
  IconMoon,
  IconMultiplayer,
  IconRestart,
  IconRules,
  IconStats,
  IconSun,
} from './Icons';
import { RulesModal, SettlementModal, StatsModal } from './Modals';
import { MultiplayerEntryModal } from './MultiplayerEntryModal';
import { MultiplayerRoom } from './MultiplayerRoom';
import { SearchBar } from './SearchBar';
import { useVisualViewport } from './useVisualViewport';

const RESTART_CONFIRM_MS = 3500;
const WIN_MODAL_DELAY_MS = 580;
const END_MODAL_DELAY_MS = 520;

// Warm derived dataset indices during browser idle time when the module is prefetched,
// preventing a synchronous CPU spike during the 3D-to-2D camera handoff.
if (typeof window !== 'undefined') {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(() => {
      getDefaultCsGuessData();
    }, { timeout: 1000 });
  } else {
    window.setTimeout(() => {
      getDefaultCsGuessData();
    }, 50);
  }
}

type ActiveModal = 'none' | 'settlement' | 'stats' | 'rules' | 'multiplayer';

interface ProgressTrackProps {
  readonly usedCount: number;
  readonly maxGuesses: number;
  readonly outcome: RoundOutcome;
}

function ProgressTrack({ usedCount, maxGuesses, outcome }: ProgressTrackProps) {
  const remaining = Math.max(0, maxGuesses - usedCount);
  const labelText =
    outcome === 'playing'
      ? `还剩 ${remaining} 次`
      : outcome === 'won'
        ? `第 ${usedCount} 次猜中`
        : `${usedCount} / ${maxGuesses}`;

  return (
    <div
      className={styles.progressBar}
      role="status"
      aria-label={`已猜 ${usedCount} 次，还剩 ${remaining} 次机会`}
    >
      <div className={styles.segments} aria-hidden="true">
        {Array.from({ length: maxGuesses }, (_, idx) => {
          const isWonStep = outcome === 'won' && idx === usedCount - 1;
          const isUsed = idx < usedCount && !isWonStep;
          const isCurrent = outcome === 'playing' && idx === usedCount;
          const segClass = isWonStep
            ? styles.segWon
            : isUsed
              ? styles.segUsed
              : isCurrent
                ? styles.segCurrent
                : styles.segEmpty;
          return <span key={idx} className={`${styles.segment} ${segClass}`} />;
        })}
      </div>
      <span className={styles.progressText}>{labelText}</span>
    </div>
  );
}

export default function CsGuessGame({
  onExit,
  roomCode = null,
  onOpenRoom,
  onLeaveRoomToSolo,
}: GameComponentProps) {
  const [localRoomCode, setLocalRoomCode] = useState<string | null>(null);
  const activeRoomCode = roomCode ?? localRoomCode;

  const handleOpenRoom = useCallback(
    (code: string) => {
      if (onOpenRoom) {
        onOpenRoom(code);
      } else {
        setLocalRoomCode(code);
      }
    },
    [onOpenRoom],
  );

  const handleLeaveRoomToSolo = useCallback(() => {
    setLocalRoomCode(null);
    onLeaveRoomToSolo?.();
  }, [onLeaveRoomToSolo]);

  if (activeRoomCode) {
    return (
      <MultiplayerRoom
        roomCode={activeRoomCode}
        onExitHome={onExit}
        onLeaveToSolo={handleLeaveRoomToSolo}
      />
    );
  }

  return (
    <CsGuessSoloGame
      onExit={onExit}
      onEnterRoom={handleOpenRoom}
    />
  );
}

function CsGuessSoloGame({
  onExit,
  onEnterRoom,
}: {
  readonly onExit: () => void;
  readonly onEnterRoom: (roomCode: string) => void;
}) {
  const storage = useMemo(() => createCsGuessStorage(), []);
  const preparedData = useMemo(() => getDefaultCsGuessData(), []);
  const { activePool, labels, dataAsOfName } = preparedData;

  const [stats, setStats] = useState<GameStats>(() => storage.loadStats());
  const [round, setRound] = useState<RoundState>(() => {
    const existing = storage.loadSavedRound();
    if (existing) {
      const restored = restoreSavedRound(
        existing,
        CS_GUESS_DATASET,
        DEFAULT_POOL_CONFIG,
        preparedData,
      );
      if (restored) {
        return restored;
      }
    }
    const initialStats = storage.loadStats();
    return startNewRound(
      CS_GUESS_DATASET,
      initialStats.recentTargetIds,
      new Date(),
      Math.random,
      DEFAULT_POOL_CONFIG,
      undefined,
      preparedData,
    ).round;
  });

  const [roundVersion, setRoundVersion] = useState(0);
  const [activeModal, setActiveModal] = useState<ActiveModal>('none');
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const [cancelRevealSignal, setCancelRevealSignal] = useState(0);
  const [lastWinStep, setLastWinStep] = useState<number | null>(null);
  const [lastSubmittedIndex, setLastSubmittedIndex] = useState<number | null>(null);
  const [theme, setThemeState] = useState<ThemeMode>(() => getTheme());

  useEffect(() => subscribeTheme(setThemeState), []);

  const modalTimerRef = useRef<number | null>(null);
  const { viewportHeight, keyboardOffset } = useVisualViewport();

  const guessedIds = useMemo(() => new Set(round.guessIds), [round.guessIds]);

  const clearScheduledModal = useCallback(() => {
    if (modalTimerRef.current !== null) {
      window.clearTimeout(modalTimerRef.current);
      modalTimerRef.current = null;
    }
  }, []);

  // Persist save only once the round has at least 1 guess so an untouched page
  // does not freeze a stale startDate across days; clear when finished.
  useEffect(() => {
    if (round.outcome === 'playing' && round.guessIds.length > 0) {
      storage.saveRound({
        targetId: round.targetId,
        guessIds: round.guessIds,
        startDate: round.startDate,
        dataAsOf: round.dataAsOf,
      });
    } else {
      storage.saveRound(null);
    }
  }, [round, storage]);

  useEffect(() => {
    if (!confirmingRestart) return;
    const timer = window.setTimeout(() => {
      setConfirmingRestart(false);
    }, RESTART_CONFIRM_MS);
    return () => window.clearTimeout(timer);
  }, [confirmingRestart]);

  useEffect(() => clearScheduledModal, [clearScheduledModal]);

  const openModalExclusive = useCallback(
    (modal: ActiveModal) => {
      clearScheduledModal();
      setActiveModal(modal);
    },
    [clearScheduledModal],
  );

  const scheduleSettlementModal = useCallback(
    (delayMs: number) => {
      clearScheduledModal();
      if (delayMs <= 0 || prefersReducedMotion()) {
        setActiveModal('settlement');
        return;
      }
      modalTimerRef.current = window.setTimeout(() => {
        setActiveModal('settlement');
        modalTimerRef.current = null;
      }, delayMs);
    },
    [clearScheduledModal],
  );

  const handleSubmitGuess = useCallback(
    (playerId: string) => {
      const result = submitGuess(
        round,
        playerId,
        CS_GUESS_DATASET,
        DEFAULT_POOL_CONFIG,
        preparedData,
      );
      if (!result.ok) {
        return;
      }
      setConfirmingRestart(false);
      setLastSubmittedIndex(result.round.rows.length - 1);
      setRound(result.round);

      if (result.round.outcome !== 'playing') {
        const nextStats = applyRoundOutcomeToStats(
          stats,
          result.round.outcome,
          result.round.guessIds.length,
          result.round.targetId,
          activePool.players.length,
          DEFAULT_POOL_CONFIG.recentHistoryCap,
        );
        setStats(nextStats);
        storage.saveStats(nextStats);
        if (result.round.outcome === 'won') {
          setLastWinStep(result.round.guessIds.length);
          scheduleSettlementModal(WIN_MODAL_DELAY_MS);
        } else {
          setLastWinStep(null);
          scheduleSettlementModal(END_MODAL_DELAY_MS);
        }
      }
    },
    [round, stats, activePool.players.length, preparedData, storage, scheduleSettlementModal],
  );

  const handleRevealAnswer = useCallback(() => {
    if (round.outcome !== 'playing') {
      return;
    }
    const revealed = revealAnswer(round, CS_GUESS_DATASET, preparedData);
    setConfirmingRestart(false);
    setRound(revealed);

    const nextStats = applyRoundOutcomeToStats(
      stats,
      'revealed',
      revealed.guessIds.length,
      revealed.targetId,
      activePool.players.length,
      DEFAULT_POOL_CONFIG.recentHistoryCap,
    );
    setStats(nextStats);
    storage.saveStats(nextStats);
    setLastWinStep(null);
    scheduleSettlementModal(END_MODAL_DELAY_MS);
  }, [round, stats, activePool.players.length, preparedData, storage, scheduleSettlementModal]);

  const startFreshRound = useCallback(() => {
    clearScheduledModal();
    const { round: fresh } = startNewRound(
      CS_GUESS_DATASET,
      stats.recentTargetIds,
      new Date(),
      Math.random,
      DEFAULT_POOL_CONFIG,
      new Set([round.targetId]),
      preparedData,
    );
    setRound(fresh);
    setRoundVersion((v) => v + 1);
    setLastSubmittedIndex(null);
    setActiveModal('none');
    setConfirmingRestart(false);
  }, [clearScheduledModal, stats.recentTargetIds, round.targetId, preparedData]);

  const handleHeaderRestart = useCallback(() => {
    const needsConfirm = round.outcome === 'playing' && round.guessIds.length > 0;
    if (needsConfirm && !confirmingRestart) {
      setConfirmingRestart(true);
      setCancelRevealSignal((s) => s + 1);
      return;
    }
    startFreshRound();
  }, [round.outcome, round.guessIds.length, confirmingRestart, startFreshRound]);

  const handleRevealConfirmChange = useCallback((confirming: boolean) => {
    if (confirming) {
      setConfirmingRestart(false);
    }
  }, []);

  const dockStyle =
    keyboardOffset > 0
      ? { paddingBottom: `${keyboardOffset + 12}px` }
      : undefined;

  return (
    <div className={styles.backdrop}>
      <div className={styles.notebook}>
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <button
              type="button"
              className={styles.backButton}
              onClick={onExit}
              aria-label="返回主页"
            >
              <IconBack className={styles.backIcon} />
              <span className={styles.backLabel}>主页</span>
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => toggleTheme()}
              aria-label={theme === 'night' ? '切换日间模式' : '切换夜间模式'}
              title={theme === 'night' ? '切换日间模式' : '切换夜间模式'}
            >
              {theme === 'night' ? <IconSun /> : <IconMoon />}
            </button>
          </div>

          <h1 className={styles.title}>弗一把</h1>

          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => openModalExclusive('multiplayer')}
              aria-label="联机对战"
              title="联机对战"
            >
              <IconMultiplayer />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => openModalExclusive('stats')}
              aria-label="战绩"
              title="战绩"
            >
              <IconStats />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => openModalExclusive('rules')}
              aria-label="玩法说明"
              title="玩法说明"
            >
              <IconRules />
            </button>
            <button
              type="button"
              className={`${styles.iconButton} ${confirmingRestart ? styles.iconButtonAlert : ''}`}
              onClick={handleHeaderRestart}
              aria-label={confirmingRestart ? '确认重开' : '重开'}
              title={confirmingRestart ? '确认重开' : '重开'}
              aria-live="polite"
            >
              <IconRestart />
            </button>
          </div>
        </header>

        {confirmingRestart && (
          <div className={styles.restartBanner} role="status" aria-live="polite">
            <span className={styles.restartBannerText}>
              再点一次重开开启新局，本局不算输
            </span>
            <div className={styles.restartBannerActions}>
              <button
                type="button"
                className={styles.restartBannerCancel}
                onClick={() => setConfirmingRestart(false)}
              >
                取消
              </button>
              <button
                type="button"
                className={styles.restartBannerAction}
                onClick={startFreshRound}
              >
                确认重开
              </button>
            </div>
            <span className={styles.restartCountdown} aria-hidden="true" />
          </div>
        )}

        <div className={styles.desktopProgress}>
          <ProgressTrack
            usedCount={round.guessIds.length}
            maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
            outcome={round.outcome}
          />
        </div>

        <GuessTable
          rows={round.rows}
          outcome={round.outcome}
          targetSummary={round.targetSummary}
          maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
          lastSubmittedIndex={lastSubmittedIndex}
        />

        <div className={styles.bottomDock} style={dockStyle}>
          <div className={styles.mobileProgress}>
            <ProgressTrack
              usedCount={round.guessIds.length}
              maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
              outcome={round.outcome}
            />
          </div>

          <SearchBar
            key={roundVersion}
            pool={activePool.players}
            guessedIds={guessedIds}
            labels={labels}
            outcome={round.outcome}
            guessCount={round.guessIds.length}
            maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
            viewportHeight={viewportHeight}
            cancelRevealSignal={cancelRevealSignal}
            onRevealConfirmChange={handleRevealConfirmChange}
            onSubmitGuess={handleSubmitGuess}
            onRevealAnswer={handleRevealAnswer}
            onRestart={startFreshRound}
            onOpenSettlement={() => openModalExclusive('settlement')}
          />
        </div>
      </div>

      {activeModal === 'settlement' &&
        round.outcome !== 'playing' &&
        round.targetSummary !== null && (
          <SettlementModal
            outcome={round.outcome}
            guessCount={round.guessIds.length}
            rows={round.rows}
            targetSummary={round.targetSummary}
            stats={stats}
            onRestart={startFreshRound}
            onExit={onExit}
            onClose={() => openModalExclusive('none')}
          />
        )}

      {activeModal === 'stats' && (
        <StatsModal
          stats={stats}
          lastWinStep={lastWinStep}
          onClose={() => openModalExclusive('none')}
        />
      )}

      {activeModal === 'rules' && (
        <RulesModal
          dataAsOfName={dataAsOfName}
          activePoolSize={activePool.players.length}
          tier1Teams={activePool.qualifyingTeamIds.size}
          maxGuesses={DEFAULT_POOL_CONFIG.maxGuesses}
          onClose={() => openModalExclusive('none')}
        />
      )}

      {activeModal === 'multiplayer' && (
        <MultiplayerEntryModal
          onClose={() => openModalExclusive('none')}
          onEnterRoom={(code) => {
            openModalExclusive('none');
            onEnterRoom(code);
          }}
        />
      )}
    </div>
  );
}
