import { describe, expect, it } from 'vitest';
import { formatRoutePath, parseRoutePath } from '../src/app/router';

describe('history router', () => {
  it('maps empty, root, unknown, and multi-segment paths to home', () => {
    expect(parseRoutePath('')).toEqual({ view: 'home' });
    expect(parseRoutePath('/')).toEqual({ view: 'home' });
    expect(parseRoutePath('/unknown-game')).toEqual({ view: 'home' });
    expect(parseRoutePath('/cs-guess')).toEqual({ view: 'home' });
    expect(parseRoutePath('/friberg/extra')).toEqual({ view: 'home' });
    expect(parseRoutePath('/room')).toEqual({ view: 'home' });
    expect(parseRoutePath('/room/00000')).toEqual({ view: 'home' });
    expect(parseRoutePath('/room/AB2CD/extra')).toEqual({ view: 'home' });
  });

  it('maps valid /room/<code> paths to normalized room view', () => {
    expect(parseRoutePath('/room/ab2cd')).toEqual({
      view: 'room',
      roomCode: 'AB2CD',
    });
    expect(parseRoutePath('/Room/23456/')).toEqual({
      view: 'room',
      roomCode: '23456',
    });
    expect(formatRoutePath({ view: 'room', roomCode: 'AB2CD' })).toBe('/room/AB2CD');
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
