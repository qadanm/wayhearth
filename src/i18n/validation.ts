import { z } from 'zod';
import { locales } from '../model.ts';
import type { Locale, Localized } from '../model.ts';
import { canonicalLocale } from './registry.ts';

const bidiControls = /[\u202a-\u202e\u2066-\u2069]/u;

export interface AuthoredLocales {
  enabledLocales: readonly Locale[];
  defaultLocale?: Locale;
  authoredContentPolicy?: 'strict' | 'explicit-fallback';
}

export function authoredTags(options?: AuthoredLocales) {
  const tags = options?.enabledLocales ?? locales;
  const required = options?.authoredContentPolicy === 'explicit-fallback' ? [options.defaultLocale ?? tags[0]] : tags;
  if (!tags.length || new Set(tags).size !== tags.length || tags.some(tag => canonicalLocale(tag) !== tag) ||
    (options?.defaultLocale && !tags.includes(options.defaultLocale))) {
    throw new Error('Authored content requires distinct canonical locales and an enabled default locale.');
  }
  return required;
}

export const authoredLocale = z.string().min(2).max(64).transform((value, context) => {
  const canonical = canonicalLocale(value);
  if (canonical) return canonical;
  context.addIssue({ code: 'custom', message: 'Use a well-formed BCP 47 locale tag.' });
  return z.NEVER;
});

export function authoredPublicCopy(text: z.ZodType<string>, options?: AuthoredLocales) {
  const required = authoredTags(options);
  const plain = text.refine((value) => !bidiControls.test(value), 'Provide plain text without direction controls');
  return z.record(z.string(), z.unknown()).transform((value, context): Localized => {
    const translations = new Map<Locale, string>();
    const seen = new Set<Locale>();
    for (const [key, copy] of Object.entries(value)) {
      const tag = canonicalLocale(key);
      if (!tag || seen.has(tag)) {
        context.addIssue({ code: 'custom', path: [key], message: 'Use a distinct BCP 47 locale tag.' });
        continue;
      }
      seen.add(tag);
      if (copy === '' && !required.includes(tag)) continue;
      const result = plain.safeParse(copy);
      if (result.success) translations.set(tag, result.data);
      else for (const issue of result.error.issues) {
        context.addIssue({ code: 'custom', path: [tag], message: issue.message });
      }
    }
    for (const tag of required) {
      if (!seen.has(tag)) context.addIssue({ code: 'custom', path: [tag], message: 'Provide this required translation.' });
    }
    return Object.fromEntries([...translations].sort(([a], [b]) => a.localeCompare(b, 'en')));
  });
}

export function referencePublicCopy(text: z.ZodType<string>) {
  return authoredPublicCopy(text);
}
