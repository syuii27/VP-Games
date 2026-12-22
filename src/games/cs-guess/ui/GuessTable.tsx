import { useEffect, useRef } from 'react';
import {
  REGION_LABELS,
  type CellStatus,
  type GuessRow,
  type NumericDirection,
  type RoundOutcome,
  type TargetSummaryRow,
} from '../engine';
import styles from './GuessTable.module.css';

interface GuessTableProps {
  readonly rows: readonly GuessRow[];
  readonly outcome: RoundOutcome;
  readonly targetSummary: TargetSummaryRow | null;
  readonly maxGuesses: number;
}

function statusClass(status: CellStatus): string {
  if (status === 'exact') return styles.cellExact ?? '';
  if (status === 'close') return styles.cellClose ?? '';
  return styles.cellMiss ?? '';
}

function formatArrow(direction: NumericDirection): string {
  if (direction === 'up') return '↑';
  if (direction === 'down') return '↓';
  return '';
}

function directionAriaLabel(direction: NumericDirection): string {
  if (direction === 'up') return '，目标更高';
  if (direction === 'down') return '，目标更低';
  return '';
}

function statusAriaLabel(status: CellStatus): string {
  if (status === 'exact') return '一致';
  if (status === 'close') return '接近';
  return '不符';
}

export function GuessTable({
  rows,
  outcome,
  targetSummary,
  maxGuesses,
}: GuessTableProps) {
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const bottomSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (rows.length === 0 && !targetSummary) {
      return;
    }
    bottomSentinelRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
    });
  }, [rows.length, targetSummary]);

  const showRevealRow = targetSummary !== null && outcome !== 'won';

  return (
    <section
      className={styles.section}
      aria-label="选手属性对照盘面"
      ref={scrollWrapRef}
    >
      <div className={styles.tableInner}>
        <div className={styles.headerRow} role="row">
          <div className={`${styles.headerCell} ${styles.stickyCol}`} role="columnheader">
            昵称
          </div>
          <div className={styles.headerCell} role="columnheader">
            队伍
          </div>
          <div className={styles.headerCell} role="columnheader">
            <span className={styles.labelFull}>国家或地区</span>
            <span className={styles.labelShort}>地区</span>
          </div>
          <div className={styles.headerCell} role="columnheader">
            年龄
          </div>
          <div className={styles.headerCell} role="columnheader">
            位置
          </div>
          <div className={styles.headerCell} role="columnheader">
            <span className={styles.labelFull}>Major 冠军</span>
            <span className={styles.labelShort}>冠</span>
          </div>
          <div className={styles.headerCell} role="columnheader">
            <span className={styles.labelFull}>Major 次数</span>
            <span className={styles.labelShort}>届</span>
          </div>
          <div className={styles.headerCell} role="columnheader">
            状态
          </div>
        </div>

        {rows.length === 0 && !showRevealRow ? (
          <div className={styles.emptyState}>
            <p className={styles.emptyTitle}>猜出一位 CS 职业选手或教练</p>
            <p className={styles.emptySubtitle}>
              共 {maxGuesses} 次机会，每次提交后会逐项给出线索
            </p>
            <div className={styles.legendGrid} aria-label="线索图例">
              <div className={styles.legendItem}>
                <span className={`${styles.legendSwatch} ${styles.cellExact}`}>一致</span>
                <span className={styles.legendDesc}>完全匹配</span>
              </div>
              <div className={styles.legendItem}>
                <span className={`${styles.legendSwatch} ${styles.cellClose}`}>接近</span>
                <span className={styles.legendDesc}>曾效力 / 同赛区 / 差值内</span>
              </div>
              <div className={styles.legendItem}>
                <span className={`${styles.legendSwatch} ${styles.cellMiss}`}>↑ ↓</span>
                <span className={styles.legendDesc}>不符，箭头提示目标高低</span>
              </div>
            </div>
          </div>
        ) : (
          <div className={styles.bodyRows} role="rowgroup">
            {rows.map((row, idx) => {
              const isWinningRow = outcome === 'won' && row.isCorrect;
              return (
                <div
                  key={row.playerId}
                  className={`${styles.dataRow} ${isWinningRow ? styles.winningRow : ''}`}
                  role="row"
                  aria-label={`第 ${idx + 1} 次猜测 ${row.nickname.value}`}
                >
                  <div
                    className={`${styles.cell} ${styles.nicknameCell} ${styles.stickyCol} ${statusClass(row.nickname.status)}`}
                    role="cell"
                    aria-label={`昵称 ${row.nickname.value}，${statusAriaLabel(row.nickname.status)}`}
                  >
                    <span className={styles.cellText}>{row.nickname.value}</span>
                  </div>

                  <div
                    className={`${styles.cell} ${statusClass(row.team.status)}`}
                    role="cell"
                    title={row.team.value}
                    aria-label={`队伍 ${row.team.value}，${statusAriaLabel(row.team.status)}`}
                  >
                    <span className={`${styles.cellText} ${styles.labelFull}`}>
                      {row.team.value}
                    </span>
                    <span className={`${styles.cellText} ${styles.labelShort}`}>
                      {row.team.shortValue}
                    </span>
                  </div>

                  <div
                    className={`${styles.cell} ${statusClass(row.country.status)}`}
                    role="cell"
                    title={`${row.country.value}（${REGION_LABELS[row.country.region]}）`}
                    aria-label={`国家或地区 ${row.country.value}，${REGION_LABELS[row.country.region]}，${statusAriaLabel(row.country.status)}`}
                  >
                    <span className={`${styles.cellText} ${styles.labelFull}`}>
                      {row.country.value}
                    </span>
                    <span className={`${styles.cellText} ${styles.labelShort}`}>
                      {row.country.shortValue}
                    </span>
                  </div>

                  <div
                    className={`${styles.cell} ${styles.numericCell} ${statusClass(row.age.status)}`}
                    role="cell"
                    aria-label={`年龄 ${row.age.value} 岁，${statusAriaLabel(row.age.status)}${directionAriaLabel(row.age.direction)}`}
                  >
                    <span>{row.age.value}</span>
                    {row.age.direction && (
                      <span className={styles.arrow} aria-hidden="true">
                        {formatArrow(row.age.direction)}
                      </span>
                    )}
                  </div>

                  <div
                    className={`${styles.cell} ${statusClass(row.role.status)}`}
                    role="cell"
                    aria-label={`位置 ${row.role.value}，${statusAriaLabel(row.role.status)}`}
                  >
                    <span className={styles.cellText}>{row.role.value}</span>
                  </div>

                  <div
                    className={`${styles.cell} ${styles.numericCell} ${statusClass(row.majorChampionships.status)}`}
                    role="cell"
                    aria-label={`Major 冠军 ${row.majorChampionships.value} 次，${statusAriaLabel(row.majorChampionships.status)}${directionAriaLabel(row.majorChampionships.direction)}`}
                  >
                    <span>{row.majorChampionships.value}</span>
                    {row.majorChampionships.direction && (
                      <span className={styles.arrow} aria-hidden="true">
                        {formatArrow(row.majorChampionships.direction)}
                      </span>
                    )}
                  </div>

                  <div
                    className={`${styles.cell} ${styles.numericCell} ${statusClass(row.majorAppearances.status)}`}
                    role="cell"
                    aria-label={`Major 次数 ${row.majorAppearances.value} 次，${statusAriaLabel(row.majorAppearances.status)}${directionAriaLabel(row.majorAppearances.direction)}`}
                  >
                    <span>{row.majorAppearances.value}</span>
                    {row.majorAppearances.direction && (
                      <span className={styles.arrow} aria-hidden="true">
                        {formatArrow(row.majorAppearances.direction)}
                      </span>
                    )}
                  </div>

                  <div
                    className={`${styles.cell} ${statusClass(row.status.status)}`}
                    role="cell"
                    aria-label={`状态 ${row.status.value}，${statusAriaLabel(row.status.status)}`}
                  >
                    <span className={styles.cellText}>{row.status.value}</span>
                  </div>
                </div>
              );
            })}

            {showRevealRow && targetSummary && (
              <div className={styles.revealBlock} aria-label="正确答案行">
                <div className={styles.revealTag}>正确答案</div>
                <div className={styles.dataRow} role="row">
                  <div
                    className={`${styles.cell} ${styles.nicknameCell} ${styles.stickyCol} ${styles.cellReveal}`}
                    role="cell"
                  >
                    <span className={styles.cellText}>{targetSummary.nickname}</span>
                  </div>
                  <div
                    className={`${styles.cell} ${styles.cellReveal}`}
                    role="cell"
                    title={targetSummary.teamName}
                  >
                    <span className={`${styles.cellText} ${styles.labelFull}`}>
                      {targetSummary.teamName}
                    </span>
                    <span className={`${styles.cellText} ${styles.labelShort}`}>
                      {targetSummary.teamShortName}
                    </span>
                  </div>
                  <div
                    className={`${styles.cell} ${styles.cellReveal}`}
                    role="cell"
                    title={`${targetSummary.countryName}（${REGION_LABELS[targetSummary.region]}）`}
                  >
                    <span className={`${styles.cellText} ${styles.labelFull}`}>
                      {targetSummary.countryName}
                    </span>
                    <span className={`${styles.cellText} ${styles.labelShort}`}>
                      {targetSummary.countryShortName}
                    </span>
                  </div>
                  <div className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`} role="cell">
                    {targetSummary.age}
                  </div>
                  <div className={`${styles.cell} ${styles.cellReveal}`} role="cell">
                    {targetSummary.role}
                  </div>
                  <div className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`} role="cell">
                    {targetSummary.majorChampionships}
                  </div>
                  <div className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`} role="cell">
                    {targetSummary.majorAppearances}
                  </div>
                  <div className={`${styles.cell} ${styles.cellReveal}`} role="cell">
                    {targetSummary.statusLabel}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <div ref={bottomSentinelRef} className={styles.sentinel} aria-hidden="true" />
      </div>
    </section>
  );
}
