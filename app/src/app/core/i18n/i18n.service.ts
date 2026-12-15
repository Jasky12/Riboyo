import { Injectable, signal } from '@angular/core';
import { DICTIONARIES } from './dictionaries';
import { EXTRA_DICTIONARIES } from './extra-dictionaries';
import { Dictionary, LocaleCode, SUPPORTED_LOCALES, TranslationKey } from './i18n.types';

const PREFERENCE_KEY = 'riboyo-language-preference';

@Injectable({ providedIn: 'root' })
export class I18nService {
  private readonly dictionaries: Record<LocaleCode, Dictionary> = DICTIONARIES;
  readonly locale = signal<LocaleCode>(this.readInitialLocale());

  translate(key: TranslationKey): string {
    return this.dictionaries[this.locale()][key]
      ?? EXTRA_DICTIONARIES[this.locale()][key]
      ?? this.dictionaries.es[key]
      ?? EXTRA_DICTIONARIES.es[key]
      ?? key;
  }

  setLocale(locale: LocaleCode): void {
    this.locale.set(locale);
    globalThis.localStorage?.setItem(PREFERENCE_KEY, locale);
  }

  hasKey(locale: LocaleCode, key: TranslationKey): boolean {
    return Boolean(this.dictionaries[locale]?.[key] ?? EXTRA_DICTIONARIES[locale]?.[key]);
  }

  availableLocales(): readonly LocaleCode[] {
    return SUPPORTED_LOCALES;
  }

  formatDate(value: string | Date): string {
    const date = value instanceof Date ? value : new Date(value);
    return new Intl.DateTimeFormat(this.locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(date);
  }

  private readInitialLocale(): LocaleCode {
    const stored = globalThis.localStorage?.getItem(PREFERENCE_KEY);
    if (this.isLocale(stored)) {
      return stored;
    }

    const detected = globalThis.navigator?.languages?.find((language) =>
      SUPPORTED_LOCALES.includes(language.split('-')[0] as LocaleCode),
    );
    const normalized = detected?.split('-')[0] as LocaleCode | undefined;
    return this.isLocale(normalized) ? normalized : 'es';
  }

  private isLocale(value: string | null | undefined): value is LocaleCode {
    return Boolean(value && SUPPORTED_LOCALES.includes(value as LocaleCode));
  }
}
