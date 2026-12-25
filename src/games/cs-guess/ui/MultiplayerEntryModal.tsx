import { useEffect, useRef, useState } from 'react';
import {
  NICKNAME_MAX_LENGTH,
  ROOM_CODE_LENGTH,
  normalizeRoomCode,
  sanitizeNickname,
} from '../../../multiplayer';
import {
  createRoomApi,
  joinRoomApi,
  readSavedNickname,
  saveNickname,
  saveRoomSession,
} from '../../../multiplayer/client';
import { formatLocalDate } from '../engine';
import {
  CS_GUESS_MP_GAME_ID,
  DEFAULT_CS_GUESS_MP_SETTINGS,
  type CsGuessRoundDurationSec,
  type CsGuessRoundsTotal,
} from '../multiplayer';
import { IconClose } from './Icons';
import modalStyles from './Modals.module.css';
import mpStyles from './MultiplayerRoom.module.css';

interface MultiplayerEntryModalProps {
  readonly onClose: () => void;
  readonly onEnterRoom: (roomCode: string) => void;
}

const DURATION_OPTIONS: readonly CsGuessRoundDurationSec[] = [90, 120];
const ROUNDS_OPTIONS: readonly CsGuessRoundsTotal[] = [3, 5, 7];

export function MultiplayerEntryModal({
  onClose,
  onEnterRoom,
}: MultiplayerEntryModalProps) {
  const [tab, setTab] = useState<'create' | 'join'>('create');
  const [nickname, setNickname] = useState<string>(() => readSavedNickname() ?? '');
  const [roundDurationSec, setRoundDurationSec] = useState<CsGuessRoundDurationSec>(
    DEFAULT_CS_GUESS_MP_SETTINGS.roundDurationSec,
  );
  const [roundsTotal, setRoundsTotal] = useState<CsGuessRoundsTotal>(
    DEFAULT_CS_GUESS_MP_SETTINGS.roundsTotal,
  );
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cardRef = useRef<HTMLDivElement | null>(null);
  const pointerDownOnScrimRef = useRef(false);

  useEffect(() => {
    cardRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCreate = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    const cleanedName = sanitizeNickname(nickname);
    if (cleanedName) {
      saveNickname(cleanedName);
    }
    try {
      const res = await createRoomApi({
        gameId: CS_GUESS_MP_GAME_ID,
        nickname: cleanedName ?? undefined,
        settings: { roundDurationSec, roundsTotal },
        startDate: formatLocalDate(new Date()),
      });
      if (!res.ok) {
        setErrorMessage(res.message);
        return;
      }
      saveRoomSession(res.data.roomCode, {
        playerId: res.data.playerId,
        seatToken: res.data.seatToken,
        savedAt: Date.now(),
      });
      onEnterRoom(res.data.roomCode);
    } catch {
      setErrorMessage('网络异常，暂时无法创建房间。');
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async () => {
    if (submitting) return;
    const normalized = normalizeRoomCode(roomCodeInput);
    if (!normalized) {
      setErrorMessage(`请输入 ${ROOM_CODE_LENGTH} 位房间码`);
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    const cleanedName = sanitizeNickname(nickname);
    if (cleanedName) {
      saveNickname(cleanedName);
    }
    try {
      const res = await joinRoomApi(normalized, {
        nickname: cleanedName ?? undefined,
      });
      if (!res.ok) {
        setErrorMessage(res.message);
        return;
      }
      saveRoomSession(res.data.roomCode, {
        playerId: res.data.playerId,
        seatToken: res.data.seatToken,
        savedAt: Date.now(),
      });
      onEnterRoom(res.data.roomCode);
    } catch {
      setErrorMessage('网络异常，暂时无法加入房间。');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={modalStyles.scrim}
      role="presentation"
      onPointerDown={(e) => {
        pointerDownOnScrimRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pointerDownOnScrimRef.current && e.target === e.currentTarget) {
          onClose();
        }
        pointerDownOnScrimRef.current = false;
      }}
    >
      <div
        ref={cardRef}
        className={modalStyles.card}
        role="dialog"
        aria-modal="true"
        aria-label="联机房间"
        tabIndex={-1}
      >
        <div className={modalStyles.cardHeader}>
          <h2 className={modalStyles.cardTitle}>联机房间</h2>
          <button
            type="button"
            className={modalStyles.closeButton}
            onClick={onClose}
            aria-label="关闭"
          >
            <IconClose />
          </button>
        </div>

        <div className={modalStyles.cardBody}>
          <div className={mpStyles.formStack}>
            <div className={mpStyles.segmentedControl} role="tablist" aria-label="选择联机方式">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'create'}
                className={`${mpStyles.segmentOption} ${tab === 'create' ? mpStyles.segmentOptionActive : ''}`}
                onClick={() => {
                  setTab('create');
                  setErrorMessage(null);
                }}
              >
                创建房间
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'join'}
                className={`${mpStyles.segmentOption} ${tab === 'join' ? mpStyles.segmentOptionActive : ''}`}
                onClick={() => {
                  setTab('join');
                  setErrorMessage(null);
                }}
              >
                加入房间
              </button>
            </div>

            <label className={mpStyles.fieldGroup}>
              <span className={mpStyles.fieldLabel}>昵称</span>
              <input
                type="text"
                className={mpStyles.textInput}
                maxLength={NICKNAME_MAX_LENGTH}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="friberg"
                autoComplete="nickname"
              />
            </label>

            {tab === 'create' ? (
              <>
                <div className={mpStyles.fieldGroup}>
                  <span className={mpStyles.fieldLabel}>每局时长</span>
                  <div className={mpStyles.optionPills} role="group" aria-label="每局时长">
                    {DURATION_OPTIONS.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={roundDurationSec === sec}
                        className={`${mpStyles.pillButton} ${roundDurationSec === sec ? mpStyles.pillButtonActive : ''}`}
                        onClick={() => setRoundDurationSec(sec)}
                      >
                        {sec} 秒
                      </button>
                    ))}
                  </div>
                </div>

                <div className={mpStyles.fieldGroup}>
                  <span className={mpStyles.fieldLabel}>每轮局数</span>
                  <div className={mpStyles.optionPills} role="group" aria-label="每轮局数">
                    {ROUNDS_OPTIONS.map((count) => (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={roundsTotal === count}
                        className={`${mpStyles.pillButton} ${roundsTotal === count ? mpStyles.pillButtonActive : ''}`}
                        onClick={() => setRoundsTotal(count)}
                      >
                        {count} 局
                      </button>
                    ))}
                  </div>
                </div>

                {errorMessage && (
                  <p className={mpStyles.inlineError} role="alert">
                    {errorMessage}
                  </p>
                )}

                <div className={mpStyles.formSubmit}>
                  <button
                    type="button"
                    className={modalStyles.primaryButton}
                    disabled={submitting}
                    onClick={() => void handleCreate()}
                  >
                    {submitting ? '正在创建...' : '创建房间'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <label className={mpStyles.fieldGroup}>
                  <span className={mpStyles.fieldLabel}>房间码</span>
                  <input
                    type="text"
                    className={`${mpStyles.textInput} ${mpStyles.codeInput}`}
                    maxLength={8}
                    value={roomCodeInput}
                    onChange={(e) => {
                      setRoomCodeInput(e.target.value.toUpperCase());
                      setErrorMessage(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleJoin();
                      }
                    }}
                    placeholder="5 位房间码"
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                </label>

                {errorMessage && (
                  <p className={mpStyles.inlineError} role="alert">
                    {errorMessage}
                  </p>
                )}

                <div className={mpStyles.formSubmit}>
                  <button
                    type="button"
                    className={modalStyles.primaryButton}
                    disabled={submitting}
                    onClick={() => void handleJoin()}
                  >
                    {submitting ? '正在加入...' : '加入房间'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
