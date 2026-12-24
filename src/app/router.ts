import { findGameById, findGameBySlug } from '../games/registry';

export type AppRoute =
  | { readonly view: 'home' }
  | { readonly view: 'game'; readonly gameId: string };

export function parseRoutePath(pathname: string): AppRoute {
  const trimmed = pathname.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('/')) {
    return { view: 'home' };
  }
  const game = findGameBySlug(trimmed);
  if (!game) {
    return { view: 'home' };
  }
  return { view: 'game', gameId: game.id };
}

export function formatRoutePath(route: AppRoute): string {
  if (route.view === 'home') {
    return '/';
  }
  const entry = findGameById(route.gameId);
  return entry ? `/${entry.slug}` : '/';
}
