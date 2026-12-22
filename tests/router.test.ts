import { describe, expect, it } from 'vitest';
import { formatHashRoute, parseHashRoute } from '../src/app/router';

describe('hash router', () => {
  it('maps empty, root, and unknown hashes to home', () => {
    expect(parseHashRoute('')).toEqual({ view: 'home' });
    expect(parseHashRoute('#/')).toEqual({ view: 'home' });
    expect(parseHashRoute('#/unknown-game')).toEqual({ view: 'home' });
  });

  it('maps registered game hashes to game view', () => {
    expect(parseHashRoute('#/cs-guess')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
  });

  it('formats routes back to hash strings', () => {
    expect(formatHashRoute({ view: 'home' })).toBe('#/');
    expect(formatHashRoute({ view: 'game', gameId: 'cs-guess' })).toBe('#/cs-guess');
  });
});
