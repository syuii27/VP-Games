import {
  CS_GUESS_MP_GAME_ID,
  createCsGuessMultiplayerAdapter,
} from '../src/games/cs-guess/multiplayer';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import type { GameRoomAdapter } from '../src/multiplayer';
import { getServerCsGuessContext } from './csGuessServerData';

export type AnyServerGameAdapter = GameRoomAdapter<unknown, unknown, unknown, unknown>;

let cachedCsGuessAdapter: AnyServerGameAdapter | null = null;

/**
 * Server-side registry of multiplayer game adapters routed by a single shared GameRoom DO.
 * Future games (e.g. 3D tabletop board games) register here without altering room transport.
 */
export function getServerGameAdapter(gameId: string): AnyServerGameAdapter | null {
  if (gameId === CS_GUESS_MP_GAME_ID) {
    if (!cachedCsGuessAdapter) {
      const ctx = getServerCsGuessContext();
      cachedCsGuessAdapter = createCsGuessMultiplayerAdapter(
        ctx.dataset,
        DEFAULT_POOL_CONFIG,
        { activePool: ctx.activePool, index: ctx.index },
      ) as AnyServerGameAdapter;
    }
    return cachedCsGuessAdapter;
  }
  return null;
}
