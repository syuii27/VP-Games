import { describe, expect, it } from 'vitest';
import { formatRoutePath, parseRoutePath } from '../src/app/router';

describe('history router', () => {
  it('maps empty, root, unknown, and multi-segment paths to home', () => {
    expect(parseRoutePath('')).toEqual({ view: 'home' });
    expect(parseRoutePath('/')).toEqual({ view: 'home' });
    expect(parseRoutePath('/unknown-game')).toEqual({ view: 'home' });
    expect(parseRoutePath('/cs-guess')).toEqual({ view: 'home' });
    expect(parseRoutePath('/friberg/extra')).toEqual({ view: 'home' });
    expect(parseRoutePath('/__probe/extra')).toEqual({ view: 'home' });
  });

  it('maps the hidden diagnostics route to probe view', () => {
    expect(parseRoutePath('/__probe')).toEqual({ view: 'probe' });
    expect(parseRoutePath('/__PROBE/')).toEqual({ view: 'probe' });
    expect(formatRoutePath({ view: 'probe' })).toBe('/__probe');
  });

  it('maps registered game slugs to game view', () => {
    expect(parseRoutePath('/friberg')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
    expect(parseRoutePath('/Friberg/')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
  });

  it('formats routes to canonical clean paths', () => {
    expect(formatRoutePath({ view: 'home' })).toBe('/');
    expect(formatRoutePath({ view: 'game', gameId: 'cs-guess' })).toBe('/friberg');
    expect(formatRoutePath({ view: 'game', gameId: 'missing' })).toBe('/');
  });
});
