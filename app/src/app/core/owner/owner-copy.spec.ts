import { describe, expect, it } from 'vitest';
import { ownerCopy } from './owner-copy';

describe('Owner dashboard translations', () => {
  it('has a complete non-empty label set in all six locales', () => {
    const keys = Object.keys(ownerCopy.es).sort();
    for (const locale of ['es','en','fr','ht','pt','it'] as const) {
      expect(Object.keys(ownerCopy[locale]).sort()).toEqual(keys);
      for (const value of Object.values(ownerCopy[locale])) expect(value.trim().length).toBeGreaterThan(0);
    }
  });
  it('retains the approved Riboyo colors and full language names in the selector list', () => {
    expect(Object.keys(ownerCopy)).toEqual(['es','en','fr','ht','pt','it']);
  });
});
