import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import {
  GAME_REGISTRY,
  findGameById,
  type GameComponentProps,
  type GameRegistryEntry,
} from '../games/registry';
import { fetchRoomSummaryApi } from '../multiplayer/client';
import type { PlayroomController } from '../playroom';
import { prefersReducedMotion } from '../styles/motion';
import { getTheme } from '../styles/theme';
import styles from './App.module.css';
import { formatRoutePath, parseRoutePath, type AppRoute } from './router';

const GAME_ENTER_DISSOLVE_MS = 240;
const GAME_EXIT_DISSOLVE_MS = 220;

type GameModule = { default: ComponentType<GameComponentProps> };
type GameLayerPhase = 'hidden' | 'entering' | 'open' | 'exiting';
type PendingHomeFocusMode = 'none' | 'stage' | 'entry';

function isElementFocusVisible(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

const modulePromiseCache = new Map<string, Promise<GameModule>>();
const resolvedComponentCache = new Map<string, ComponentType<GameComponentProps>>();
const lazyComponentCache = new Map<string, LazyExoticComponent<ComponentType<GameComponentProps>>>();

function preloadGameEntry(entry: GameRegistryEntry): Promise<GameModule> {
  let promise = modulePromiseCache.get(entry.id);
  if (!promise) {
    promise = entry
      .load()
      .then((mod) => {
        resolvedComponentCache.set(entry.id, mod.default);
        return mod;
      })
      .catch((error: unknown) => {
        modulePromiseCache.delete(entry.id);
        lazyComponentCache.delete(entry.id);
        throw error;
      });
    modulePromiseCache.set(entry.id, promise);
  }
  return promise;
}

function getGameComponent(
  entry: GameRegistryEntry,
): ComponentType<GameComponentProps> {
  const resolved = resolvedComponentCache.get(entry.id);
  if (resolved) {
    return resolved;
  }
  let Component = lazyComponentCache.get(entry.id);
  if (!Component) {
    Component = lazy(() => preloadGameEntry(entry));
    lazyComponentCache.set(entry.id, Component);
  }
  return Component;
}

function scheduleIdleWork(task: () => void): () => void {
  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof win.requestIdleCallback === 'function') {
    const id = win.requestIdleCallback(task, { timeout: 800 });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(task, 180);
  return () => {
    window.clearTimeout(timer);
  };
}

interface GameErrorBoundaryProps {
  readonly gameName: string;
  readonly onRetry: () => void;
  readonly onExit: () => void;
  readonly children: ReactNode;
}

class GameErrorBoundary extends Component<GameErrorBoundaryProps, { hasError: boolean }> {
  override state = { hasError: false };

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }
    return (
      <div className={styles.playroomErrorOverlay} role="alert">
        <p className={styles.errorMessage}>「{this.props.gameName}」资源加载失败，请重试或返回主页。</p>
        <div className={styles.errorActions}>
          <button
            type="button"
            className={styles.errorRetryButton}
            onClick={() => {
              this.setState({ hasError: false });
              this.props.onRetry();
            }}
          >
            重试加载
          </button>
          <button type="button" className={styles.errorRetryButton} onClick={this.props.onExit}>
            返回主页
          </button>
        </div>
      </div>
    );
  }
}

