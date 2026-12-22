export interface PoolConfig {
  /** First Major included in Subpool 1 participation counts (fixed at Stockholm 2021). */
  readonly poolStartMajorId: string;
  /** Minimum Majors attended since poolStartMajorId for a Subpool 1 team (N). */
  readonly minTeamMajorsSince2021: number;
  /** Recent Major window size in which a Subpool 1 team must have >= 1 appearance (K). */
  readonly recentMajorsWindow: number;
  /** Minimum career Major appearances for Subpool 2 legend eligibility (M). */
  readonly minCareerMajorsForLegends: number;
  /** Maximum guesses allowed per round. */
  readonly maxGuesses: number;
  /** Target cap for short-term anti-repeat queue; clamped to activePoolSize - 1. */
  readonly recentHistoryCap: number;
  /** Minimum acceptable active pool size enforced by dataset validation. */
  readonly minActivePoolSize: number;
}

export const DEFAULT_POOL_CONFIG: PoolConfig = {
  poolStartMajorId: 'stockholm-2021',
  minTeamMajorsSince2021: 3,
  recentMajorsWindow: 4,
  minCareerMajorsForLegends: 6,
  maxGuesses: 8,
  recentHistoryCap: 20,
  minActivePoolSize: 8,
};
