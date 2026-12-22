import styles from './ClueLegend.module.css';

interface ClueLegendProps {
  readonly variant: 'compact' | 'detailed';
}

/**
 * Single source of truth for the clue tile legend, sharing the exact
 * flush z0/z-1 materiality (zero outer shadows) used on the 8-column board.
 */
export function ClueLegend({ variant }: ClueLegendProps) {
  if (variant === 'compact') {
    return (
      <div className={styles.compactRoot} aria-label="线索图例">
        <div className={styles.compactGrid}>
          <div className={styles.compactItem}>
            <span className={`${styles.swatch} ${styles.swatchExact}`}>一致</span>
            <span className={styles.compactText}>与答案相同</span>
          </div>
          <div className={styles.compactItem}>
            <span className={`${styles.swatch} ${styles.swatchClose}`}>接近</span>
            <span className={styles.compactText}>曾效力 / 同赛区 / 差值内</span>
          </div>
          <div className={styles.compactItem}>
            <span className={`${styles.swatch} ${styles.swatchMiss}`}>不符</span>
            <span className={styles.compactText}>其余情况</span>
          </div>
          <div className={styles.compactItem}>
            <span className={`${styles.swatch} ${styles.swatchMiss} ${styles.tabular}`}>
              29↑
            </span>
            <span className={styles.compactText}>↑ 答案更大 · ↓ 更小（黄/灰均有）</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.detailedRoot} aria-label="线索含义">
      <div className={styles.detailedRow}>
        <span className={`${styles.swatch} ${styles.swatchExact}`}>一致</span>
        <span className={styles.detailedText}>
          与答案完全相同（两人均「无队伍」也算一致）。
        </span>
      </div>
      <div className={styles.detailedRow}>
        <span className={`${styles.swatch} ${styles.swatchClose}`}>接近</span>
        <ul className={styles.closeBreakdown}>
          <li>队伍：你猜的人当前所在俱乐部，答案曾正式效力过（单向判断）。</li>
          <li>地区：与答案同属 BLAST.tv 7 大赛区之一。</li>
          <li>年龄：相差 3 岁以内。</li>
          <li>Major 夺冠 / 参赛：相差 1 次以内。</li>
        </ul>
      </div>
      <div className={styles.detailedRow}>
        <span className={`${styles.swatch} ${styles.swatchMiss}`}>不符</span>
        <span className={styles.detailedText}>其余不匹配情况。</span>
      </div>
      <div className={styles.detailedRow}>
        <span className={`${styles.swatch} ${styles.swatchMiss} ${styles.tabular}`}>
          29↑
        </span>
        <span className={styles.detailedText}>
          数值未猜中时，↑ 表示答案更大，↓ 表示答案更小（黄格与灰格都会显示）。
        </span>
      </div>
    </div>
  );
}
