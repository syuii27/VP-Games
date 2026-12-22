import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { GAME_REGISTRY, findGameById } from '../games/registry';
import type { PlayroomController } from '../playroom';
import styles from './App.module.css';
import { formatHashRoute, parseHashRoute, type AppRoute } from './router';

export function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseHashRoute(window.location.hash),
  );
  const playroomHostRef = useRef<HTMLDivElement | null>(null);

  const navigate = useCallback((next: AppRoute) => {
    const nextHash = formatHashRoute(next);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    } else {
      setRoute(next);
    }
  }, []);

  useEffect(() => {
    const onHashChange = (): void => {
      setRoute(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  useEffect(() => {
    if (route.view !== 'home') {
      return;
    }
    const container = playroomHostRef.current;
    if (!container) {
      return;
    }

    let disposed = false;
    let controller: PlayroomController | null = null;

    // Lazy-load playroom so direct navigation to #/<gameId> does not load Three.js.
    void import('../playroom').then(({ mountPlayroom }) => {
      if (disposed) {
        return;
      }
      controller = mountPlayroom({
        container,
        entries: GAME_REGISTRY,
        onEnter: (gameId) => navigate({ view: 'game', gameId }),
      });
    });

    return () => {
      disposed = true;
      controller?.dispose();
    };
  }, [navigate, route.view]);

  const activeGameId = route.view === 'game' ? route.gameId : null;
  const activeGame = useMemo(() => {
    if (!activeGameId) {
      return null;
    }
    const entry = findGameById(activeGameId);
    if (!entry) {
      return null;
    }
    return {
      entry,
      Component: lazy(entry.load),
    };
  }, [activeGameId]);

  const handleExit = useCallback(() => {
    navigate({ view: 'home' });
  }, [navigate]);

  if (activeGame) {
    const ActiveGameComponent = activeGame.Component;
    return (
      <div className={styles.shell}>
        <Suspense fallback={<p className={styles.loading}>加载中…</p>}>
          <ActiveGameComponent onExit={handleExit} />
        </Suspense>
      </div>
    );
  }

  return (
    <div className={styles.shell}>
      <main className={styles.stage}>
        <h1 className={styles.heading}>VP — Virtual Playroom</h1>
        <div ref={playroomHostRef} className={styles.playroomHost} />
      </main>
    </div>
  );
}
