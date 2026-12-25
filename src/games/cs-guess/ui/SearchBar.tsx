import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import {
  findHighlightRange,
  normalizeSearchText,
  searchCandidates,
  type CandidateOption,
  type RoundOutcome,
} from '../engine';
import type { Player } from '../schema';
import { IconSearch } from './Icons';
import styles from './SearchBar.module.css';

interface SearchBarProps {
  readonly pool: readonly Player[];
  readonly guessedIds: ReadonlySet<string>;
  readonly labels: ReadonlyMap<string, string>;
  readonly outcome: RoundOutcome;
  readonly guessCount: number;
  readonly maxGuesses: number;
  readonly viewportHeight: number;
  readonly cancelRevealSignal: number;
  readonly onRevealConfirmChange: (confirming: boolean) => void;
  readonly onSubmitGuess: (playerId: string) => void;
  readonly onRevealAnswer: () => void;
  readonly onRestart: () => void;
  readonly onOpenSettlement: () => void;
  readonly revealButtonLabel?: string;
  readonly revealConfirmHint?: string;
  readonly disabled?: boolean;
  readonly externalNotice?: string | null;
  readonly hideFinishedBar?: boolean;
}

const CONFIRM_TIMEOUT_MS = 3500;
const INVALID_SHAKE_MS = 300;
const MAX_VISIBLE_OPTIONS = 40;

function renderHighlightedLabel(label: string, rawQuery: string): ReactNode {
  const range = findHighlightRange(label, rawQuery);
  if (!range) {
    return label;
  }
  return (
    <>
      {label.slice(0, range.start)}
      <strong className={styles.matchMark}>{label.slice(range.start, range.end)}</strong>
      {label.slice(range.end)}
    </>
  );
}

