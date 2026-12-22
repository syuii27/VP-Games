import { useEffect, type ReactNode } from 'react';
import {
  getWinRate,
  REGION_LABELS,
  type GameStats,
  type RoundOutcome,
  type TargetSummaryRow,
} from '../engine';
import { IconCheck, IconClose } from './Icons';
import styles from './Modals.module.css';

interface ModalShellProps {
  readonly ariaLabel: string;
  readonly title?: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

function ModalShell({ ariaLabel, title, onClose, children }: ModalShellProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className={styles.scrim}
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={styles.card}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
      >
        <div className={title ? styles.cardHeader : styles.cardHeaderCompact}>
          {title && <h2 className={styles.cardTitle}>{title}</h2>}
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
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

interface SettlementModalProps {
  readonly outcome: Exclude<RoundOutcome, 'playing'>;
  readonly guessCount: number;
  readonly targetSummary: TargetSummaryRow;
  readonly stats: GameStats;
  readonly onRestart: () => void;
  readonly onExit: () => void;
  readonly onClose: () => void;
}

export function SettlementModal({
  outcome,
  guessCount,
  targetSummary,
  stats,
  onRestart,
  onExit,
  onClose,
}: SettlementModalProps) {
  const kicker =
    outcome === 'won'
      ? `第 ${guessCount} 步猜中`
      : outcome === 'revealed'
        ? '答案已揭晓'
        : '8 次机会已用完';

  const winPercent = Math.round(getWinRate(stats) * 100);

  return (
    <ModalShell ariaLabel={kicker} onClose={onClose}>
      <div className={styles.heroBlock}>
        <div className={styles.kickerRow}>
          {outcome === 'won' && (
            <span className={styles.winMark} aria-hidden="true">
              <span className={styles.winRing} />
              <IconCheck className={styles.winCheck} />
            </span>
          )}
          <span className={styles.kickerText}>{kicker}</span>
        </div>
        <h2 className={styles.heroName}>{targetSummary.nickname}</h2>
        <p className={styles.heroMeta}>
          {targetSummary.teamName} · {targetSummary.role} · {targetSummary.statusLabel}
        </p>
      </div>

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
          <dt>Major 冠军</dt>
          <dd className={styles.tabular}>{targetSummary.majorChampionships} 冠</dd>
        </div>
        <div className={styles.dossierCell}>
          <dt>Major 参赛</dt>
          <dd className={styles.tabular}>{targetSummary.majorAppearances} 届</dd>
        </div>
      </dl>

      <div className={styles.statStrip} aria-label="战绩概览">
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

      <div className={styles.actionStack}>
        <button type="button" className={styles.primaryButton} onClick={onRestart}>
          再来一局
        </button>
        <div className={styles.secondaryRow}>
          <button type="button" className={styles.secondaryButton} onClick={onClose}>
            返回盘面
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

      <h3 className={styles.sectionTitle}>猜中步数分布</h3>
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
  readonly subpool1Teams: number;
  readonly onClose: () => void;
}

export function RulesModal({
  dataAsOfName,
  activePoolSize,
  subpool1Teams,
  onClose,
}: RulesModalProps) {
  return (
    <ModalShell ariaLabel="玩法说明" title="玩法说明" onClose={onClose}>
      <div className={styles.rulesList}>
        <p className={styles.rulesParagraph}>
          每局随机抽取一位 CS 职业选手或教练，共 8 次猜测机会。每次提交后，8 项属性会给出对比线索。
        </p>

        <h3 className={styles.sectionTitle}>线索含义</h3>
        <div className={styles.rulesLegend}>
          <div className={styles.rulesLegendRow}>
            <span className={`${styles.swatch} ${styles.swatchExact}`}>一致</span>
            <span>与目标完全相同。</span>
          </div>
          <div className={styles.rulesLegendRow}>
            <span className={`${styles.swatch} ${styles.swatchClose}`}>接近</span>
            <span>
              所猜当前队在目标历史战队中；同属 BLAST.tv 7 大赛区之一；年龄差不超过 3 岁；Major 冠军或次数差不超过 1 次。
            </span>
          </div>
          <div className={styles.rulesLegendRow}>
            <span className={`${styles.swatch} ${styles.swatchMiss}`}>↑ ↓</span>
            <span>
              其余情况判灰（双方均为「无队伍」同样判灰）；数值未中时，↑ 表示目标更高，↓ 表示目标更低。
            </span>
          </div>
        </div>

        <h3 className={styles.sectionTitle}>统计口径</h3>
        <ul className={styles.bulletList}>
          <li>位置分 Rifler（步枪手）、AWPer（狙击手）、Coach（教练）；下放、无签约与在任/寻队教练归「现役」。</li>
          <li>Major 冠军与次数统计 2013 起全部官方 Major 正赛，选手与教练经历合并计入。</li>
          <li>中途重开或返回主页不计负、不断连胜；用完 8 次或点击「看答案」计负并重置连胜。</li>
        </ul>

        <p className={styles.attribution}>
          当前名录截止 {dataAsOfName}，共 {activePoolSize} 人（涵盖 {subpool1Teams} 支现役头部战队与历届 Major 名宿）。事实数据源自 Liquipedia Counter-Strike，遵循 CC-BY-SA 3.0 协议。
        </p>
      </div>
    </ModalShell>
  );
}
