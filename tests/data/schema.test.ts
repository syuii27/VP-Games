import { describe, expect, it } from 'vitest';
import { RosterMetaSchema } from '../../src/games/cs-guess/schema';

describe('cs-guess roster schema skeleton', () => {
  it('accepts valid roster metadata', () => {
    const result = RosterMetaSchema.safeParse({ dataAsOf: 'shanghai-2024' });
    expect(result.success).toBe(true);
  });

  it('rejects missing or empty dataAsOf', () => {
    expect(RosterMetaSchema.safeParse({}).success).toBe(false);
    expect(RosterMetaSchema.safeParse({ dataAsOf: '' }).success).toBe(false);
  });
});
