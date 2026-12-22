import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { prefersReducedMotion } from '../../../styles/motion';
import type { GameComponentProps } from '../../registry';
import { CS_GUESS_DATASET } from '../data';
import {
  applyRoundOutcomeToStats,
  buildDatasetIndex,
  buildDisambiguatedLabels,
  computeActivePool,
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
import { IconBack, IconRestart, IconRules, IconStats } from './Icons';
import { RulesModal, SettlementModal, StatsModal } from './Modals';
import { SearchBar } from './SearchBar';
import { useVisualViewport } from './useVisualViewport';

const RESTART_CONFIRM_MS = 3500;
const WIN_MODAL_DELAY_MS = 340;

interface ProgressTrackProps {
  readonly usedCount: number;
  readonly maxGuesses: number;
  readonly outcome: RoundOutcome;
}

function ProgressTrack({ usedCount, maxGuesses, outcome }: ProgressTrackProps) {
  return (
    <div
      className={styles.progressBar}
      role="status"
      aria-label={`已猜 ${usedCount} 次，共 ${maxGuesses} 次机会`}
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
      <span className={styles.progressText}>
        {usedCount} / {maxGuesses}
      </span>
    </div>
  );
}

export default function CsGuessGame({ onExit }: GameComponentProps) {
  const storage = useMemo(() => createCsGuessStorage(), []);
  const activePool = useMemo(
    () => computeActivePool(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG),
    [],
  );
  const index = useMemo(() => buildDatasetIndex(CS_GUESS_DATASET), []);
  const labels = useMemo(
    () => buildDisambiguatedLabels(activePool.players, index),
    [activePool.players, index],
  );
  const dataAsOfName = useMemo(() => {
    const major = index.majorsById.get(CS_GUESS_DATASET.meta.dataAsOf);
    return major ? major.name : CS_GUESS_DATASET.meta.dataAsOf;
  }, [index]);

  const [stats, setStats] = useState<GameStats>(() => storage.loadStats());
  const [round, setRound] = useState<RoundState>(() => {
    const existing = storage.loadSavedRound();
    if (existing) {
      const restored = restoreSavedRound(
        existing,
        CS_GUESS_DATASET,
        DEFAULT_POOL_CONFIG,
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
    ).round;
  });

  const [showSettlement, setShowSettlement] = useState(false);
  const [showStats, setShowStats] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const [lastWinStep, setLastWinStep] = useState<number | null>(null);

  const modalTimerRef = useRef<number | null>(null);
  const { viewportHeight, keyboardOffset } = useVisualViewport();

  const guessedIds = useMemo(() => new Set(round.guessIds), [round.guessIds]);

  useEffect(() => {
    if (round.outcome === 'playing') {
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

  useEffect(() => {
    return () => {
      if (modalTimerRef.current !== null) {
        window.clearTimeout(modalTimerRef.current);
      }
    };
  }, []);

  const scheduleSettlementModal = useCallback((delayMs: number) => {
    if (modalTimerRef.current !== null) {
      window.clearTimeout(modalTimerRef.current);
    }
    if (delayMs <= 0 || prefersReducedMotion()) {
      setShowSettlement(true);
      return;
    }
    modalTimerRef.current = window.setTimeout(() => {
      setShowSettlement(true);
      modalTimerRef.current = null;
    }, delayMs);
  }, []);

  const handleSubmitGuess = useCallback(
    (playerId: string) => {
      const result = submitGuess(
        round,
        playerId,
        CS_GUESS_DATASET,
        DEFAULT_POOL_CONFIG,
      );
      if (!result.ok) {
        return;
      }
      setConfirmingRestart(false);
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
          scheduleSettlementModal(160);
        }
      }
    },
    [round, stats, activePool.players.length, storage, scheduleSettlementModal],
  );

  const handleRevealAnswer = useCallback(() => {
    if (round.outcome !== 'playing') {
      return;
    }
    const revealed = revealAnswer(round, CS_GUESS_DATASET);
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
    scheduleSettlementModal(160);
  }, [round, stats, activePool.players.length, storage, scheduleSettlementModal]);

  const startFreshRound = useCallback(() => {
    if (modalTimerRef.current !== null) {
      window.clearTimeout(modalTimerRef.current);
      modalTimerRef.current = null;
    }
    const { round: fresh } = startNewRound(
      CS_GUESS_DATASET,
      stats.recentTargetIds,
      new Date(),
      Math.random,
      DEFAULT_POOL_CONFIG,
      new Set([round.targetId]),
    );
    setRound(fresh);
    setShowSettlement(false);
    setConfirmingRestart(false);
  }, [stats.recentTargetIds, round.targetId]);

  const handleHeaderRestart = useCallback(() => {
    const needsConfirm = round.outcome === 'playing' && round.guessIds.length > 0;
    if (needsConfirm && !confirmingRestart) {
      setConfirmingRestart(true);
      return;
    }
    startFreshRound();
  }, [round.outcome, round.guessIds.length, confirmingRestart, startFreshRound]);

  const dockStyle =
    keyboardOffset > 0
      ? { paddingBottom: `${keyboardOffset + 12}px` }
      : undefined;

  return (
    <div className={styles.backdrop}>
      <div className={styles.notebook}>
        <header className={styles.header}>
          <button
            type="button"
            className={styles.backButton}
            onClick={onExit}
            aria-label="返回主页"
          >
            <IconBack className={styles.backIcon} />
            <span>主页</span>
          </button>

          <h1 className={styles.title}>弗一把</h1>

          <div className={styles.headerActions}>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => setShowStats(true)}
              aria-label="战绩"
              title="战绩"
            >
              <IconStats />
            </button>
            <button
              type="button"
              className={styles.iconButton}
              onClick={() => setShowRules(true)}
              aria-label="玩法说明"
              title="玩法说明"
            >
              <IconRules />
            </button>
            <button
              type="button"
              className={
                confirmingRestart ? styles.confirmRestartButton : styles.iconButton
              }
              onClick={handleHeaderRestart}
              aria-label={confirmingRestart ? '确认重开' : '重开'}
              title="重开"
              aria-live="polite"
            >
              {confirmingRestart ? '确认重开？' : <IconRestart />}
            </button>
          </div>
        </header>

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
            pool={activePool.players}
            guessedIds={guessedIds}
            labels={labels}
            outcome={round.outcome}
            guessCount={round.guessIds.length}
            viewportHeight={viewportHeight}
            onSubmitGuess={handleSubmitGuess}
            onRevealAnswer={handleRevealAnswer}
            onRestart={startFreshRound}
            onOpenSettlement={() => setShowSettlement(true)}
          />
        </div>
      </div>

      {showSettlement &&
        round.outcome !== 'playing' &&
        round.targetSummary !== null && (
          <SettlementModal
            outcome={round.outcome}
            guessCount={round.guessIds.length}
            targetSummary={round.targetSummary}
            stats={stats}
            onRestart={startFreshRound}
            onExit={onExit}
            onClose={() => setShowSettlement(false)}
          />
        )}

      {showStats && (
        <StatsModal
          stats={stats}
          lastWinStep={lastWinStep}
          onClose={() => setShowStats(false)}
        />
      )}

      {showRules && (
        <RulesModal
          dataAsOfName={dataAsOfName}
          activePoolSize={activePool.players.length}
          subpool1Teams={activePool.qualifyingTeamIds.size}
          onClose={() => setShowRules(false)}
        />
      )}
    </div>
  );
}
