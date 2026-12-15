import { I18nService } from './core/i18n/i18n.service';
import { describe, expect, it } from 'vitest';

describe('Riboyo i18n foundation', () => {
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
});
