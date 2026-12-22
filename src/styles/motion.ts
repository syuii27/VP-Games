import { applyMotionTokens, REDUCED_MOTION_MEDIA_QUERY } from './tokens';

type ReducedMotionListener = (reduced: boolean) => void;

// Hold a module-level MediaQueryList reference so the live change listener
// cannot be detached or garbage-collected when callers ignore the disposer.
let sharedMediaQuery: MediaQueryList | null = null;
const listeners = new Set<ReducedMotionListener>();

function handleSharedMediaChange(event: MediaQueryListEvent): void {
  for (const listener of listeners) {
    listener(event.matches);
  }
}

function getSharedMediaQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  if (!sharedMediaQuery) {
    sharedMediaQuery = window.matchMedia(REDUCED_MOTION_MEDIA_QUERY);
    sharedMediaQuery.addEventListener('change', handleSharedMediaChange);
  }
  return sharedMediaQuery;
}

export function prefersReducedMotion(): boolean {
  const mql = getSharedMediaQuery();
  return mql ? mql.matches : false;
}

export function subscribeReducedMotion(listener: ReducedMotionListener): () => void {
  if (!getSharedMediaQuery()) {
    return () => {};
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function syncReducedMotionAttr(
  root: HTMLElement = document.documentElement,
): () => void {
  const update = (reduced: boolean): void => {
    root.dataset.reducedMotion = reduced ? 'true' : 'false';
    applyMotionTokens(reduced, root);
  };
  update(prefersReducedMotion());
  return subscribeReducedMotion(update);
}
