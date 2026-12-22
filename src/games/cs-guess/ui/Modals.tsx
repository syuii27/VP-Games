import { useEffect, type ReactNode } from 'react';
import {
  getWinRate,
  REGION_LABELS,
  type GameStats,
  type RoundOutcome,
  type TargetSummaryRow,
} from '../engine';
import styles from './Modals.module.css';

interface ModalShellProps {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
}

function ModalShell({ title, onClose, children }: ModalShellProps) {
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
        aria-label={title}
      >
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>{title}</h2>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="关闭弹窗"
          >
            关闭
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
  const heading =
    outcome === 'won'
      ? `第 ${guessCount} 步猜中`
      : outcome === 'revealed'
        ? '已查看答案'
        : '本局未猜中';

  const winPercent = Math.round(getWinRate(stats) * 100);

  return (
    <ModalShell title={heading} onClose={onClose}>
      {outcome === 'won' && (
        <div className={styles.winBanner} aria-hidden="true">
          <span className={styles.winRing} />
          <span className={styles.winBadge}>推理达成</span>
        </div>
      )}

      <div className={styles.answerCard}>
        <div className={styles.answerNameRow}>
          <span className={styles.answerNickname}>{targetSummary.nickname}</span>
          <span className={styles.answerRoleTag}>
            {targetSummary.role} · {targetSummary.statusLabel}
          </span>
        </div>
        <dl className={styles.attrGrid}>
          <div className={styles.attrItem}>
            <dt>队伍</dt>
            <dd>{targetSummary.teamName}</dd>
          </div>
          <div className={styles.attrItem}>
            <dt>国家或地区</dt>
            <dd>
              {targetSummary.countryName}（{REGION_LABELS[targetSummary.region]}）
            </dd>
          </div>
          <div className={styles.attrItem}>
            <dt>年龄</dt>
            <dd className={styles.tabular}>{targetSummary.age} 岁</dd>
          </div>
          <div className={styles.attrItem}>
            <dt>Major 冠军 / 次数</dt>
            <dd className={styles.tabular}>
              {targetSummary.majorChampionships} 冠 / {targetSummary.majorAppearances} 届
            </dd>
          </div>
        </dl>
      </div>

      <div className={styles.miniStats}>
        <div className={styles.miniStatItem}>
          <span className={styles.miniStatValue}>{winPercent}%</span>
          <span className={styles.miniStatLabel}>胜率</span>
        </div>
        <div className={styles.miniStatItem}>
          <span className={styles.miniStatValue}>{stats.currentStreak}</span>
          <span className={styles.miniStatLabel}>当前连胜</span>
        </div>
        <div className={styles.miniStatItem}>
          <span className={styles.miniStatValue}>{stats.maxStreak}</span>
          <span className={styles.miniStatLabel}>最高连胜</span>
        </div>
      </div>

      <div className={styles.actions}>
        <button type="button" className={styles.primaryButton} onClick={onRestart}>
          再来一局
        </button>
        <button type="button" className={styles.secondaryButton} onClick={onClose}>
          看复盘表
        </button>
        <button type="button" className={styles.ghostButton} onClick={onExit}>
          返回主页
        </button>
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
    <ModalShell title="战绩统计" onClose={onClose}>
      <div className={styles.kpiGrid}>
        <div className={styles.kpiCard}>
          <span className={styles.kpiValue}>{stats.gamesPlayed}</span>
          <span className={styles.kpiLabel}>总局数</span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiValue}>{winPercent}%</span>
          <span className={styles.kpiLabel}>胜率</span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiValue}>{stats.currentStreak}</span>
          <span className={styles.kpiLabel}>当前连胜</span>
        </div>
        <div className={styles.kpiCard}>
          <span className={styles.kpiValue}>{stats.maxStreak}</span>
          <span className={styles.kpiLabel}>最高连胜</span>
        </div>
      </div>

      <h3 className={styles.sectionTitle}>1–8 步胜场分布</h3>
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
    <ModalShell title="规则与数据说明" onClose={onClose}>
      <div className={styles.rulesList}>
        <p className={styles.rulesParagraph}>
          每局从当前活跃候选池随机抽取 1 名 CS 职业选手或教练，你有 8 次猜测机会。每次提交后按 8 列对比结果推理目标。
        </p>

        <h3 className={styles.sectionTitle}>三态标识</h3>
        <ul className={styles.bulletList}>
          <li>实线绿（命中）：该属性与目标完全一致。</li>
          <li>
            虚线黄（接近）：队伍为目标曾效力俱乐部（单向判断所猜当前队是否在目标历史队伍中）、国家同属 BLAST.tv 7 大赛区之一、年龄差不超过 3 岁、Major 冠军或出场次数差不超过 1 次。
          </li>
          <li>
            浅边灰（不符）：其余情况；双方均为「无队伍」时判灰。数值未中时附 ↑（目标更高）或 ↓（目标更低）。
          </li>
        </ul>

        <h3 className={styles.sectionTitle}>口径补充</h3>
        <ul className={styles.bulletList}>
          <li>位置仅分 Rifler（步枪手）、AWPer（狙击手）、Coach（教练）；下放、无签约与在任/寻队教练归「现役」。</li>
          <li>Major 冠军与次数统计 2013 起全部 Valve 官方 Major 正赛（选手与教练经历合并，不含 RMR/预选赛）。</li>
          <li>中途重开或返回主页不计负、不断连胜；8 次用尽或点击「查看答案」判负并重置连胜。</li>
        </ul>

        <h3 className={styles.sectionTitle}>名录范围与来源</h3>
        <p className={styles.rulesParagraph}>
          当前快照截止 {dataAsOfName}，活跃候选池共 {activePoolSize} 人（涵盖 {subpool1Teams} 支现役头部战队主力与主教练，以及 Major 冠军、HLTV 年度 Top 20 与老将名宿）。
        </p>
        <p className={styles.attribution}>
          名录客观赛事与履历事实源自 Liquipedia Counter-Strike，遵循 CC-BY-SA 3.0 协议。
        </p>
      </div>
    </ModalShell>
  );
}
