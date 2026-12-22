import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  searchCandidates,
  type CandidateOption,
  type RoundOutcome,
} from '../engine';
import type { Player } from '../schema';
import styles from './SearchBar.module.css';

interface SearchBarProps {
  readonly pool: readonly Player[];
  readonly guessedIds: ReadonlySet<string>;
  readonly labels: ReadonlyMap<string, string>;
  readonly outcome: RoundOutcome;
  readonly viewportHeight: number;
  readonly onSubmitGuess: (playerId: string) => void;
  readonly onRevealAnswer: () => void;
  readonly onRestart: () => void;
  readonly onOpenSettlement: () => void;
}

const CONFIRM_TIMEOUT_MS = 3500;
const INVALID_SHAKE_MS = 300;

export function SearchBar({
  pool,
  guessedIds,
  labels,
  outcome,
  viewportHeight,
  onSubmitGuess,
  onRevealAnswer,
  onRestart,
  onOpenSettlement,
}: SearchBarProps) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [invalidMessage, setInvalidMessage] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [confirmingReveal, setConfirmingReveal] = useState(false);

  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const candidates = useMemo<readonly CandidateOption[]>(
    () => searchCandidates(query, pool, guessedIds, labels),
    [query, pool, guessedIds, labels],
  );

  // Reset active highlight when candidate results change
  useEffect(() => {
    setActiveIndex(0);
  }, [candidates]);

  // Reset inline confirm & input state when round outcome changes
  useEffect(() => {
    if (outcome !== 'playing') {
      setQuery('');
      setIsOpen(false);
      setInvalidMessage(null);
      setConfirmingReveal(false);
    }
  }, [outcome]);

  // Auto-expire two-step reveal confirmation
  useEffect(() => {
    if (!confirmingReveal) return;
    const timer = window.setTimeout(() => {
      setConfirmingReveal(false);
    }, CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [confirmingReveal]);

  // Close dropdown on outside pointer down
  useEffect(() => {
    const handlePointerDown = (event: PointerEvent): void => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, []);

  const triggerInvalidFeedback = (message: string): void => {
    setInvalidMessage(message);
    setShaking(false);
    window.requestAnimationFrame(() => {
      setShaking(true);
    });
    window.setTimeout(() => {
      setShaking(false);
    }, INVALID_SHAKE_MS);
  };

  const selectCandidate = (option: CandidateOption): void => {
    setQuery('');
    setIsOpen(false);
    setInvalidMessage(null);
    setConfirmingReveal(false);
    onSubmitGuess(option.playerId);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') {
      setIsOpen(false);
      return;
    }

    if (event.key === 'ArrowDown') {
      if (candidates.length === 0) return;
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev + 1) % candidates.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      if (candidates.length === 0) return;
      event.preventDefault();
      setIsOpen(true);
      setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const trimmed = query.trim();
      if (!trimmed) {
        triggerInvalidFeedback('请先输入选手或教练昵称');
        return;
      }
      const picked = candidates[activeIndex] ?? candidates[0];
      if (!picked) {
        triggerInvalidFeedback('候选池中无匹配且未猜过的人员');
        return;
      }
      selectCandidate(picked);
    }
  };

  const handleRevealClick = (): void => {
    if (!confirmingReveal) {
      setConfirmingReveal(true);
      return;
    }
    setConfirmingReveal(false);
    onRevealAnswer();
  };

  if (outcome !== 'playing') {
    const summaryText =
      outcome === 'won'
        ? '本局已猜中'
        : outcome === 'revealed'
          ? '已查看答案'
          : '次数已用完';

    return (
      <div className={styles.finishedBar}>
        <span className={styles.finishedLabel}>{summaryText}</span>
        <div className={styles.finishedActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onOpenSettlement}
          >
            查看结算
          </button>
          <button
            type="button"
            className={styles.primaryButton}
            onClick={onRestart}
          >
            再来一局
          </button>
        </div>
      </div>
    );
  }

  const trimmedQuery = query.trim();
  const showDropdown = isOpen && trimmedQuery.length > 0;
  const dropdownMaxHeight = Math.min(260, Math.max(128, viewportHeight - 230));
  const activeOptionId =
    showDropdown && candidates[activeIndex]
      ? `${listboxId}-opt-${candidates[activeIndex].playerId}`
      : undefined;

  return (
    <div className={styles.root} ref={containerRef}>
      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="候选人员列表"
          className={styles.dropdown}
          style={{ maxHeight: `${dropdownMaxHeight}px` }}
        >
          {candidates.length === 0 ? (
            <div className={styles.emptyOption} role="status">
              候选池中无匹配人员（或本局已猜过）
            </div>
          ) : (
            candidates.slice(0, 40).map((option, idx) => {
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={option.playerId}
                  id={`${listboxId}-opt-${option.playerId}`}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  className={`${styles.option} ${isHighlighted ? styles.optionActive : ''}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onMouseDown={(event) => {
                    // Keep input focus cleanly handled on mobile tap before blur
                    event.preventDefault();
                  }}
                  onClick={() => selectCandidate(option)}
                >
                  <span className={styles.optionLabel}>{option.displayLabel}</span>
                  <span className={styles.optionHint}>点击提交</span>
                </button>
              );
            })
          )}
        </div>
      )}

      {invalidMessage && (
        <p className={styles.invalidHint} role="status" aria-live="polite">
          {invalidMessage}
        </p>
      )}

      <div className={styles.inputRow}>
        <div
          className={`${styles.inputWrap} ${shaking ? styles.shaking : ''} ${invalidMessage ? styles.inputInvalid : ''}`}
        >
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIsOpen(true);
              if (invalidMessage) {
                setInvalidMessage(null);
              }
            }}
            onFocus={() => {
              if (query.trim().length > 0) {
                setIsOpen(true);
              }
            }}
            onKeyDown={handleKeyDown}
            className={styles.input}
            placeholder="输入选手或教练昵称（点选即提交）"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            role="combobox"
            aria-label="搜索候选选手或教练"
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
          />
        </div>

        <button
          type="button"
          className={`${styles.revealButton} ${confirmingReveal ? styles.revealConfirming : ''}`}
          onClick={handleRevealClick}
          aria-live="polite"
        >
          {confirmingReveal ? '确认看答案？' : '查看答案'}
        </button>
      </div>
    </div>
  );
}
