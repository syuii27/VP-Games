import { findGameById, findGameByRouteSegment } from '../games/registry';

export type AppRoute =
  | { readonly view: 'home' }
  | { readonly view: 'game'; readonly gameId: string };

export interface RouteLocationLike {
  readonly pathname: string;
  readonly hash: string;
}

function parseSingleSegment(rawPath: string): AppRoute {
  const trimmed = rawPath.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('/')) {
    return { view: 'home' };
  }
  const game = findGameByRouteSegment(trimmed);
  if (!game) {
    return { view: 'home' };
  }
  return { view: 'game', gameId: game.id };
}

export function parsePathnameRoute(pathname: string): AppRoute {
  return parseSingleSegment(pathname);
}

export function parseLocationRoute(location: RouteLocationLike): AppRoute {
  const trimmedPath = location.pathname.trim().replace(/^\/+|\/+$/g, '');
  if (trimmedPath) {
    return parseSingleSegment(trimmedPath);
  }
  // Keep legacy #/<id> bookmarks working by resolving root-level hashes once.
  const hashPath = location.hash.replace(/^#/, '');
  if (hashPath) {
    return parseSingleSegment(hashPath);
  }
  return { view: 'home' };
}

export function formatRoutePath(route: AppRoute): string {
  if (route.view === 'home') {
    return '/';
  }
  const entry = findGameById(route.gameId);
  return entry ? `/${entry.slug}` : '/';
}
