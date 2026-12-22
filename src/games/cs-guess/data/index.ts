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
