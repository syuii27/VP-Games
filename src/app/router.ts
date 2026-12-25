import { findGameById, findGameBySlug } from '../games/registry';
import { normalizeRoomCode } from '../multiplayer/roomCode';

export type AppRoute =
  | { readonly view: 'home' }
  | { readonly view: 'game'; readonly gameId: string }
  | { readonly view: 'room'; readonly roomCode: string };

export function parseRoutePath(pathname: string): AppRoute {
  const trimmed = pathname.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) {
    return { view: 'home' };
  }
  const segments = trimmed.split('/');
  if (segments.length === 2 && segments[0]?.toLowerCase() === 'room') {
    const code = normalizeRoomCode(segments[1] ?? '');
    if (code) {
      return { view: 'room', roomCode: code };
    }
    return { view: 'home' };
  }
  if (segments.length > 1) {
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
  if (route.view === 'room') {
    return `/room/${route.roomCode}`;
  }
  const entry = findGameById(route.gameId);
  return entry ? `/${entry.slug}` : '/';
}
