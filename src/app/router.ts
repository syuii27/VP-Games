import { findGameById } from '../games/registry';

export type AppRoute =
  | { readonly view: 'home' }
  | { readonly view: 'game'; readonly gameId: string };

export function parseHashRoute(hash: string): AppRoute {
  const normalized = hash.replace(/^#\/?/, '').trim();
  if (!normalized) {
    return { view: 'home' };
  }
  const game = findGameById(normalized);
  if (!game) {
    return { view: 'home' };
  }
  return { view: 'game', gameId: game.id };
}

export function formatHashRoute(route: AppRoute): string {
  return route.view === 'home' ? '#/' : `#/${route.gameId}`;
}
