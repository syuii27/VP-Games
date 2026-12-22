import type { GameRegistryEntry } from '../games/registry';

export interface PlayroomMountOptions {
  readonly container: HTMLElement;
  readonly entries: readonly GameRegistryEntry[];
  readonly onEnter: (gameId: string) => void;
}

export interface PlayroomController {
  pause(): void;
  resume(): void;
  focusOn(entryId: string): Promise<void>;
  dispose(): void;
}

// Minimal skeleton stub; WebGL Three.js scene and 2D fallback will be built in the playroom milestone.
export function mountPlayroom(options: PlayroomMountOptions): PlayroomController {
  const { container, entries, onEnter } = options;
  container.replaceChildren();

  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Playroom entries');

  for (const entry of entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = entry.name;
    button.dataset.entryId = entry.entryId;
    button.addEventListener('click', () => onEnter(entry.id));
    nav.appendChild(button);
  }

  container.appendChild(nav);

  return {
    pause() {},
    resume() {},
    async focusOn() {},
    dispose() {
      container.replaceChildren();
    },
  };
}