export function App() {
  const initialRoute = useMemo(() => parseRoutePath(window.location.pathname), []);

  const [route, setRoute] = useState<AppRoute>(initialRoute);
  // Keep playroom unmounted on direct /<slug> visits so Three.js is not fetched upfront.
  const [playroomEnabled, setPlayroomEnabled] = useState<boolean>(
    initialRoute.view === 'home',
  );
  const [displayedGameId, setDisplayedGameId] = useState<string | null>(
    initialRoute.view === 'game' ? initialRoute.gameId : null,
  );
  const [gamePhase, setGamePhase] = useState<GameLayerPhase>(
    initialRoute.view === 'game' ? 'open' : 'hidden',
  );
  const [playroomHidden, setPlayroomHidden] = useState<boolean>(
    initialRoute.view !== 'home',
  );
  const [roomResolveState, setRoomResolveState] = useState<{
    readonly code: string;
    readonly status: 'loading' | 'error';
    readonly message: string;
  } | null>(
    initialRoute.view === 'room'
      ? { code: initialRoute.roomCode, status: 'loading', message: '正在查找房间...' }
      : null,
  );
  const [roomLookupSeq, setRoomLookupSeq] = useState(0);
  const [playroomLoadError, setPlayroomLoadError] = useState(false);
  const [playroomRetryKey, setPlayroomRetryKey] = useState(0);
  const [gameRetryKey, setGameRetryKey] = useState(0);

  const playroomStageRef = useRef<HTMLElement | null>(null);
  const playroomHostRef = useRef<HTMLDivElement | null>(null);
  const gameLayerRef = useRef<HTMLElement | null>(null);
  const controllerRef = useRef<PlayroomController | null>(null);
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const playroomHiddenRef = useRef<boolean>(playroomHidden);
  playroomHiddenRef.current = playroomHidden;
  const displayedGameIdRef = useRef<string | null>(displayedGameId);
  displayedGameIdRef.current = displayedGameId;
  const inFlightEnterGameIdRef = useRef<string | null>(null);
  const transitionSeqRef = useRef(0);
  const timerIdsRef = useRef<number[]>([]);
  const lastEntryIdRef = useRef<string | null>(
    initialRoute.view === 'game' ? (findGameById(initialRoute.gameId)?.entryId ?? null) : null,
  );
  const pendingGameFocusRef = useRef(false);
  const pendingHomeFocusRef = useRef<PendingHomeFocusMode>('none');

  const restoreHomeFocus = useCallback((): boolean => {
    const mode = pendingHomeFocusRef.current;
    const container = playroomStageRef.current;
    if (mode === 'none' || !container) {
      return false;
    }
    if (mode === 'stage') {
      // Pointer exits return focus to the home landmark without highlighting a game entry.
      container.focus({ preventScroll: true });
      pendingHomeFocusRef.current = 'none';
      return true;
    }
    const entryId = lastEntryIdRef.current;
    const candidates = entryId
      ? Array.from(
          container.querySelectorAll<HTMLButtonElement>(`button[data-entry-id="${entryId}"]`),
        )
      : [];
    const target =
      candidates.find((btn) => !btn.disabled && !btn.closest('[inert]')) ??
      Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
        (btn) => !btn.disabled && !btn.closest('[inert]'),
      );
    if (!target) {
      return false;
    }
    target.focus({ preventScroll: true });
    pendingHomeFocusRef.current = 'none';
    return true;
  }, []);

  const clearTransitionTimers = useCallback((): void => {
    for (const id of timerIdsRef.current) {
      window.clearTimeout(id);
    }
    timerIdsRef.current.length = 0;
  }, []);

  const scheduleTimer = useCallback((fn: () => void, delayMs: number): void => {
    const id = window.setTimeout(() => {
      timerIdsRef.current = timerIdsRef.current.filter((item) => item !== id);
      fn();
    }, delayMs);
    timerIdsRef.current.push(id);
  }, []);

  const syncLocation = useCallback((next: AppRoute, mode: 'push' | 'replace' = 'push'): void => {
    const nextPath = formatRoutePath(next);
    if (window.location.pathname === nextPath && window.location.hash === '') {
      return;
    }
    if (mode === 'replace') {
      window.history.replaceState(null, '', nextPath);
    } else {
      window.history.pushState(null, '', nextPath);
    }
  }, []);

  // Normalize unknown paths, trailing slashes, and extraneous hashes on initial entry.
  useEffect(() => {
    syncLocation(initialRoute, 'replace');
  }, [initialRoute, syncLocation]);

  const enterGame = useCallback(
    async (gameId: string, updateHistory: boolean): Promise<void> => {
      const entry = findGameById(gameId);
      if (!entry || inFlightEnterGameIdRef.current === entry.id) {
        return;
      }

      const seq = ++transitionSeqRef.current;
      clearTransitionTimers();
      inFlightEnterGameIdRef.current = entry.id;
      lastEntryIdRef.current = entry.entryId;
      pendingGameFocusRef.current = true;
      pendingHomeFocusRef.current = 'none';

      const controller = controllerRef.current;
      const preloadPromise = preloadGameEntry(entry);

      try {
        if (controller && !playroomHiddenRef.current) {
          await Promise.all([controller.focusOn(entry.entryId), preloadPromise]);
        } else {
          await preloadPromise;
        }
      } catch {
        if (transitionSeqRef.current === seq) {
          inFlightEnterGameIdRef.current = null;
          controllerRef.current?.resume();
        }
        return;
      }

      if (transitionSeqRef.current !== seq) {
        return;
      }

      const reduced = prefersReducedMotion();
      const nextRoute: AppRoute = { view: 'game', gameId: entry.id };
      routeRef.current = nextRoute;
      displayedGameIdRef.current = entry.id;
      setRoute(nextRoute);
      setDisplayedGameId(entry.id);
      if (updateHistory) {
        syncLocation(nextRoute, 'push');
      }

      if (reduced) {
        setGamePhase('open');
        playroomHiddenRef.current = true;
        setPlayroomHidden(true);
        controllerRef.current?.pause();
        inFlightEnterGameIdRef.current = null;
        return;
      }

      setGamePhase('entering');
      scheduleTimer(() => {
        if (transitionSeqRef.current !== seq) {
          return;
        }
        setGamePhase('open');
        playroomHiddenRef.current = true;
        setPlayroomHidden(true);
        controllerRef.current?.pause();
        inFlightEnterGameIdRef.current = null;
      }, GAME_ENTER_DISSOLVE_MS);
    },
    [clearTransitionTimers, scheduleTimer, syncLocation],
  );

  const exitToHome = useCallback(
    (updateHistory: boolean): void => {
      if (routeRef.current.view === 'home' && inFlightEnterGameIdRef.current === null) {
        return;
      }
      const seq = ++transitionSeqRef.current;
      clearTransitionTimers();
      inFlightEnterGameIdRef.current = null;
      pendingGameFocusRef.current = false;
      const activeEl = document.activeElement;
      if (activeEl && gameLayerRef.current?.contains(activeEl)) {
        pendingHomeFocusRef.current = isElementFocusVisible(activeEl) ? 'entry' : 'stage';
      }

      const nextRoute: AppRoute = { view: 'home' };
      routeRef.current = nextRoute;
      playroomHiddenRef.current = false;
      setRoute(nextRoute);
      setRoomResolveState(null);
      setPlayroomEnabled(true);
      setPlayroomHidden(false);
      if (updateHistory) {
        syncLocation(nextRoute, 'push');
      }

      // Resume mounted playroom immediately so camera pullback accompanies 2D fade-out.
      controllerRef.current?.resume();

      if (prefersReducedMotion() || displayedGameIdRef.current === null) {
        setGamePhase('hidden');
        displayedGameIdRef.current = null;
        setDisplayedGameId(null);
        return;
      }

      setGamePhase('exiting');
      scheduleTimer(() => {
        if (transitionSeqRef.current !== seq) {
          return;
        }
        setGamePhase('hidden');
        displayedGameIdRef.current = null;
        setDisplayedGameId(null);
      }, GAME_EXIT_DISSOLVE_MS);
    },
    [clearTransitionTimers, scheduleTimer, syncLocation],
  );

  const openRoomFromGame = useCallback(
    (roomCode: string): void => {
      const nextRoute: AppRoute = { view: 'room', roomCode };
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      setRoomResolveState(null);
      syncLocation(nextRoute, 'push');
    },
    [syncLocation],
  );

  const leaveRoomToSolo = useCallback((): void => {
    const targetGameId = displayedGameIdRef.current ?? GAME_REGISTRY[0]?.id ?? 'cs-guess';
    const nextRoute: AppRoute = { view: 'game', gameId: targetGameId };
    routeRef.current = nextRoute;
    displayedGameIdRef.current = targetGameId;
    setRoute(nextRoute);
    setRoomResolveState(null);
    setDisplayedGameId(targetGameId);
    setGamePhase('open');
    playroomHiddenRef.current = true;
    setPlayroomHidden(true);
    syncLocation(nextRoute, 'push');
  }, [syncLocation]);

  // Resolve direct `/room/<code>` visits by looking up the room's gameId without loading Three.js.
  useEffect(() => {
    if (route.view !== 'room') {
      setRoomResolveState(null);
      return;
    }
    if (displayedGameIdRef.current !== null) {
      setRoomResolveState(null);
      return;
    }
    const targetCode = route.roomCode;
    let cancelled = false;
    setRoomResolveState({ code: targetCode, status: 'loading', message: '正在查找房间...' });

    void fetchRoomSummaryApi(targetCode)
      .then((res) => {
        if (cancelled) return;
        if (!res.ok) {
          setRoomResolveState({
            code: targetCode,
            status: 'error',
            message: res.message,
          });
          return;
        }
        const entry = findGameById(res.data.gameId);
        if (!entry) {
          setRoomResolveState({
            code: targetCode,
            status: 'error',
            message: '当前版本不支持该房间的游戏类型。',
          });
          return;
        }
        displayedGameIdRef.current = entry.id;
        setDisplayedGameId(entry.id);
        setGamePhase('open');
        setRoomResolveState(null);
      })
      .catch(() => {
        if (!cancelled) {
          setRoomResolveState({
            code: targetCode,
            status: 'error',
            message: '网络连接失败，请稍后重试。',
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [route, roomLookupSeq]);

  const enterGameRef = useRef(enterGame);
  enterGameRef.current = enterGame;
  const exitToHomeRef = useRef(exitToHome);
  exitToHomeRef.current = exitToHome;

  // Mount playroom once when home is visited and keep its canvas alive across game sessions.
  useEffect(() => {
    if (!playroomEnabled) {
      return;
    }
    const container = playroomHostRef.current;
    if (!container) {
      return;
    }

    let disposed = false;
    let cancelIdlePrefetch: (() => void) | null = null;
    setPlayroomLoadError(false);

    void import('../playroom')
      .then(({ mountPlayroom }) => {
        if (disposed) {
          return;
        }
        const controller = mountPlayroom({
          container,
          entries: GAME_REGISTRY,
          theme: getTheme(),
          onEnter: (gameId) => {
            void enterGameRef.current(gameId, true);
          },
        });
        controllerRef.current = controller;

        if (routeRef.current.view !== 'home') {
          controller.pause();
        } else {
          if (pendingHomeFocusRef.current !== 'none') {
            restoreHomeFocus();
          }
          cancelIdlePrefetch = scheduleIdleWork(() => {
            for (const entry of GAME_REGISTRY) {
              void preloadGameEntry(entry).catch(() => {});
            }
          });
        }
      })
      .catch(() => {
        if (!disposed) {
          setPlayroomLoadError(true);
        }
      });

    return () => {
      disposed = true;
      cancelIdlePrefetch?.();
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, [playroomEnabled, playroomRetryKey, restoreHomeFocus]);

  // Synchronize browser back/forward navigation with the orchestrated view transitions.
  useEffect(() => {
    const onPopState = (): void => {
      const next = parseRoutePath(window.location.pathname);
      syncLocation(next, 'replace');
      const current = routeRef.current;
      const inFlightGameId = inFlightEnterGameIdRef.current;
      if (next.view === 'home') {
        if (current.view === 'home' && inFlightGameId === null) {
          return;
        }
        exitToHomeRef.current(false);
        return;
      }
      if (next.view === 'room') {
        clearTransitionTimers();
        inFlightEnterGameIdRef.current = null;
        routeRef.current = next;
        setRoute(next);
        playroomHiddenRef.current = true;
        setPlayroomHidden(true);
        controllerRef.current?.pause();
        if (displayedGameIdRef.current !== null) {
          setGamePhase('open');
        }
        return;
      }
      if (
        inFlightGameId === next.gameId ||
        (inFlightGameId === null && current.view === 'game' && current.gameId === next.gameId)
      ) {
        return;
      }
      void enterGameRef.current(next.gameId, false);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, [clearTransitionTimers, syncLocation]);

  useEffect(() => {
    if (route.view === 'game') {
      document.title = findGameById(route.gameId)?.name ?? 'VP';
    } else if (route.view === 'room') {
      const gameName = displayedGameId ? findGameById(displayedGameId)?.name : null;
      document.title = gameName ? `${gameName} · ${route.roomCode}` : `VP · 房间 ${route.roomCode}`;
    } else {
      document.title = 'VP';
    }
  }, [route, displayedGameId]);

  useEffect(() => {
    return () => {
      clearTransitionTimers();
    };
  }, [clearTransitionTimers]);

  const displayedGame = useMemo(() => {
    if (!displayedGameId) {
      return null;
    }
    const entry = findGameById(displayedGameId);
    if (!entry) {
      return null;
    }
    return {
      entry,
      Component: getGameComponent(entry),
    };
  }, [displayedGameId, gameRetryKey]);

  const handleExit = useCallback(() => {
    exitToHome(true);
  }, [exitToHome]);

  const isGameActive =
    displayedGame !== null && (gamePhase === 'entering' || gamePhase === 'open');
  const playroomInert = playroomHidden || isGameActive;
  const gameLayerInert = gamePhase === 'exiting';

  useEffect(() => {
    if (pendingGameFocusRef.current && isGameActive && gameLayerRef.current) {
      gameLayerRef.current.focus({ preventScroll: true });
      pendingGameFocusRef.current = false;
      return;
    }
    if (pendingHomeFocusRef.current !== 'none' && playroomEnabled && !playroomInert) {
      restoreHomeFocus();
    }
  }, [isGameActive, playroomEnabled, playroomInert, playroomLoadError, restoreHomeFocus]);

  const gameLayerClass =
    gamePhase === 'entering'
      ? `${styles.gameLayer} ${styles.gameLayerEntering}`
      : gamePhase === 'exiting'
        ? `${styles.gameLayer} ${styles.gameLayerExiting}`
        : styles.gameLayer;

  return (
    <div className={styles.shell}>
      {playroomEnabled && (
        <main
          ref={playroomStageRef}
          tabIndex={-1}
          className={
            playroomHidden
              ? `${styles.playroomStage} ${styles.playroomStageHidden}`
              : styles.playroomStage
          }
          aria-hidden={playroomInert || undefined}
          inert={playroomInert || undefined}
        >
          <div ref={playroomHostRef} className={styles.playroomHost} />
          {playroomLoadError && (
            <div className={styles.playroomErrorOverlay} data-playroom-load-error="true">
              <header className={styles.errorHeader}>
                <h1 className={styles.errorBrand}>VP</h1>
                <span className={styles.errorSub}>Virtual Playroom</span>
              </header>
              <nav className={styles.errorNav} aria-label="桌面游戏入口">
                {GAME_REGISTRY.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    data-entry-id={entry.entryId}
                    className={styles.errorEntryButton}
                    onClick={() => {
                      void enterGame(entry.id, true);
                    }}
                  >
                    <span>{entry.name}</span>
                    <span className={styles.errorEntryAction} aria-hidden="true">
                      翻开 ›
                    </span>
                  </button>
                ))}
              </nav>
              <p className={styles.errorMessage}>
                主页场景资源暂时未能加载，可直接进入游戏或重试。
              </p>
              <button
                type="button"
                className={styles.errorRetryButton}
                onClick={() => setPlayroomRetryKey((k) => k + 1)}
              >
                重试加载场景
              </button>
            </div>
          )}
        </main>
      )}

      {displayedGame && gamePhase !== 'hidden' && (
        <main
          ref={gameLayerRef}
          tabIndex={-1}
          className={gameLayerClass}
          data-game-layer={gamePhase}
          aria-hidden={gameLayerInert || undefined}
          inert={gameLayerInert || undefined}
        >
          <GameErrorBoundary
            key={`${displayedGame.entry.id}-${gameRetryKey}`}
            gameName={displayedGame.entry.name}
            onRetry={() => setGameRetryKey((k) => k + 1)}
            onExit={handleExit}
          >
            <Suspense fallback={<div className={styles.loadingSurface} aria-busy="true" />}>
              <displayedGame.Component
                onExit={handleExit}
                roomCode={route.view === 'room' ? route.roomCode : null}
                onOpenRoom={openRoomFromGame}
                onLeaveRoomToSolo={leaveRoomToSolo}
              />
            </Suspense>
          </GameErrorBoundary>
        </main>
      )}

      {route.view === 'room' && displayedGame === null && roomResolveState && (
        <main className={styles.gameLayer}>
          <div className={styles.playroomErrorOverlay} role="status" aria-live="polite">
            <header className={styles.errorHeader}>
              <h1 className={styles.errorBrand}>房间 {roomResolveState.code}</h1>
            </header>
            <p className={styles.errorMessage}>{roomResolveState.message}</p>
            {roomResolveState.status === 'error' && (
              <div className={styles.errorActions}>
                <button
                  type="button"
                  className={styles.errorRetryButton}
                  onClick={() => setRoomLookupSeq((s) => s + 1)}
                >
                  重试
                </button>
                <button
                  type="button"
                  className={styles.errorRetryButton}
                  onClick={leaveRoomToSolo}
                >
                  进入弗一把
                </button>
                <button
                  type="button"
                  className={styles.errorRetryButton}
                  onClick={handleExit}
                >
                  返回主页
                </button>
              </div>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
