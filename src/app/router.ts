import { findGameById, findGameBySlug } from '../games/registry';

export type AppRoute =
  | { readonly view: 'home' }
  | { readonly view: 'game'; readonly gameId: string }
  | { readonly view: 'probe' };

export function parseRoutePath(pathname: string): AppRoute {
  const trimmed = pathname.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('/')) {
    return { view: 'home' };
  }
  if (trimmed.toLowerCase() === '__probe') {
    return { view: 'probe' };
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
  if (route.view === 'probe') {
    return '/__probe';
  }
  const entry = findGameById(route.gameId);
  return entry ? `/${entry.slug}` : '/';
}
