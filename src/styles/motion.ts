const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

export function subscribeReducedMotion(listener: (reduced: boolean) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {};
  }
  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
  const handleChange = (event: MediaQueryListEvent): void => {
    listener(event.matches);
  };
  mediaQuery.addEventListener('change', handleChange);
  return () => {
    mediaQuery.removeEventListener('change', handleChange);
  };
}

export function syncReducedMotionAttr(
  root: HTMLElement = document.documentElement,
): () => void {
  const update = (reduced: boolean): void => {
    root.dataset.reducedMotion = reduced ? 'true' : 'false';
  };
  update(prefersReducedMotion());
  return subscribeReducedMotion(update);
}
