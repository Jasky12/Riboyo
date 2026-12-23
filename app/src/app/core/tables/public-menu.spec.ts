import { expect, test } from 'vitest';
import { texts, matches, convert, type Product } from './public-menu-data';
test('M06 six languages and original fallback', () => {
  for (const row of texts) expect(row.filter(Boolean)).toHaveLength(6);
  const p = {
    name: 'Salmón',
    description: 'Limón',
    translations: { en: { name: 'Fish', description: 'Lemon' } },
  } as Product;
  expect(matches(p, 'it', 'salmon')).toBe(true);
  expect(matches(p, 'en', ' lemon ')).toBe(true);
  expect(matches(p, 'fr', 'fish')).toBe(false);
});
test('M06 demo currency conversion preserves original amounts', () => {
  expect(convert(9500, 'CLP', 'USD')).toBe(10);
  expect(convert(10, 'USD', 'CLP')).toBe(9500);
});
