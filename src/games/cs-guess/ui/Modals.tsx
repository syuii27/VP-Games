import { useEffect, useRef, type ReactNode } from 'react';
import {
  getWinRate,
  REGION_LABELS,
  type CellStatus,
  type GameStats,
  type GuessRow,
  type RoundOutcome,
  type TargetSummaryRow,
} from '../engine';
import { ClueLegend } from './ClueLegend';
import { IconCheck, IconClose, IconRevealMark } from './Icons';
import styles from './Modals.module.css';

interface ModalShellProps {
  readonly ariaLabel: string;
  readonly title?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function ModalShell({ ariaLabel, title, onClose, children }: ModalShellProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const closedByKeyboardRef = useRef(false);
  const pointerDownOnScrimRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const openedByKeyboard = previouslyFocused?.matches(':focus-visible') ?? false;
    const card = cardRef.current;
    // Focus the dialog container itself so pointer opens do not flash a focus ring on the close button;
    // keyboard Tab still enters the first focusable control and stays trapped inside the dialog.
    card?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closedByKeyboardRef.current = true;
        onCloseRef.current();
        return;
      }
      if (event.key === 'Tab' && card) {
        const items = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (items.length === 0) return;
        const firstItem = items[0];
        const lastItem = items[items.length - 1];
        if (!firstItem || !lastItem) return;
        const active = document.activeElement;
        if (active === card || !(active instanceof Node) || !card.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? lastItem : firstItem).focus();
        } else if (event.shiftKey && active === firstItem) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && active === lastItem) {
          event.preventDefault();
          firstItem.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if ((openedByKeyboard || closedByKeyboardRef.current) && previouslyFocused?.isConnected) {
        previouslyFocused.focus();
      }
    };
  }, []);

  return (
    <div
      className={styles.scrim}
      role="presentation"
      onPointerDown={(event) => {
        pointerDownOnScrimRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (pointerDownOnScrimRef.current && event.target === event.currentTarget) {
          onClose();
        }
        pointerDownOnScrimRef.current = false;
      }}
    >
      <div
        ref={cardRef}
        className={styles.card}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        tabIndex={-1}
      >
        <div className={title ? styles.cardHeader : styles.cardHeaderCompact}>
          {title && <h2 className={styles.cardTitle}>{title}</h2>}
          <button
            type="button"
            className={styles.closeButton}
            onClick={(event) => {
              if (event.detail === 0) {
                closedByKeyboardRef.current = true;
              }
              onClose();
            }}
            aria-label="关闭"
          >
            <IconClose />
          </button>
        </div>
        <div className={styles.cardBody}>{children}</div>
      </div>
    </div>
  );
}

function journeyPipClass(status: CellStatus): string {
  if (status === 'exact') return styles.pipExact ?? '';
  if (status === 'close') return styles.pipClose ?? '';
  return styles.pipMiss ?? '';
}

interface SettlementModalProps {
  readonly outcome: Exclude<RoundOutcome, 'playing'>;
  readonly guessCount: number;
  readonly rows: readonly GuessRow[];
  readonly targetSummary: TargetSummaryRow;
  readonly stats: GameStats;
  readonly onRestart: () => void;
  readonly onExit: () => void;
  readonly onClose: () => void;
}

export function SettlementModal({
  outcome,
  guessCount,
  rows,
  targetSummary,
  stats,
  onRestart,
  onExit,
  onClose,
}: SettlementModalProps) {
  const kicker =
    outcome === 'won'
      ? `第 ${guessCount} 次猜中`
      : outcome === 'revealed'
        ? '答案是'
        : '这局没猜到，答案是';

  const heroMeta = targetSummary.isActive
    ? `${targetSummary.teamName} · ${targetSummary.role} · ${targetSummary.statusLabel}`
    : `${targetSummary.role} · 已退役`;

  const winPercent = Math.round(getWinRate(stats) * 100);

  return (
    <ModalShell ariaLabel={kicker} onClose={onClose}>
      <div className={styles.heroBlock}>
        <div className={styles.kickerRow}>
          {outcome === 'won' ? (
            <span className={styles.winMark} aria-hidden="true">
              <span className={styles.winRing} />
              <IconCheck />
            </span>
          ) : (
            <span className={styles.neutralMark} aria-hidden="true">
              <IconRevealMark />
            </span>
          )}
          <span className={styles.kickerText}>{kicker}</span>
        </div>
        <h2 className={styles.heroName}>{targetSummary.nickname}</h2>
        <p className={styles.heroMeta}>{heroMeta}</p>
      </div>

      {rows.length > 0 && (
        <div className={styles.journeyWrap} aria-label={`本局 ${rows.length} 次猜测轨迹`}>
          {rows.map((row) => {
            const statuses: readonly CellStatus[] = [
              row.nickname.status,
              row.team.status,
              row.country.status,
              row.age.status,
              row.role.status,
              row.majorChampionships.status,
              row.majorAppearances.status,
              row.status.status,
            ];
            return (
              <div key={row.playerId} className={styles.journeyRow} aria-hidden="true">
                {statuses.map((st, idx) => (
                  <span key={idx} className={`${styles.journeyPip} ${journeyPipClass(st)}`} />
                ))}
              </div>
            );
          })}
        </div>
      )}

      <dl className={styles.dossierPanel}>
        <div className={styles.dossierCell}>
          <dt>国家或地区</dt>
          <dd>
            {targetSummary.countryName}（{REGION_LABELS[targetSummary.region]}）
          </dd>
        </div>
        <div className={styles.dossierCell}>
          <dt>年龄</dt>
          <dd className={styles.tabular}>{targetSummary.age} 岁</dd>
        </div>
        <div className={styles.dossierCell}>
          <dt>Major 夺冠</dt>
          <dd className={styles.tabular}>{targetSummary.majorChampionships} 冠</dd>
        </div>
        <div className={styles.dossierCell}>
          <dt>Major 参赛</dt>
          <dd className={styles.tabular}>{targetSummary.majorAppearances} 届</dd>
        </div>
      </dl>

      <div className={styles.statStrip} aria-label="战绩概览">
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.gamesPlayed}</span>
          <span className={styles.statLabel}>总局数</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{winPercent}%</span>
          <span className={styles.statLabel}>胜率</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.currentStreak}</span>
          <span className={styles.statLabel}>连胜</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.maxStreak}</span>
          <span className={styles.statLabel}>最高</span>
        </div>
      </div>

      <div className={styles.actionStack}>
        <button type="button" className={styles.primaryButton} onClick={onRestart}>
          再来一局
        </button>
        <div className={styles.secondaryRow}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>
            回到盘面
          </button>
          <button type="button" className={styles.secondaryButton} onClick={onExit}>
            返回主页
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

