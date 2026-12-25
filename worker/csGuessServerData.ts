import countries from '../src/games/cs-guess/data/countries.json';
import majors from '../src/games/cs-guess/data/majors.json';
import meta from '../src/games/cs-guess/data/meta.json';
import players from '../src/games/cs-guess/data/players.json';
import teams from '../src/games/cs-guess/data/teams.json';
import {
  buildDatasetIndex,
  computeActivePool,
  type ActivePoolResult,
  type DatasetIndex,
} from '../src/games/cs-guess/engine';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import type { RosterDataset } from '../src/games/cs-guess/schema';

const SERVER_CS_GUESS_DATASET: RosterDataset = {
  meta,
  majors,
  countries,
  teams,
  players,
} as RosterDataset;

export interface ServerCsGuessContext {
  readonly dataset: RosterDataset;
  readonly activePool: ActivePoolResult;
  readonly index: DatasetIndex;
}

let cachedContext: ServerCsGuessContext | null = null;

/**
 * Lazily prepares the server-side cs-guess index once per Worker isolate,
 * skipping UI search/disambiguation work to stay well under the 10ms CPU budget.
 */
export function getServerCsGuessContext(): ServerCsGuessContext {
  if (!cachedContext) {
    const activePool = computeActivePool(SERVER_CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    const index = buildDatasetIndex(SERVER_CS_GUESS_DATASET);
    cachedContext = {
      dataset: SERVER_CS_GUESS_DATASET,
      activePool,
      index,
    };
  }
  return cachedContext;
}
