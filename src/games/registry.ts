import type { ComponentType } from 'react';

export interface GameComponentProps {
  onExit: () => void;
  roomCode?: string | null;
  onOpenRoom?: (roomCode: string) => void;
  onLeaveRoomToSolo?: () => void;
}

export interface GameRegistryEntry {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly entryId: string;
  readonly load: () => Promise<{ default: ComponentType<GameComponentProps> }>;
}

export const GAME_REGISTRY: readonly GameRegistryEntry[] = [
  {
    id: 'cs-guess',
    slug: 'friberg',
    name: '弗一把',
    entryId: 'notebook-cs-guess',
    load: () => import('./cs-guess/ui/CsGuessGame'),
  },
];

export function findGameById(id: string): GameRegistryEntry | undefined {
  return GAME_REGISTRY.find((entry) => entry.id === id);
}

export function findGameBySlug(slug: string): GameRegistryEntry | undefined {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) {
    return undefined;
  }
  return GAME_REGISTRY.find((entry) => entry.slug === normalized);
}
