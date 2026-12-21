import { test, expect } from 'vitest';
import { labels } from './copy';
test('M05 provides all six locales', () => {
  for (const values of Object.values(labels)) {
    expect(values).toHaveLength(6);
    expect(values.every((v) => v.trim())).toBe(true);
  }
});
