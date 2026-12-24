import { describe, expect, it } from 'vitest';
import {
  formatRoutePath,
  parseLocationRoute,
  parsePathnameRoute,
} from '../src/app/router';

describe('history router', () => {
  it('maps empty, root, unknown, and multi-segment paths to home', () => {
    expect(parsePathnameRoute('')).toEqual({ view: 'home' });
    expect(parsePathnameRoute('/')).toEqual({ view: 'home' });
    expect(parsePathnameRoute('/unknown-game')).toEqual({ view: 'home' });
    expect(parsePathnameRoute('/friberg/extra')).toEqual({ view: 'home' });
  });

  it('maps registered game slugs and legacy ids to game view', () => {
    expect(parsePathnameRoute('/friberg')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
    expect(parsePathnameRoute('/Friberg/')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
    expect(parsePathnameRoute('/cs-guess')).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
  });

  it('supports legacy root-level hash bookmarks without letting hash override non-root paths', () => {
    expect(parseLocationRoute({ pathname: '/', hash: '#/cs-guess' })).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
    expect(parseLocationRoute({ pathname: '/', hash: '#/friberg/' })).toEqual({
      view: 'game',
      gameId: 'cs-guess',
    });
    expect(parseLocationRoute({ pathname: '/', hash: '#/unknown' })).toEqual({
      view: 'home',
    });
    expect(parseLocationRoute({ pathname: '/unknown', hash: '#/cs-guess' })).toEqual({
      view: 'home',
    });
  });

  it('formats routes to canonical clean paths', () => {
    expect(formatRoutePath({ view: 'home' })).toBe('/');
    expect(formatRoutePath({ view: 'game', gameId: 'cs-guess' })).toBe('/friberg');
    expect(formatRoutePath({ view: 'game', gameId: 'missing' })).toBe('/');
  });
});