interface StatsModalProps {
  readonly stats: GameStats;
  readonly lastWinStep: number | null;
  readonly onClose: () => void;
}

export function StatsModal({ stats, lastWinStep, onClose }: StatsModalProps) {
  const winPercent = Math.round(getWinRate(stats) * 100);
  const maxBucket = Math.max(1, ...stats.guessDistribution);

  return (
    <ModalShell ariaLabel="战绩统计" title="战绩" onClose={onClose}>
      <div className={styles.kpiTray}>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.gamesPlayed}</span>
          <span className={styles.statLabel}>总局数</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{winPercent}%</span>
          <span className={styles.statLabel}>胜率</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.currentStreak}</span>
          <span className={styles.statLabel}>当前连胜</span>
        </div>
        <div className={styles.statCell}>
          <span className={styles.statValue}>{stats.maxStreak}</span>
          <span className={styles.statLabel}>最高连胜</span>
        </div>
      </div>

      <h3 className={styles.sectionTitle}>几次猜中</h3>
      <div className={styles.distList}>
        {stats.guessDistribution.map((count, idx) => {
          const step = idx + 1;
          const widthPct = count === 0 ? 0 : Math.max(8, Math.round((count / maxBucket) * 100));
          const isHighlight = lastWinStep === step;
          return (
            <div key={step} className={styles.distRow}>
              <span className={styles.distStep}>{step}</span>
              <div className={styles.distTrack}>
                {count > 0 && (
                  <div
                    className={`${styles.distFill} ${isHighlight ? styles.distFillHighlight : ''}`}
                    style={{ width: `${widthPct}%` }}
                  />
                )}
              </div>
              <span className={styles.distCount}>{count}</span>
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
}

interface RulesModalProps {
  readonly dataAsOfName: string;
  readonly activePoolSize: number;
  readonly tier1Teams: number;
  readonly maxGuesses: number;
  readonly onClose: () => void;
}

export function RulesModal({
  dataAsOfName,
  activePoolSize,
  tier1Teams,
  maxGuesses,
  onClose,
}: RulesModalProps) {
  return (
    <ModalShell ariaLabel="玩法说明" title="玩法说明" onClose={onClose}>
      <div className={styles.rulesList}>
        <p className={styles.rulesParagraph}>
          {maxGuesses} 次内按线索猜出一位 CS 职业选手或教练。
        </p>

        <h3 className={styles.sectionTitle}>线索含义</h3>
        <ClueLegend variant="detailed" />

        <h3 className={styles.sectionTitle}>细则</h3>
        <ul className={styles.bulletList}>
          <li>
            位置分 Rifler、AWPer、Coach；下放、无签约与在任/待业教练均归「现役」。
          </li>
          <li>
            Major 统计 2013 起 Valve 官方正赛，合并选手与教练经历（不含 RMR 与预选赛）。
          </li>
          <li>
            中途重开或返主页不算输、保留连胜；用完 {maxGuesses} 次或看答案算输并清零连胜。
          </li>
        </ul>

        <p className={styles.attribution}>
          截止 {dataAsOfName}（{activePoolSize} 人，含 {tier1Teams} 支现役一线队、荣誉名宿与 CNCS 选手），源自{' '}
          <a
            className={styles.extLink}
            href="https://liquipedia.net/counterstrike/"
            target="_blank"
            rel="noreferrer"
          >
            Liquipedia
          </a>
          （
          <a
            className={styles.extLink}
            href="https://creativecommons.org/licenses/by-sa/3.0/"
            target="_blank"
            rel="noreferrer"
          >
            CC BY-SA 3.0
          </a>
          ）。
        </p>
      </div>
    </ModalShell>
  );
}
