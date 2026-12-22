import type { GameComponentProps } from '../../registry';
import styles from './CsGuessGame.module.css';

export default function CsGuessGame({ onExit }: GameComponentProps) {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <button type="button" className={styles.backButton} onClick={onExit}>
          返回主页
        </button>
        <h1 className={styles.title}>弗一把</h1>
      </header>
      <p className={styles.hint}>游戏模块骨架已就绪。</p>
    </main>
  );
}
