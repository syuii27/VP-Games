import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from 'react';
import {
  GAME_REGISTRY,
  findGameById,
  type GameComponentProps,
  type GameRegistryEntry,
} from '../games/registry';
import type { PlayroomController } from '../playroom';
import { prefersReducedMotion } from '../styles/motion';
import { MOTION_TOKENS, type ThemeMode } from '../styles/tokens';
import styles from './App.module.css';
import { formatHashRoute, parseHashRoute, type AppRoute } from './router';

type GameModule = { default: ComponentType<GameComponentProps> };
type GameLayerPhase = 'hidden' | 'entering' | 'open' | 'exiting';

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
    const id = win.requestIdleCallback(task, { timeout: 2000 });
    return () => {
      win.cancelIdleCallback?.(id);
    };
  }
  const timer = window.setTimeout(task, 500);
  return () => {
    window.clearTimeout(timer);
  };
}

function readActiveTheme(): ThemeMode {
  return document.documentElement.dataset.theme === 'night' ? 'night' : 'day';
}

export function App() {
  const initialRoute = useMemo(() => parseHashRoute(window.location.hash), []);

  const [route, setRoute] = useState<AppRoute>(initialRoute);
  // Keep playroom unmounted on direct #/<gameId> visits so Three.js is not fetched upfront.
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
    initialRoute.view === 'game',
  );

  const playroomHostRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<PlayroomController | null>(null);
  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;
  const transitioningRef = useRef(false);
  const transitionSeqRef = useRef(0);
  const timerIdsRef = useRef<number[]>([]);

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

  const syncHash = useCallback((next: AppRoute): void => {
    const nextHash = formatHashRoute(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const enterGame = useCallback(
    async (gameId: string, updateHash: boolean): Promise<void> => {
      const entry = findGameById(gameId);
      if (!entry || transitioningRef.current) {
        return;
      }

      const seq = ++transitionSeqRef.current;
      clearTransitionTimers();
      transitioningRef.current = true;

      const controller = controllerRef.current;
      const preloadPromise = preloadGameEntry(entry);

      try {
        if (controller && !playroomHidden) {
          await Promise.all([controller.focusOn(entry.entryId), preloadPromise]);
        } else {
          await preloadPromise;
        }
      } catch {
        if (transitionSeqRef.current === seq) {
          transitioningRef.current = false;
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
      setRoute(nextRoute);
      setDisplayedGameId(entry.id);
      if (updateHash) {
        syncHash(nextRoute);
      }

      if (reduced) {
        setGamePhase('open');
        setPlayroomHidden(true);
        controllerRef.current?.pause();
        transitioningRef.current = false;
        return;
      }

      setGamePhase('entering');
      scheduleTimer(() => {
        if (transitionSeqRef.current !== seq) {
          return;
        }
        setGamePhase('open');
        setPlayroomHidden(true);
        controllerRef.current?.pause();
        transitioningRef.current = false;
      }, MOTION_TOKENS.transitionMs);
    },
    [clearTransitionTimers, playroomHidden, scheduleTimer, syncHash],
  );

  const exitToHome = useCallback(
    (updateHash: boolean): void => {
      const seq = ++transitionSeqRef.current;
      clearTransitionTimers();
      transitioningRef.current = true;

      const nextRoute: AppRoute = { view: 'home' };
      routeRef.current = nextRoute;
      setRoute(nextRoute);
      setPlayroomEnabled(true);
      setPlayroomHidden(false);
      if (updateHash) {
        syncHash(nextRoute);
      }

      // Resume mounted playroom immediately so camera pullback accompanies 2D fade-out.
      controllerRef.current?.resume();

      if (prefersReducedMotion() || displayedGameId === null) {
        setGamePhase('hidden');
        setDisplayedGameId(null);
        transitioningRef.current = false;
        return;
      }

      setGamePhase('exiting');
      scheduleTimer(() => {
        if (transitionSeqRef.current !== seq) {
          return;
        }
        setGamePhase('hidden');
        setDisplayedGameId(null);
        transitioningRef.current = false;
      }, MOTION_TOKENS.transitionMs);
    },
    [clearTransitionTimers, displayedGameId, scheduleTimer, syncHash],
  );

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

    void import('../playroom').then(({ mountPlayroom }) => {
      if (disposed) {
        return;
      }
      const controller = mountPlayroom({
        container,
        entries: GAME_REGISTRY,
        theme: readActiveTheme(),
        onEnter: (gameId) => {
          void enterGameRef.current(gameId, true);
        },
      });
      controllerRef.current = controller;

      if (routeRef.current.view !== 'home') {
        controller.pause();
      } else {
        cancelIdlePrefetch = scheduleIdleWork(() => {
          for (const entry of GAME_REGISTRY) {
            void preloadGameEntry(entry).catch(() => {});
          }
        });
      }
    });

    return () => {
      disposed = true;
      cancelIdlePrefetch?.();
      controllerRef.current?.dispose();
      controllerRef.current = null;
    };
  }, [playroomEnabled]);

  // Synchronize browser back/forward navigation with the orchestrated view transitions.
  useEffect(() => {
    const onHashChange = (): void => {
      const next = parseHashRoute(window.location.hash);
      const current = routeRef.current;
      if (
        next.view === current.view &&
        (next.view === 'home' || (current.view === 'game' && next.gameId === current.gameId))
      ) {
        return;
      }
      if (next.view === 'home') {
        exitToHomeRef.current(false);
      } else {
        void enterGameRef.current(next.gameId, false);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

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
  }, [displayedGameId]);

  const handleExit = useCallback(() => {
    exitToHome(true);
  }, [exitToHome]);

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
          className={
            playroomHidden
              ? `${styles.playroomStage} ${styles.playroomStageHidden}`
              : styles.playroomStage
          }
          aria-hidden={playroomHidden || undefined}
          inert={playroomHidden || undefined}
        >
          <div ref={playroomHostRef} className={styles.playroomHost} />
        </main>
      )}

      {displayedGame && gamePhase !== 'hidden' && (
        <div
          className={gameLayerClass}
          data-game-layer={gamePhase}
        >
          <Suspense fallback={<div className={styles.loadingSurface} aria-busy="true" />}>
            <displayedGame.Component onExit={handleExit} />
          </Suspense>
        </div>
      )}
    </div>
  );
}