export function SearchBar({
  pool,
  guessedIds,
  labels,
  outcome,
  guessCount,
  maxGuesses,
  viewportHeight,
  cancelRevealSignal,
  onRevealConfirmChange,
  onSubmitGuess,
  onRevealAnswer,
  onRestart,
  onOpenSettlement,
  revealButtonLabel = '看答案',
  revealConfirmHint = '再点一次揭晓答案，本局算输',
  disabled = false,
  externalNotice = null,
  hideFinishedBar = false,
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
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const shakeRafRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const composingRef = useRef(false);
  const compositionEndAtRef = useRef(Number.NEGATIVE_INFINITY);

  const candidates = useMemo<readonly CandidateOption[]>(
    () => searchCandidates(query, pool, guessedIds, labels),
    [query, pool, guessedIds, labels],
  );
  const visibleCandidates = useMemo(
    () => candidates.slice(0, MAX_VISIBLE_OPTIONS),
    [candidates],
  );
  const hiddenCount = Math.max(0, candidates.length - visibleCandidates.length);

  // Detect if the user typed an already-guessed player so we give an exact message.
  const matchedGuessedPlayer = useMemo(() => {
    const norm = normalizeSearchText(query);
    if (!norm || visibleCandidates.length > 0) return null;
    const compact = norm.replace(/\s+/g, '');
    return (
      pool.find((player) => {
        if (!guessedIds.has(player.id)) return false;
        const pNorm = normalizeSearchText(player.nickname);
        const pCompact = pNorm.replace(/\s+/g, '');
        return pNorm.includes(norm) || pCompact.includes(compact);
      }) ?? null
    );
  }, [query, visibleCandidates.length, pool, guessedIds]);

  useEffect(() => {
    setActiveIndex(0);
  }, [visibleCandidates]);

  useEffect(() => {
    if (outcome !== 'playing') {
      setQuery('');
      setIsOpen(false);
      setInvalidMessage(null);
      setConfirmingReveal(false);
    }
  }, [outcome]);

  useEffect(() => {
    if (cancelRevealSignal > 0) {
      setConfirmingReveal(false);
    }
  }, [cancelRevealSignal]);

  useEffect(() => {
    onRevealConfirmChange(confirmingReveal);
  }, [confirmingReveal, onRevealConfirmChange]);

  useEffect(() => {
    if (!confirmingReveal) return;
    const timer = window.setTimeout(() => {
      setConfirmingReveal(false);
    }, CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [confirmingReveal]);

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

  useEffect(() => {
    return () => {
      if (shakeRafRef.current !== null) {
        window.cancelAnimationFrame(shakeRafRef.current);
      }
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  const triggerInvalidFeedback = (message: string): void => {
    if (shakeRafRef.current !== null) {
      window.cancelAnimationFrame(shakeRafRef.current);
    }
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    setInvalidMessage(message);
    setShaking(false);
    shakeRafRef.current = window.requestAnimationFrame(() => {
      setShaking(true);
      shakeRafRef.current = null;
    });
    shakeTimerRef.current = window.setTimeout(() => {
      setShaking(false);
      shakeTimerRef.current = null;
    }, INVALID_SHAKE_MS);
  };

  const selectCandidate = (option: CandidateOption): void => {
    if (disabled) return;
    setQuery('');
    setIsOpen(false);
    setInvalidMessage(null);
    setConfirmingReveal(false);
    onSubmitGuess(option.playerId);
  };

  const moveHighlight = (delta: number): void => {
    if (visibleCandidates.length === 0) return;
    setIsOpen(true);
    setActiveIndex((prev) => {
      const next = (prev + delta + visibleCandidates.length) % visibleCandidates.length;
      window.requestAnimationFrame(() => {
        optionRefs.current[next]?.scrollIntoView({ block: 'nearest' });
      });
      return next;
    });
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // Do not hijack Enter while an IME (e.g. Chinese Pinyin) is composing,
    // including Safari/WebKit where compositionend fires immediately before keydown(Enter).
    if (
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      composingRef.current ||
      (event.key === 'Enter' && performance.now() - compositionEndAtRef.current < 80)
    ) {
      return;
    }

    if (event.key === 'Escape' || event.key === 'Tab') {
      setIsOpen(false);
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveHighlight(1);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveHighlight(-1);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      const trimmed = query.trim();
      if (!trimmed) {
        triggerInvalidFeedback('先输入一个昵称');
        return;
      }
      if (!isOpen) {
        setIsOpen(true);
        return;
      }
      const picked = visibleCandidates[activeIndex] ?? visibleCandidates[0];
      if (!picked) {
        if (matchedGuessedPlayer) {
          triggerInvalidFeedback(`本局已经猜过 ${matchedGuessedPlayer.nickname}`);
        } else {
          triggerInvalidFeedback(`名录里没有「${trimmed}」`);
        }
        return;
      }
      selectCandidate(picked);
    }
  };

  const handleRevealClick = (): void => {
    if (disabled) return;
    if (!confirmingReveal) {
      setConfirmingReveal(true);
      return;
    }
    setConfirmingReveal(false);
    onRevealAnswer();
  };

  if (outcome !== 'playing') {
    if (hideFinishedBar) {
      return null;
    }
    const summaryText =
      outcome === 'won'
        ? `第 ${guessCount} 次猜中`
        : outcome === 'revealed'
          ? '已揭晓答案'
          : `${maxGuesses} 次已用完`;

    return (
      <div className={styles.finishedBar}>
        <span className={styles.finishedLabel}>{summaryText}</span>
        <div className={styles.finishedActions}>
          <button
            type="button"
            className={styles.secondaryButton}
            onClick={onOpenSettlement}
          >
            查看结果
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
  // Keep upward dropdown within visible viewport without clipping rank-0 results on short screens.
  const dropdownMaxHeight = Math.min(260, Math.max(96, viewportHeight - 190));
  const activeOption = visibleCandidates[activeIndex];
  const activeOptionId =
    showDropdown && activeOption
      ? `${listboxId}-opt-${activeOption.playerId}`
      : undefined;

  return (
    <div
      className={styles.root}
      ref={containerRef}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !containerRef.current?.contains(next)) {
          setIsOpen(false);
        }
      }}
    >
      {showDropdown && (
        <div
          id={listboxId}
          role="listbox"
          aria-label="候选人员列表"
          className={styles.dropdown}
          style={{ maxHeight: `${dropdownMaxHeight}px` }}
        >
          {visibleCandidates.length === 0 ? (
            <div className={styles.emptyOption} role="status">
              {matchedGuessedPlayer
                ? `本局已经猜过 ${matchedGuessedPlayer.nickname}`
                : `名录里没有「${trimmedQuery}」`}
            </div>
          ) : (
            <>
              {visibleCandidates.map((option, idx) => {
                const isHighlighted = idx === activeIndex;
                return (
                  <button
                    key={option.playerId}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    id={`${listboxId}-opt-${option.playerId}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={isHighlighted}
                    className={`${styles.option} ${isHighlighted ? styles.optionActive : ''}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(event) => {
                      event.preventDefault();
                    }}
                    onClick={() => selectCandidate(option)}
                  >
                    <span className={styles.optionLabel}>
                      {renderHighlightedLabel(option.displayLabel, query)}
                    </span>
                    {isHighlighted && (
                      <span className={styles.optionEnter} aria-hidden="true">
                        ↵
                      </span>
                    )}
                  </button>
                );
              })}
              {hiddenCount > 0 && (
                <div className={styles.truncatedNote}>
                  还有 {hiddenCount} 位匹配，继续输入可缩小范围
                </div>
              )}
            </>
          )}
        </div>
      )}

      {confirmingReveal && (
        <p className={styles.confirmHint} role="status" aria-live="polite">
          {revealConfirmHint}
        </p>
      )}

      {!confirmingReveal && (externalNotice || invalidMessage) && (
        <p className={styles.invalidHint} role="status" aria-live="polite">
          {externalNotice || invalidMessage}
        </p>
      )}

      <div className={styles.inputRow}>
        <div
          className={`${styles.inputWrap} ${shaking ? styles.shaking : ''} ${invalidMessage ? styles.inputInvalid : ''}`}
        >
          <IconSearch className={styles.searchIcon} />
          <input
            ref={inputRef}
            type="search"
            disabled={disabled}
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
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
              compositionEndAtRef.current = performance.now();
            }}
            onKeyDown={handleKeyDown}
            className={styles.input}
            placeholder="输入选手或教练昵称"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            role="combobox"
            aria-label="输入选手或教练昵称"
            aria-autocomplete="list"
            aria-expanded={showDropdown}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
          />
        </div>

        <button
          type="button"
          disabled={disabled}
          className={`${styles.revealButton} ${confirmingReveal ? styles.revealConfirming : ''}`}
          onClick={handleRevealClick}
          aria-live="polite"
        >
          <span>{confirmingReveal ? '确认放弃？' : revealButtonLabel}</span>
          {confirmingReveal && <span className={styles.countdownBar} aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}
