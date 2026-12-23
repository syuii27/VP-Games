import {
  buildDatasetIndex,
  buildDisambiguatedLabels,
  computeActivePool,
  type ActivePoolResult,
  type DatasetIndex,
} from '../engine';
import { DEFAULT_POOL_CONFIG } from '../poolConfig';
import type { RosterDataset } from '../schema';
import countries from './countries.json';
import majors from './majors.json';
import meta from './meta.json';
import players from './players.json';
import teams from './teams.json';

// Validated at test/CI time by `tests/data/` against `RosterDatasetSchema` (Zod stays out of runtime bundle).
export const CS_GUESS_DATASET: RosterDataset = {
  meta,
  majors,
  countries,
  teams,
  players,
} as RosterDataset;

export interface CachedDefaultCsGuessData {
  readonly activePool: ActivePoolResult;
  readonly index: DatasetIndex;
  readonly labels: ReadonlyMap<string, string>;
  readonly dataAsOfName: string;
}

let cachedDefaultData: CachedDefaultCsGuessData | null = null;

/**
 * Lazily computes and caches immutable derived structures for the default dataset
 * so entering or remounting the game avoids repeating pool/index/NFKD work during transitions.
 */
export function getDefaultCsGuessData(): CachedDefaultCsGuessData {
  if (!cachedDefaultData) {
    const activePool = computeActivePool(CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    const index = buildDatasetIndex(CS_GUESS_DATASET);
    const labels = buildDisambiguatedLabels(activePool.players, index);
    const major = index.majorsById.get(CS_GUESS_DATASET.meta.dataAsOf);
    cachedDefaultData = {
      activePool,
      index,
      labels,
      dataAsOfName: major ? major.name : CS_GUESS_DATASET.meta.dataAsOf,
    };
  }
  return cachedDefaultData;
}
