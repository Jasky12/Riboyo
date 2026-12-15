export const SUPPORTED_LOCALES = ['es', 'en', 'fr', 'ht', 'pt', 'it'] as const;

export type LocaleCode = (typeof SUPPORTED_LOCALES)[number];

export type TranslationKey =
  | 'technical.eyebrow'
  | 'technical.title'
  | 'technical.subtitle'
  | 'technical.description'
  | 'technical.server'
  | 'technical.serverOnline'
  | 'technical.serverOffline'
  | 'technical.serverChecking'
  | 'technical.serverVersion'
  | 'technical.serverUpdated'
  | 'technical.language'
  | 'technical.company'
  | 'technical.branch'
  | 'technical.probes'
  | 'technical.noProbes'
  | 'technical.refresh'
  | 'technical.createProbe'
  | 'technical.probeLabel'
  | 'technical.probePlaceholder'
  | 'technical.probeCreated'
  | 'technical.loading'
  | 'technical.error'
  | 'technical.networkNote'
  | 'technical.stage';

export type Dictionary = Record<TranslationKey, string>;
