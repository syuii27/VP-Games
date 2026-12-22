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
  .enum(['starter', 'bench', 'loan', 'coach'])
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
  stage23MajorsSince2021: z.array(z.string().min(1)),
  stage3MajorsSince2021: z.array(z.string().min(1)),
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
    isHeadCoach: z.boolean(),
    teamId: z.string().min(1).nullable(),
    teamHistory: z.array(z.string().min(1)),
    majorChampionships: z.number().int().min(0),
    majorChampionshipIds: z.array(z.string().min(1)),
    playerMajorChampionships: z.number().int().min(0),
    majorAppearances: z.number().int().min(0),
    playerMajorAppearances: z.number().int().min(0),
    majorsSince2021: z.array(z.string().min(1)),
    playerMajorsSince2021: z.array(z.string().min(1)),
    stage3PlayerMajorsSince2021: z.array(z.string().min(1)),
    cnMajorPlayerAppearances: z.number().int().min(0),
    isActive: z.boolean(),
    hltvTop20Years: z.array(z.number().int().min(2013)),
  })
  .superRefine((player, ctx) => {
    if (player.majorChampionships > player.majorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorChampionships'],
        message: 'majorChampionships cannot exceed majorAppearances',
      });
    }

    if (player.majorChampionshipIds.length !== player.majorChampionships) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorChampionshipIds'],
        message: 'majorChampionshipIds length must match majorChampionships',
      });
    }

    if (player.playerMajorChampionships > player.majorChampionships) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerMajorChampionships'],
        message: 'playerMajorChampionships cannot exceed majorChampionships',
      });
    }

    if (player.playerMajorAppearances > player.majorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerMajorAppearances'],
        message: 'playerMajorAppearances cannot exceed majorAppearances',
      });
    }

    if (player.playerMajorChampionships > player.playerMajorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerMajorChampionships'],
        message: 'playerMajorChampionships cannot exceed playerMajorAppearances',
      });
    }

    if (player.cnMajorPlayerAppearances > player.playerMajorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['cnMajorPlayerAppearances'],
        message: 'cnMajorPlayerAppearances cannot exceed playerMajorAppearances',
      });
    }

    if (player.majorsSince2021.length > player.majorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorsSince2021'],
        message: 'majorsSince2021 length cannot exceed majorAppearances',
      });
    }

    if (player.playerMajorsSince2021.length > player.playerMajorAppearances) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerMajorsSince2021'],
        message: 'playerMajorsSince2021 length cannot exceed playerMajorAppearances',
      });
    }

    const post2021Set = new Set(player.majorsSince2021);
    if (post2021Set.size !== player.majorsSince2021.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorsSince2021'],
        message: 'majorsSince2021 contains duplicate major ids',
      });
    }

    const playerPost2021Set = new Set(player.playerMajorsSince2021);
    if (playerPost2021Set.size !== player.playerMajorsSince2021.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['playerMajorsSince2021'],
        message: 'playerMajorsSince2021 contains duplicate major ids',
      });
    }
    for (const majorId of player.playerMajorsSince2021) {
      if (!post2021Set.has(majorId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['playerMajorsSince2021'],
          message: `playerMajorsSince2021 "${majorId}" must be in majorsSince2021`,
        });
      }
    }

    const stage3Set = new Set(player.stage3PlayerMajorsSince2021);
    if (stage3Set.size !== player.stage3PlayerMajorsSince2021.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['stage3PlayerMajorsSince2021'],
        message: 'stage3PlayerMajorsSince2021 contains duplicate major ids',
      });
    }
    for (const majorId of player.stage3PlayerMajorsSince2021) {
      if (!playerPost2021Set.has(majorId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['stage3PlayerMajorsSince2021'],
          message: `stage3PlayerMajorsSince2021 "${majorId}" must be in playerMajorsSince2021`,
        });
      }
    }

    if (
      new Set(player.majorChampionshipIds).size !==
      player.majorChampionshipIds.length
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['majorChampionshipIds'],
        message: 'majorChampionshipIds contains duplicate major ids',
      });
    }

    for (let i = 1; i < player.hltvTop20Years.length; i += 1) {
      const prev = player.hltvTop20Years[i - 1]!;
      const curr = player.hltvTop20Years[i]!;
      if (curr <= prev) {
        ctx.addIssue({
          code: 'custom',
          path: ['hltvTop20Years'],
          message: 'hltvTop20Years must be strictly ascending without duplicates',
        });
        break;
      }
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
      if (player.isHeadCoach) {
        ctx.addIssue({
          code: 'custom',
          path: ['isHeadCoach'],
          message: 'Retired person cannot have isHeadCoach = true',
        });
      }
      return;
    }

    if (player.isHeadCoach) {
      if (player.rosterRole !== 'coach' || player.teamId === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['isHeadCoach'],
          message: 'isHeadCoach requires active rosterRole coach with non-null teamId',
        });
      }
    }

    if (player.rosterRole === 'starter' || player.rosterRole === 'loan') {
      if (player.teamId === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['teamId'],
          message: 'Starter or loaned player must belong to a team',
        });
      }
      if (player.role === 'Coach') {
        ctx.addIssue({
          code: 'custom',
          path: ['role'],
          message: 'Starter or loaned player cannot have role Coach',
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
 * cross-field tournament invariants, disambiguation uniqueness, and minimum active pool size.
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

  const cs2StartIndex = majorIndexById.get(config.cs2StartMajorId);
  if (cs2StartIndex === undefined) {
    errors.push(
      `poolConfig.cs2StartMajorId: unknown major id "${config.cs2StartMajorId}"`,
    );
  } else {
    if (poolStartIndex !== undefined && cs2StartIndex < poolStartIndex) {
      errors.push(
        `poolConfig.cs2StartMajorId: "${config.cs2StartMajorId}" precedes poolStartMajorId "${config.poolStartMajorId}"`,
      );
    }
    if (asOfIndex !== undefined && cs2StartIndex > asOfIndex) {
      errors.push(
        `poolConfig.cs2StartMajorId: "${config.cs2StartMajorId}" is after dataAsOf "${dataset.meta.dataAsOf}"`,
      );
    }
  }

  for (const team of dataset.teams) {
    for (const dup of findDuplicates(team.majorsSince2021)) {
      errors.push(`teams.${team.id}.majorsSince2021: duplicate major id "${dup}"`);
    }
    for (const dup of findDuplicates(team.stage23MajorsSince2021)) {
      errors.push(
        `teams.${team.id}.stage23MajorsSince2021: duplicate major id "${dup}"`,
      );
    }
    for (const dup of findDuplicates(team.stage3MajorsSince2021)) {
      errors.push(
        `teams.${team.id}.stage3MajorsSince2021: duplicate major id "${dup}"`,
      );
    }

    const teamMajorsSet = new Set(team.majorsSince2021);
    const teamStage23Set = new Set(team.stage23MajorsSince2021);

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

    for (const majorId of team.stage23MajorsSince2021) {
      if (!teamMajorsSet.has(majorId)) {
        errors.push(
          `teams.${team.id}.stage23MajorsSince2021: "${majorId}" is not in majorsSince2021`,
        );
      }
    }

    for (const majorId of team.stage3MajorsSince2021) {
      if (!teamStage23Set.has(majorId)) {
        errors.push(
          `teams.${team.id}.stage3MajorsSince2021: "${majorId}" is not in stage23MajorsSince2021`,
        );
      }
    }
  }

  const index = buildDatasetIndex(dataset);
  const headCoachByTeamId = new Map<string, string>();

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
    if (player.isHeadCoach && player.teamId !== null) {
      const existing = headCoachByTeamId.get(player.teamId);
      if (existing) {
        errors.push(
          `players.${player.id}.isHeadCoach: duplicate head coach for team "${player.teamId}" (already "${existing}")`,
        );
      } else {
        headCoachByTeamId.set(player.teamId, player.id);
      }
    }
    for (const historyTeamId of player.teamHistory) {
      if (!index.teamsById.has(historyTeamId)) {
        errors.push(
          `players.${player.id}.teamHistory: unknown team id "${historyTeamId}"`,
        );
      }
    }
    for (const majorId of player.majorChampionshipIds) {
      const idx = majorIndexById.get(majorId);
      if (idx === undefined) {
        errors.push(
          `players.${player.id}.majorChampionshipIds: unknown major id "${majorId}"`,
        );
      } else if (asOfIndex !== undefined && idx > asOfIndex) {
        errors.push(
          `players.${player.id}.majorChampionshipIds: "${majorId}" is after dataAsOf "${dataset.meta.dataAsOf}"`,
        );
      }
    }
    for (const majorId of player.majorsSince2021) {
      const idx = majorIndexById.get(majorId);
      if (idx === undefined) {
        errors.push(
          `players.${player.id}.majorsSince2021: unknown major id "${majorId}"`,
        );
      } else if (poolStartIndex !== undefined && idx < poolStartIndex) {
        errors.push(
          `players.${player.id}.majorsSince2021: "${majorId}" precedes ${config.poolStartMajorId}`,
        );
      } else if (asOfIndex !== undefined && idx > asOfIndex) {
        errors.push(
          `players.${player.id}.majorsSince2021: "${majorId}" is after dataAsOf "${dataset.meta.dataAsOf}"`,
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
