import { z } from 'zod';
import { compareCalendarDates, isValidCalendarDate } from './engine/date';
import {
  buildDatasetIndex,
  computeActivePool,
  type ActivePoolResult,
} from './engine/pool';
import { findDisambiguationCollisions } from './engine/search';
import { DEFAULT_POOL_CONFIG, type PoolConfig } from './poolConfig';

export const RegionSchema = z.enum([
  'EU',
  'CIS',
  'APAC',
  'OCE',
  'NA',
  'SA',
  'AFRICA_ISRAEL',
]);
export type Region = z.infer<typeof RegionSchema>;

export const PlayerRoleSchema = z.enum(['Rifler', 'AWPer', 'Coach']);
export type PlayerRole = z.infer<typeof PlayerRoleSchema>;

export const RosterRoleSchema = z
  .enum(['starter', 'bench', 'coach'])
  .nullable();
export type RosterRole = z.infer<typeof RosterRoleSchema>;

const CalendarDateStringSchema = z
  .string()
  .refine(isValidCalendarDate, { message: 'Expected valid YYYY-MM-DD date' });

export const RosterMetaSchema = z.strictObject({
  dataAsOf: z.string().min(1),
});
export type RosterMeta = z.infer<typeof RosterMetaSchema>;

export const MajorRecordSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  year: z.number().int().min(2013),
  startDate: CalendarDateStringSchema,
});
export type MajorRecord = z.infer<typeof MajorRecordSchema>;

export const CountrySchema = z.strictObject({
  code: z.string().regex(/^[A-Z]{2,3}$/, 'Expected 2-3 uppercase country code'),
  name: z.string().min(1),
  shortName: z.string().min(1),
  region: RegionSchema,
});
export type Country = z.infer<typeof CountrySchema>;

export const TeamSchema = z.strictObject({
  id: z.string().min(1),
  name: z.string().min(1),
  shortName: z.string().min(1),
  aliases: z.array(z.string().min(1)),
  majorsSince2021: z.array(z.string().min(1)),
  isOperatingCs2: z.boolean(),
});
export type Team = z.infer<typeof TeamSchema>;

export const PlayerSchema = z
  .strictObject({
    id: z.string().min(1),
    nickname: z.string().min(1),
    nationality: z.string().min(1),
    birthDate: CalendarDateStringSchema,
    role: PlayerRoleSchema,
    rosterRole: RosterRoleSchema,
    teamId: z.string().min(1).nullable(),
    teamHistory: z.array(z.string().min(1)),
    majorChampionships: z.number().int().min(0),
    majorAppearances: z.number().int().min(0),
    isActive: z.boolean(),
    hasHltvTop20: z.boolean(),
  })
  .superRefine((player, ctx) => {
    if (player.majorChampionships > player.majorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorChampionships'],
        message: 'majorChampionships cannot exceed majorAppearances',
      });
    }

    if (new Set(player.teamHistory).size !== player.teamHistory.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['teamHistory'],
        message: 'teamHistory contains duplicate team ids',
      });
    }

    if (player.teamId !== null && player.teamHistory.includes(player.teamId)) {
      ctx.addIssue({
        code: 'custom',
        path: ['teamHistory'],
        message: 'teamHistory must not contain current teamId',
      });
    }

    if (!player.isActive) {
      if (player.teamId !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['teamId'],
          message: 'Retired person must have teamId = null',
        });
      }
      if (player.rosterRole !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['rosterRole'],
          message: 'Retired person must have rosterRole = null',
        });
      }
      return;
    }

    if (player.rosterRole === 'starter') {
      if (player.teamId === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['teamId'],
          message: 'Starter must belong to a team',
        });
      }
      if (player.role === 'Coach') {
        ctx.addIssue({
          code: 'custom',
          path: ['role'],
          message: 'Starter cannot have role Coach',
        });
      }
    } else if (player.rosterRole === 'coach') {
      if (player.teamId === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['teamId'],
          message: 'Team coach must belong to a team',
        });
      }
      if (player.role !== 'Coach') {
        ctx.addIssue({
          code: 'custom',
          path: ['role'],
          message: 'rosterRole coach must have role Coach',
        });
      }
    } else if (player.teamId !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['teamId'],
        message: 'Benched or free-agent person must have teamId = null',
      });
    }
  });
export type Player = z.infer<typeof PlayerSchema>;

export const RosterDatasetSchema = z.strictObject({
  meta: RosterMetaSchema,
  majors: z.array(MajorRecordSchema).min(1),
  countries: z.array(CountrySchema).min(1),
  teams: z.array(TeamSchema).min(1),
  players: z.array(PlayerSchema).min(1),
});
export type RosterDataset = z.infer<typeof RosterDatasetSchema>;

export type RosterValidationResult =
  | {
      readonly ok: true;
      readonly dataset: RosterDataset;
      readonly activePool: ActivePoolResult;
    }
  | {
      readonly ok: false;
      readonly errors: readonly string[];
    };

function findDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
    } else {
      seen.add(value);
    }
  }
  return [...duplicates];
}

/**
 * Validates schema shape, referential integrity, chronological ordering,
 * disambiguation uniqueness, and minimum active pool size under `config`.
 */
export function validateRosterDataset(
  raw: unknown,
  config: PoolConfig = DEFAULT_POOL_CONFIG,
): RosterValidationResult {
  const parsed = RosterDatasetSchema.safeParse(raw);
  if (!parsed.success) {
    const errors = parsed.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `${path}: ${issue.message}`;
    });
    return { ok: false, errors };
  }

  const dataset = parsed.data;
  const errors: string[] = [];

  for (const dup of findDuplicates(dataset.majors.map((m) => m.id))) {
    errors.push(`majors: duplicate id "${dup}"`);
  }
  for (const dup of findDuplicates(dataset.countries.map((c) => c.code))) {
    errors.push(`countries: duplicate code "${dup}"`);
  }
  for (const dup of findDuplicates(dataset.teams.map((t) => t.id))) {
    errors.push(`teams: duplicate id "${dup}"`);
  }
  for (const dup of findDuplicates(dataset.players.map((p) => p.id))) {
    errors.push(`players: duplicate id "${dup}"`);
  }

  for (let i = 1; i < dataset.majors.length; i += 1) {
    const prev = dataset.majors[i - 1];
    const curr = dataset.majors[i];
    if (prev && curr && compareCalendarDates(prev.startDate, curr.startDate) >= 0) {
      errors.push(
        `majors: "${curr.id}" (${curr.startDate}) must be strictly after "${prev.id}" (${prev.startDate})`,
      );
    }
  }

  const majorIndexById = new Map<string, number>();
  dataset.majors.forEach((major, idx) => majorIndexById.set(major.id, idx));

  const asOfIndex = majorIndexById.get(dataset.meta.dataAsOf);
  if (asOfIndex === undefined) {
    errors.push(`meta.dataAsOf: unknown major id "${dataset.meta.dataAsOf}"`);
  }

  const poolStartIndex = majorIndexById.get(config.poolStartMajorId);
  if (poolStartIndex === undefined) {
    errors.push(
      `poolConfig.poolStartMajorId: unknown major id "${config.poolStartMajorId}"`,
    );
  } else if (asOfIndex !== undefined && poolStartIndex > asOfIndex) {
    errors.push(
      `meta.dataAsOf: "${dataset.meta.dataAsOf}" precedes poolStartMajorId "${config.poolStartMajorId}"`,
    );
  }

  for (const team of dataset.teams) {
    for (const dup of findDuplicates(team.majorsSince2021)) {
      errors.push(`teams.${team.id}.majorsSince2021: duplicate major id "${dup}"`);
    }
    for (const majorId of team.majorsSince2021) {
      const idx = majorIndexById.get(majorId);
      if (idx === undefined) {
        errors.push(`teams.${team.id}.majorsSince2021: unknown major id "${majorId}"`);
      } else if (poolStartIndex !== undefined && idx < poolStartIndex) {
        errors.push(
          `teams.${team.id}.majorsSince2021: "${majorId}" precedes ${config.poolStartMajorId}`,
        );
      } else if (asOfIndex !== undefined && idx > asOfIndex) {
        errors.push(
          `teams.${team.id}.majorsSince2021: "${majorId}" is after dataAsOf "${dataset.meta.dataAsOf}"`,
        );
      }
    }
  }

  const index = buildDatasetIndex(dataset);

  for (const player of dataset.players) {
    if (!index.countriesByCode.has(player.nationality)) {
      errors.push(
        `players.${player.id}.nationality: unregistered country code "${player.nationality}"`,
      );
    }
    if (player.teamId !== null && !index.teamsById.has(player.teamId)) {
      errors.push(
        `players.${player.id}.teamId: unknown team id "${player.teamId}"`,
      );
    }
    for (const historyTeamId of player.teamHistory) {
      if (!index.teamsById.has(historyTeamId)) {
        errors.push(
          `players.${player.id}.teamHistory: unknown team id "${historyTeamId}"`,
        );
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const collisions = findDisambiguationCollisions(dataset.players, index);
  for (const collision of collisions) {
    errors.push(
      `disambiguation: collision "${collision.label}" for players [${collision.playerIds.join(', ')}]`,
    );
  }

  if (config.minActivePoolSize < 1) {
    errors.push('poolConfig.minActivePoolSize must be >= 1');
  }

  const activePool = computeActivePool(dataset, config);
  if (activePool.players.length === 0) {
    errors.push('activePool: empty pool under current poolConfig');
  } else if (activePool.players.length < config.minActivePoolSize) {
    errors.push(
      `activePool: size ${activePool.players.length} is below minimum ${config.minActivePoolSize}`,
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, dataset, activePool };
}
