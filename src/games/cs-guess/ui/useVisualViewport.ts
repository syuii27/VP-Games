import { useEffect, useState } from 'react';

export interface VisualViewportMetrics {
  /** Height of the currently visible viewport in CSS pixels. */
  readonly viewportHeight: number;
  /** Bottom inset occupied by a virtual soft keyboard (0 when closed or zoomed). */
  readonly keyboardOffset: number;
}

function readMetrics(): VisualViewportMetrics {
  if (typeof window === 'undefined') {
    return { viewportHeight: 800, keyboardOffset: 0 };
  }
  const vv = window.visualViewport;
  if (!vv) {
    return { viewportHeight: window.innerHeight, keyboardOffset: 0 };
  }
  // Ignore pinch-zoom where visualViewport shrinks without an on-screen keyboard.
  if (vv.scale > 1.05) {
    return { viewportHeight: Math.round(vv.height), keyboardOffset: 0 };
  }
  const bottomInset = Math.max(
    0,
    Math.round(window.innerHeight - vv.height - vv.offsetTop),
  );
  return {
    viewportHeight: Math.round(vv.height),
    keyboardOffset: bottomInset,
  };
}

/**
 * Tracks mobile soft keyboard geometry via `window.visualViewport` so the
 * pinned search bar and upward candidate list stay unobstructed.
 */
export function useVisualViewport(): VisualViewportMetrics {
  const [metrics, setMetrics] = useState<VisualViewportMetrics>(readMetrics);

  useEffect(() => {
    const vv = window.visualViewport;
    const handleUpdate = (): void => {
      const next = readMetrics();
      setMetrics((prev) =>
        prev.viewportHeight === next.viewportHeight &&
        prev.keyboardOffset === next.keyboardOffset
          ? prev
          : next,
      );
    };

    window.addEventListener('resize', handleUpdate);
    vv?.addEventListener('resize', handleUpdate);
    vv?.addEventListener('scroll', handleUpdate);

    return () => {
      window.removeEventListener('resize', handleUpdate);
      vv?.removeEventListener('resize', handleUpdate);
      vv?.removeEventListener('scroll', handleUpdate);
    };
  }, []);

  return metrics;
}
