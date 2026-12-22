import { useEffect, useRef, type CSSProperties } from 'react';
import { prefersReducedMotion } from '../../../styles/motion';
import {
  REGION_LABELS,
  type CellStatus,
  type GuessRow,
  type NumericDirection,
  type RoundOutcome,
  type TargetSummaryRow,
} from '../engine';
import { ClueLegend } from './ClueLegend';
import styles from './GuessTable.module.css';

interface GuessTableProps {
  readonly rows: readonly GuessRow[];
  readonly outcome: RoundOutcome;
  readonly targetSummary: TargetSummaryRow | null;
  readonly maxGuesses: number;
  readonly lastSubmittedIndex: number | null;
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
  if (direction === 'up') return '，答案更大';
  if (direction === 'down') return '，答案更小';
  return '';
}

function statusAriaLabel(status: CellStatus): string {
  if (status === 'exact') return '一致';
  if (status === 'close') return '接近';
  return '不符';
}

function colDelayStyle(colIndex: number): CSSProperties {
  return { '--col': colIndex } as CSSProperties;
}

export function GuessTable({
  rows,
  outcome,
  targetSummary,
  maxGuesses,
  lastSubmittedIndex,
}: GuessTableProps) {
  const revealSentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!targetSummary || outcome === 'won') {
      return;
    }
    revealSentinelRef.current?.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest',
    });
  }, [targetSummary, outcome]);

  const showRevealRow = targetSummary !== null && outcome !== 'won';
  const showInlineLegend = rows.length === 0 && outcome === 'playing';
  const slotIndices = Array.from({ length: maxGuesses }, (_, i) => i);

  return (
    <section className={styles.section} aria-label="选手属性对照盘面">
      <div className={styles.tableInner} role="table" aria-label="8 列线索表">
        <div className={styles.headerRow} role="row">
          <div
            className={`${styles.headerCell} ${styles.headerNickname} ${styles.stickyCol}`}
            role="columnheader"
          >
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
            <span className={styles.labelFull}>Major 夺冠</span>
            <span className={styles.labelShort}>夺冠</span>
          </div>
          <div className={styles.headerCell} role="columnheader">
            <span className={styles.labelFull}>Major 参赛</span>
            <span className={styles.labelShort}>参赛</span>
          </div>
          <div className={styles.headerCell} role="columnheader">
            状态
          </div>
        </div>

        <div className={styles.bodyRows} role="rowgroup">
          {slotIndices.map((slotIdx) => {
            const row = rows[slotIdx];
            if (!row) {
              const isNextSlot = outcome === 'playing' && slotIdx === rows.length;
              const isFirstEmptyInvite = rows.length === 0 && slotIdx === 0;
              return (
                <div
                  key={`empty-slot-${slotIdx}`}
                  className={`${styles.emptySlotRow} ${isNextSlot ? styles.emptySlotActive : ''}`}
                  role="row"
                  aria-label={`第 ${slotIdx + 1} 次猜测空位`}
                >
                  <span className={styles.slotIndex} aria-hidden="true">
                    {slotIdx + 1}
                  </span>
                  {isFirstEmptyInvite && (
                    <span className={styles.slotInvite}>
                      在下方输入选手或教练昵称，开始第 1 次猜测
                    </span>
                  )}
                </div>
              );
            }

            const isWinningRow = outcome === 'won' && row.isCorrect;
            const isFreshRow = slotIdx === lastSubmittedIndex;
            const rowClasses = [
              styles.dataRow,
              isWinningRow ? styles.winningRow : '',
              isFreshRow ? styles.freshRow : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={row.playerId}
                className={rowClasses}
                role="row"
                aria-label={`第 ${slotIdx + 1} 次猜测 ${row.nickname.value}`}
              >
                <div
                  className={`${styles.cell} ${styles.stickyCol} ${
                    row.isCorrect
                      ? `${styles.nicknameCellWin} ${styles.cellExact}`
                      : styles.nicknameLabel
                  }`}
                  style={isFreshRow ? colDelayStyle(0) : undefined}
                  role="cell"
                  title={row.nickname.value}
                  aria-label={`昵称 ${row.nickname.value}，${statusAriaLabel(row.nickname.status)}`}
                >
                  <span className={styles.nicknameText}>{row.nickname.value}</span>
                </div>

                <div
                  className={`${styles.cell} ${styles.teamCell} ${statusClass(row.team.status)}`}
                  style={isFreshRow ? colDelayStyle(1) : undefined}
                  role="cell"
                  title={row.team.value}
                  aria-label={`队伍 ${row.team.value}，${statusAriaLabel(row.team.status)}`}
                >
                  <span className={`${styles.ellipsisText} ${styles.labelFull}`}>
                    {row.team.value}
                  </span>
                  <span className={`${styles.ellipsisText} ${styles.labelShort}`}>
                    {row.team.shortValue}
                  </span>
                </div>

                <div
                  className={`${styles.cell} ${statusClass(row.country.status)}`}
                  style={isFreshRow ? colDelayStyle(2) : undefined}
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
                  style={isFreshRow ? colDelayStyle(3) : undefined}
                  role="cell"
                  aria-label={`年龄 ${row.age.value} 岁，${statusAriaLabel(row.age.status)}${directionAriaLabel(row.age.direction)}`}
                >
                  <span className={styles.numDigits}>{row.age.value}</span>
                  <span
                    className={`${styles.arrowSlot} ${!row.age.direction ? styles.arrowHidden : ''}`}
                    aria-hidden="true"
                  >
                    {formatArrow(row.age.direction) || '↑'}
                  </span>
                </div>

                <div
                  className={`${styles.cell} ${statusClass(row.role.status)}`}
                  style={isFreshRow ? colDelayStyle(4) : undefined}
                  role="cell"
                  aria-label={`位置 ${row.role.value}，${statusAriaLabel(row.role.status)}`}
                >
                  <span className={styles.cellText}>{row.role.value}</span>
                </div>

                <div
                  className={`${styles.cell} ${styles.numericCell} ${statusClass(row.majorChampionships.status)}`}
                  style={isFreshRow ? colDelayStyle(5) : undefined}
                  role="cell"
                  aria-label={`Major 夺冠 ${row.majorChampionships.value} 次，${statusAriaLabel(row.majorChampionships.status)}${directionAriaLabel(row.majorChampionships.direction)}`}
                >
                  <span className={styles.numDigits}>{row.majorChampionships.value}</span>
                  <span
                    className={`${styles.arrowSlot} ${!row.majorChampionships.direction ? styles.arrowHidden : ''}`}
                    aria-hidden="true"
                  >
                    {formatArrow(row.majorChampionships.direction) || '↑'}
                  </span>
                </div>

                <div
                  className={`${styles.cell} ${styles.numericCell} ${statusClass(row.majorAppearances.status)}`}
                  style={isFreshRow ? colDelayStyle(6) : undefined}
                  role="cell"
                  aria-label={`Major 参赛 ${row.majorAppearances.value} 届，${statusAriaLabel(row.majorAppearances.status)}${directionAriaLabel(row.majorAppearances.direction)}`}
                >
                  <span className={styles.numDigits}>{row.majorAppearances.value}</span>
                  <span
                    className={`${styles.arrowSlot} ${!row.majorAppearances.direction ? styles.arrowHidden : ''}`}
                    aria-hidden="true"
                  >
                    {formatArrow(row.majorAppearances.direction) || '↑'}
                  </span>
                </div>

                <div
                  className={`${styles.cell} ${statusClass(row.status.status)}`}
                  style={isFreshRow ? colDelayStyle(7) : undefined}
                  role="cell"
                  aria-label={`状态 ${row.status.value}，${statusAriaLabel(row.status.status)}`}
                >
                  <span className={styles.cellText}>{row.status.value}</span>
                </div>
              </div>
            );
          })}

          {showRevealRow && targetSummary && (
            <div className={styles.revealBlock}>
              <div className={styles.revealTag}>正确答案</div>
              <div className={styles.dataRow} role="row" aria-label={`正确答案 ${targetSummary.nickname}`}>
                <div
                  className={`${styles.cell} ${styles.stickyCol} ${styles.nicknameReveal}`}
                  role="cell"
                  title={targetSummary.nickname}
                  aria-label={`正确答案昵称 ${targetSummary.nickname}`}
                >
                  <span className={styles.nicknameText}>{targetSummary.nickname}</span>
                </div>
                <div
                  className={`${styles.cell} ${styles.teamCell} ${styles.cellReveal}`}
                  role="cell"
                  title={targetSummary.teamName}
                  aria-label={`队伍 ${targetSummary.teamName}`}
                >
                  <span className={`${styles.ellipsisText} ${styles.labelFull}`}>
                    {targetSummary.teamName}
                  </span>
                  <span className={`${styles.ellipsisText} ${styles.labelShort}`}>
                    {targetSummary.teamShortName}
                  </span>
                </div>
                <div
                  className={`${styles.cell} ${styles.cellReveal}`}
                  role="cell"
                  title={`${targetSummary.countryName}（${REGION_LABELS[targetSummary.region]}）`}
                  aria-label={`国家或地区 ${targetSummary.countryName}`}
                >
                  <span className={`${styles.cellText} ${styles.labelFull}`}>
                    {targetSummary.countryName}
                  </span>
                  <span className={`${styles.cellText} ${styles.labelShort}`}>
                    {targetSummary.countryShortName}
                  </span>
                </div>
                <div
                  className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`}
                  role="cell"
                  aria-label={`年龄 ${targetSummary.age} 岁`}
                >
                  <span className={styles.numDigits}>{targetSummary.age}</span>
                  <span className={`${styles.arrowSlot} ${styles.arrowHidden}`} aria-hidden="true">
                    ↑
                  </span>
                </div>
                <div
                  className={`${styles.cell} ${styles.cellReveal}`}
                  role="cell"
                  aria-label={`位置 ${targetSummary.role}`}
                >
                  <span className={styles.cellText}>{targetSummary.role}</span>
                </div>
                <div
                  className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`}
                  role="cell"
                  aria-label={`Major 夺冠 ${targetSummary.majorChampionships} 次`}
                >
                  <span className={styles.numDigits}>{targetSummary.majorChampionships}</span>
                  <span className={`${styles.arrowSlot} ${styles.arrowHidden}`} aria-hidden="true">
                    ↑
                  </span>
                </div>
                <div
                  className={`${styles.cell} ${styles.numericCell} ${styles.cellReveal}`}
                  role="cell"
                  aria-label={`Major 参赛 ${targetSummary.majorAppearances} 届`}
                >
                  <span className={styles.numDigits}>{targetSummary.majorAppearances}</span>
                  <span className={`${styles.arrowSlot} ${styles.arrowHidden}`} aria-hidden="true">
                    ↑
                  </span>
                </div>
                <div
                  className={`${styles.cell} ${styles.cellReveal}`}
                  role="cell"
                  aria-label={`状态 ${targetSummary.statusLabel}`}
                >
                  <span className={styles.cellText}>{targetSummary.statusLabel}</span>
                </div>
              </div>
              <div ref={revealSentinelRef} className={styles.sentinel} aria-hidden="true" />
            </div>
          )}
        </div>
      </div>

      {showInlineLegend && <ClueLegend variant="compact" />}
    </section>
  );
}
