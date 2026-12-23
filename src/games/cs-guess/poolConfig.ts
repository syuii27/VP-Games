export interface PoolConfig {
  /** First Major included in post-2021 rules and modern honors (fixed at Stockholm 2021). */
  readonly poolStartMajorId: string;
  /** First CS2 Major used for recent-bench and modern-regular activity windows (Copenhagen 2024). */
  readonly cs2StartMajorId: string;
  /** Layer 1: Recent Major window size K for active tier-1 teams and top head coaches. */
  readonly recentMajorsWindow: number;
  /** Layer 1a: Minimum appearances in the recent K Majors for an active tier-1 team. */
  readonly minRecentTeamMajors: number;
  /** Layer 1a: Minimum Stage 2/3 (Top 16) invites in the recent K Majors for an active tier-1 team. */
  readonly minRecentStage23ForTeam: number;
  /** Layer 1b: Minimum Stage 3 (Top 8) invites in the recent K Majors for a team's head coach. */
  readonly minRecentStage3ForCoach: number;
  /** Layer 1c: Minimum CS2-era player Major appearances for an active benched/loaned player. */
  readonly benchMinCs2PlayerMajors: number;
  /** Layer 1c: Minimum post-2021 player Major appearances (alternative to Stage 3) for bench/loan buffer. */
  readonly benchMinPost2021PlayerMajors: number;
  /** Layer 1c: Minimum post-2021 actual Top-16 player Major appearances (alternative to count) for bench/loan buffer. */
  readonly benchMinTop16PlayerMajors: number;
  /** Layer 2b: Minimum career HLTV Top 20 selections for Hall of Fame (independent of Major title). */
  readonly hofMinTop20Count: number;
  /** Layer 2b: Minimum career Majors for pre-2021 player champions who also appeared in a post-2021 Major. */
  readonly hofMinCareerMajorsWithPost2021: number;
  /** Layer 3: Minimum post-2021 player Major appearances for modern Top-16 regulars. */
  readonly vetMinPost2021PlayerMajors: number;
  /** Layer 3: Minimum post-2021 actual Top-16 player Major appearances for modern Top-16 regulars. */
  readonly vetMinTop16PlayerMajors: number;
  /** Layer 3: Minimum CS2-era player Major appearances for modern Top-16 regulars. */
  readonly vetMinCs2PlayerMajors: number;
  /** Layer 3: Fallback career player Major appearances when cs2PlayerMajors is below vetMinCs2PlayerMajors. */
  readonly vetFallbackCareerPlayerMajors: number;
  /** Layer 4: Minimum player Major appearances for a Chinese club. */
  readonly cnMinPlayerMajors: number;
  /** Layer 5: Explicit namesake tribute and rare cultural-icon IDs (strictly friberg & shroud). */
  readonly featuredPlayerIds: readonly string[];
  /** Maximum guesses allowed per round. */
  readonly maxGuesses: number;
  /** Target cap for short-term anti-repeat queue; clamped to activePoolSize - 1. */
  readonly recentHistoryCap: number;
  /** Minimum acceptable active pool size enforced by dataset validation. */
  readonly minActivePoolSize: number;
}

export const DEFAULT_POOL_CONFIG: PoolConfig = {
  poolStartMajorId: 'stockholm-2021',
  cs2StartMajorId: 'copenhagen-2024',
  recentMajorsWindow: 4,
  minRecentTeamMajors: 3,
  minRecentStage23ForTeam: 1,
  minRecentStage3ForCoach: 2,
  benchMinCs2PlayerMajors: 2,
  benchMinPost2021PlayerMajors: 3,
  benchMinTop16PlayerMajors: 1,
  hofMinTop20Count: 3,
  hofMinCareerMajorsWithPost2021: 7,
  vetMinPost2021PlayerMajors: 3,
  vetMinTop16PlayerMajors: 2,
  vetMinCs2PlayerMajors: 1,
  vetFallbackCareerPlayerMajors: 5,
  cnMinPlayerMajors: 1,
  featuredPlayerIds: ['friberg', 'shroud'],
  maxGuesses: 8,
  recentHistoryCap: 20,
  minActivePoolSize: 8,
};
