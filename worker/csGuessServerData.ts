import countries from '../src/games/cs-guess/data/countries.json';
import majors from '../src/games/cs-guess/data/majors.json';
import meta from '../src/games/cs-guess/data/meta.json';
import players from '../src/games/cs-guess/data/players.json';
import teams from '../src/games/cs-guess/data/teams.json';
import {
  buildDatasetIndex,
  computeActivePool,
  evaluateGuess,
  type ActivePoolResult,
  type DatasetIndex,
} from '../src/games/cs-guess/engine';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import type { RosterDataset } from '../src/games/cs-guess/schema';
import type { ProbeDatasetSummary } from './probeConfig';

const SERVER_CS_GUESS_DATASET: RosterDataset = {
  meta,
  majors,
  countries,
  teams,
  players,
} as RosterDataset;

interface ServerCsGuessCache {
  readonly activePool: ActivePoolResult;
  readonly index: DatasetIndex;
  readonly coldInitMs: number;
  readonly sampleEvalMs: number;
}

let cachedServerData: ServerCsGuessCache | null = null;

function roundMs(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/**
 * Lazily prepares the server-side cs-guess index without UI search/disambiguation work,
 * keeping Workers Free Plan isolate startup well under the 10ms CPU budget.
 */
export function getServerCsGuessProbeSummary(): ProbeDatasetSummary {
  const isolateWarm = cachedServerData !== null;
  if (!cachedServerData) {
    const t0 = nowMs();
    const activePool = computeActivePool(SERVER_CS_GUESS_DATASET, DEFAULT_POOL_CONFIG);
    const index = buildDatasetIndex(SERVER_CS_GUESS_DATASET);
    const coldInitMs = roundMs(Math.max(0, nowMs() - t0));

    const first = activePool.players[0];
    const second = activePool.players[1] ?? first;
    let sampleEvalMs = 0;
    if (first && second) {
      const e0 = nowMs();
      evaluateGuess(first, second, index, '2026-12-25');
      sampleEvalMs = roundMs(Math.max(0, nowMs() - e0));
    }

    cachedServerData = {
      activePool,
      index,
      coldInitMs,
      sampleEvalMs,
    };
  }

  return {
    dataAsOf: SERVER_CS_GUESS_DATASET.meta.dataAsOf,
    totalPlayers: SERVER_CS_GUESS_DATASET.players.length,
    totalTeams: SERVER_CS_GUESS_DATASET.teams.length,
    activePoolSize: cachedServerData.activePool.playerIds.length,
    coldInitMs: cachedServerData.coldInitMs,
    sampleEvalMs: cachedServerData.sampleEvalMs,
    isolateWarm,
  };
}
