import { describe, expect, it } from 'vitest';
import { menuCopy, menuLocales } from './menu-copy';

describe('M04 menu copy', () => {
  it('keeps all six locales available', () => {
    expect(Object.keys(menuCopy).sort()).toEqual(['en', 'es', 'fr', 'ht', 'it', 'pt']);
    expect(Object.keys(menuLocales).sort()).toEqual(['en', 'es', 'fr', 'ht', 'it', 'pt']);
  });
  it('provides core catalog labels in each locale', () => {
    for (const copy of Object.values(menuCopy)) expect(copy.title && copy.products && copy.newProduct && copy.save).toBeTruthy();
  });
});
