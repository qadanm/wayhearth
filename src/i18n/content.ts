import type { Locale, Localized } from '../model.ts';

export function resolveContent(value: Localized | undefined, locale: Locale, fallbackLocale?: Locale) {
  if (!value) return;
  for (const tag of [locale, fallbackLocale]) {
    if (tag && Object.hasOwn(value, tag) && value[tag]?.trim()) return { text: value[tag], locale: tag };
  }
}
