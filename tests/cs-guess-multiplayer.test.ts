import { describe, expect, it } from 'vitest';
import { computeActivePool } from '../src/games/cs-guess/engine';
import {
  CS_GUESS_MIN_SUBMIT_INTERVAL_MS,
  createCsGuessMultiplayerAdapter,
  evaluateCsGuessMatchCompletion,
  rankCsGuessStandings,
  type CsGuessMpFullState,
} from '../src/games/cs-guess/multiplayer';
import { DEFAULT_POOL_CONFIG } from '../src/games/cs-guess/poolConfig';
import { createSampleDataset } from './fixtures/csGuessFixture';

function createRngFromSequence(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    const value = values[index % values.length] ?? 0;
    index += 1;
    return value;
  };
}

describe('cs-guess multiplayer adapter', () => {
  const dataset = createSampleDataset();
  const activePool = computeActivePool(dataset, DEFAULT_POOL_CONFIG);
  const adapter = createCsGuessMultiplayerAdapter(dataset, DEFAULT_POOL_CONFIG);

  it('hides targetId and opponent guessed players during playing, even after forfeit or exhaustion, and reveals on end', () => {
    const t0 = 1_700_000_000_000;
    const initial = adapter.createInitialState({ roundDurationSec: 120, roundsTotal: 5 });
    const started = adapter.startRound(initial, {
      playerIds: ['p_a', 'p_b'],
      settings: { roundDurationSec: 120, roundsTotal: 5 },
      startDate: '2026-12-25',
      now: t0,
      rng: () => 0, // picks first active pool player
      resetMatch: true,
    });
    let state: CsGuessMpFullState = started.state;
    const targetId = state.currentRound!.targetId;
    const wrongGuesses = activePool.playerIds.filter((id) => id !== targetId);
    const guessA1 = wrongGuesses[0]!;
    const guessB1 = wrongGuesses[1]!;

    // Player A makes one wrong guess
    const resA = adapter.applyAction(state, {
      playerId: 'p_a',
      action: { kind: 'guess', playerId: guessA1 },
      now: t0 + 1000,
    });
    expect(resA.ok).toBe(true);
    if (!resA.ok) return;
    state = resA.state;

    // Rate-limit blocks rapid resubmission < 300ms
    const rapid = adapter.applyAction(state, {
      playerId: 'p_a',
      action: { kind: 'guess', playerId: guessB1 },
      now: t0 + 1000 + CS_GUESS_MIN_SUBMIT_INTERVAL_MS - 1,
    });
    expect(rapid.ok).toBe(false);

    // Player B submits a wrong guess then forfeits (must NOT see target answer yet!)
    const resB = adapter.applyAction(state, {
      playerId: 'p_b',
      action: { kind: 'guess', playerId: guessB1 },
      now: t0 + 2000,
    });
    expect(resB.ok).toBe(true);
    if (!resB.ok) return;
    state = resB.state;

    const forfeitB = adapter.applyAction(state, {
      playerId: 'p_b',
      action: { kind: 'forfeit' },
      now: t0 + 3000,
    });
    expect(forfeitB.ok).toBe(true);
    if (!forfeitB.ok) return;
    expect(forfeitB.nextPhase).toBe('playing');
    state = forfeitB.state;

    // Inspect serialized projections for Player A, forfeited Player B, and a spectator
    const viewA = adapter.projectForViewer(state, 'p_a');
    const viewB = adapter.projectForViewer(state, 'p_b');
    const viewSpec = adapter.projectForViewer(state, null);

    expect(viewA.currentRound?.targetSummary).toBeNull();
    expect(viewB.currentRound?.targetSummary).toBeNull();
    expect(viewSpec.currentRound?.targetSummary).toBeNull();
    expect(viewA.currentRound?.revealedRowsByPlayer).toBeNull();
    expect(viewB.currentRound?.revealedRowsByPlayer).toBeNull();
    expect(viewSpec.currentRound?.revealedRowsByPlayer).toBeNull();

    // Target id must not appear in ANY viewer payload during playing
    for (const view of [viewA, viewB, viewSpec]) {
      expect(JSON.stringify(view)).not.toContain(targetId);
    }
    // Player A cannot see Player B's guessed player id; Player B cannot see Player A's; spectator sees neither
    expect(JSON.stringify(viewA)).not.toContain(guessB1);
    expect(JSON.stringify(viewB)).not.toContain(guessA1);
    expect(JSON.stringify(viewSpec)).not.toContain(guessA1);
    expect(JSON.stringify(viewSpec)).not.toContain(guessB1);

    // But everyone sees compact color grids & step counts
    expect(viewSpec.currentRound?.players.find((p) => p.playerId === 'p_a')?.grids).toHaveLength(1);
    expect(viewSpec.currentRound?.players.find((p) => p.playerId === 'p_b')?.status).toBe('forfeited');

    // Player A guesses target -> round immediately ends and reveals full answer + all player rows
    const winA = adapter.applyAction(state, {
      playerId: 'p_a',
      action: { kind: 'guess', playerId: targetId },
      now: t0 + 5000,
    });
    expect(winA.ok).toBe(true);
    if (!winA.ok) return;
    expect(winA.nextPhase).toBe('round_end');
    expect(winA.state.currentRound?.winnerId).toBe('p_a');

    // Subsequent guesses in the finished round are cleanly rejected
    const lateGuess = adapter.applyAction(winA.state, {
      playerId: 'p_b',
      action: { kind: 'guess', playerId: targetId },
      now: t0 + 5100,
    });
    expect(lateGuess.ok).toBe(false);

    const revealedView = adapter.projectForViewer(winA.state, 'p_b');
    expect(revealedView.currentRound?.targetSummary?.playerId).toBe(targetId);
    expect(revealedView.currentRound?.revealedRowsByPlayer?.['p_a']).toHaveLength(2);
    expect(revealedView.currentRound?.revealedRowsByPlayer?.['p_b']).toHaveLength(1);
  });

  it('ends early on mathematical clinch (2-player BO3/BO5 and multi-player) and preserves cross-match recentTargetIds', () => {
    const t0 = 1_700_000_000_000;
    const settings = { roundDurationSec: 90 as const, roundsTotal: 3 as const };
    let state = adapter.createInitialState(settings);
    const rng = createRngFromSequence([0, 0, 0, 0]);

    // Round 1: p_a wins immediately
    const r1 = adapter.startRound(state, {
      playerIds: ['p_a', 'p_b'],
      settings,
      startDate: '2026-12-25',
      now: t0,
      rng,
      resetMatch: true,
    });
    const r1Target = r1.state.currentRound!.targetId;
    const r1Win = adapter.applyAction(r1.state, {
      playerId: 'p_a',
      action: { kind: 'guess', playerId: r1Target },
      now: t0 + 4000,
    });
    expect(r1Win.ok).toBe(true);
    if (!r1Win.ok) return;
    expect(r1Win.nextPhase).toBe('round_end'); // 1:0 with 2 left -> not clinched
    state = r1Win.state;

    // Round 2: p_a wins again -> 2:0 with 1 left -> clinched early (2 > 0 + 1)!
    const r2 = adapter.startRound(state, {
      playerIds: ['p_a', 'p_b'],
      settings,
      startDate: '2026-12-25',
      now: t0 + 10_000,
      rng,
      resetMatch: false,
    });
    const r2Target = r2.state.currentRound!.targetId;
    expect(r2Target).not.toBe(r1Target); // anti-repeat across rounds

    const r2Win = adapter.applyAction(r2.state, {
      playerId: 'p_a',
      action: { kind: 'guess', playerId: r2Target },
      now: t0 + 16_000,
    });
    expect(r2Win.ok).toBe(true);
    if (!r2Win.ok) return;
    expect(r2Win.nextPhase).toBe('match_end');
    expect(r2Win.state.matchSummary?.earlyClinch).toBe(true);
    expect(r2Win.state.matchSummary?.championId).toBe('p_a');
    expect(r2Win.state.matchSummary?.roundsPlayed).toBe(2);

    // Next match (resetMatch: true) clears scores & roundHistory but keeps recentTargetIds!
    const nextMatch = adapter.startRound(r2Win.state, {
      playerIds: ['p_a', 'p_b'],
      settings,
      startDate: '2026-12-25',
      now: t0 + 30_000,
      rng,
      resetMatch: true,
    });
    expect(nextMatch.state.matchNumber).toBe(2);
    expect(nextMatch.state.roundNumber).toBe(1);
    expect(nextMatch.state.roundHistory).toHaveLength(0);
    expect(nextMatch.state.scores['p_a']?.wins).toBe(0);
    expect(nextMatch.state.recentTargetIds).toContain(r1Target);
    expect(nextMatch.state.recentTargetIds).toContain(r2Target);
    expect(nextMatch.state.currentRound?.targetId).not.toBe(r1Target);
    expect(nextMatch.state.currentRound?.targetId).not.toBe(r2Target);
  });

  it('breaks match ties by average win guesses then average win elapsed time, and handles 0-win draws', () => {
    const ranked = rankCsGuessStandings(['p_a', 'p_b', 'p_c'], {
      p_a: { wins: 2, winGuessSum: 6, winElapsedMsSum: 20_000 }, // avg 3.0 guesses, 10s
      p_b: { wins: 2, winGuessSum: 4, winElapsedMsSum: 30_000 }, // avg 2.0 guesses -> #1
      p_c: { wins: 2, winGuessSum: 4, winElapsedMsSum: 18_000 }, // avg 2.0 guesses, 9s -> beats p_b!
    });
    expect(ranked.map((r) => r.playerId)).toEqual(['p_c', 'p_b', 'p_a']);

    // Verify mathematical clinch boundaries for 4-player 5-round and 2-player 3-round with draws
    expect(
      evaluateCsGuessMatchCompletion({
        roundNumber: 3,
        roundsTotal: 5,
        standings: [
          { playerId: 'a', wins: 3, avgWinGuesses: 2, avgWinElapsedMs: 5000 },
          { playerId: 'b', wins: 0, avgWinGuesses: null, avgWinElapsedMs: null },
        ],
        activeParticipantCount: 4,
      }),
    ).toEqual({ finished: true, earlyClinch: true });

    // 2:1 with 2 rounds left is NOT clinched (second place can reach 3)
    expect(
      evaluateCsGuessMatchCompletion({
        roundNumber: 3,
        roundsTotal: 5,
        standings: [
          { playerId: 'a', wins: 2, avgWinGuesses: 2, avgWinElapsedMs: 5000 },
          { playerId: 'b', wins: 1, avgWinGuesses: 3, avgWinElapsedMs: 6000 },
        ],
        activeParticipantCount: 4,
      }),
    ).toEqual({ finished: false, earlyClinch: false });

    // 1:0 with 1 round left (after 1 draw in 3-round match) is NOT clinched (opponent can tie 1:1)
    expect(
      evaluateCsGuessMatchCompletion({
        roundNumber: 2,
        roundsTotal: 3,
        standings: [
          { playerId: 'a', wins: 1, avgWinGuesses: 2, avgWinElapsedMs: 5000 },
          { playerId: 'b', wins: 0, avgWinGuesses: null, avgWinElapsedMs: null },
        ],
        activeParticipantCount: 2,
      }),
    ).toEqual({ finished: false, earlyClinch: false });

    // All-timeout 3-round match finishes with championId = null
    const settings = { roundDurationSec: 90 as const, roundsTotal: 3 as const };
    let drawState = adapter.createInitialState(settings);
    for (let i = 0; i < 3; i += 1) {
      const r = adapter.startRound(drawState, {
        playerIds: ['p_a', 'p_b'],
        settings,
        startDate: '2026-12-25',
        now: 1000 + i * 100_000,
        rng: () => 0,
        resetMatch: i === 0,
      });
      const timedOut = adapter.onRoundTimeout(r.state, { now: r.deadlineAt! });
      drawState = timedOut.state;
      if (i < 2) {
        expect(timedOut.nextPhase).toBe('round_end');
      } else {
        expect(timedOut.nextPhase).toBe('match_end');
        expect(drawState.matchSummary?.championId).toBeNull();
      }
    }
  });
});
