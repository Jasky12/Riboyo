import { I18nService } from './core/i18n/i18n.service';
import { DICTIONARIES } from './core/i18n/dictionaries';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('Riboyo i18n foundation', () => {
  const storage = new Map<string, string>();
  beforeEach(() => {
    storage.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
        removeItem: (key: string) => storage.delete(key),
      },
    });
  });
  afterEach(() => Reflect.deleteProperty(globalThis, 'localStorage'));
  it('exposes six locales and falls back to Spanish', () => {
    const service = new I18nService();
    expect(service.availableLocales()).toEqual(['es', 'en', 'fr', 'ht', 'pt', 'it']);
    expect(service.translate('technical.title')).toBe('Base técnica lista para M01');
    service.setLocale('en');
    expect(service.translate('technical.title')).toBe('Technical foundation ready for M01');

    for (const locale of service.availableLocales()) {
      service.setLocale(locale);
      expect(service.translate('technical.title')).toBeTruthy();
      expect(service.hasKey(locale, 'technical.title')).toBe(true);
    }

    service.setLocale('es');
    expect(service.translate('technical.title')).toBe('Base técnica lista para M01');
  });

  it('keeps complete translation coverage across all six locales', () => {
    const sourceKeys = Object.keys(DICTIONARIES.es).sort();
    for (const dictionary of Object.values(DICTIONARIES)) {
      expect(Object.keys(dictionary).sort()).toEqual(sourceKeys);
      for (const key of sourceKeys) expect(dictionary[key as keyof typeof dictionary]).toBeTruthy();
    }
  });

  it('formats dates using the active locale instead of a fixed browser language', () => {
    const service = new I18nService();
    const date = '2026-01-15T15:30:00.000Z';
    service.setLocale('es');
    const spanish = service.formatDate(date);
    service.setLocale('en');
    const english = service.formatDate(date);
    expect(spanish).not.toBe(english);
    expect(spanish.length).toBeGreaterThan(4);
    expect(english.length).toBeGreaterThan(4);
  });

  it('restores the persisted locale as the single active locale across all supported languages', () => {
    for (const locale of ['es', 'en', 'fr', 'ht', 'pt', 'it'] as const) {
      localStorage.setItem('riboyo-language-preference', locale);
      const restored = new I18nService();
      expect(restored.locale()).toBe(locale);
      expect(restored.availableLocales()).toContain(restored.locale());
    }
  });
});
