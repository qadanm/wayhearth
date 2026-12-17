import { z } from 'zod';
import { locales } from '../model.ts';

export const packId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
export const localeTag = z.string().min(2).max(64).regex(/^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/);

export function canonicalLocale(value: string | null | undefined): string | undefined {
  if (!value || !localeTag.safeParse(value).success) return;
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch {
    return;
  }
}

export function isReferenceLocale(tag: string): tag is typeof locales[number] {
  return (locales as readonly string[]).includes(tag);
}

export { referencePacks } from './reference.ts';

const plainText = z.string().trim().min(1).max(2_000).refine(
  (value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]|&(?:#\d+|#x[0-9a-f]+|[a-z]+);/iu.test(value),
  'Use plain text without control characters or direction overrides',
);

const manifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  packId,
  locale: localeTag,
  nativeName: plainText.max(80),
  displayName: plainText.max(80),
  direction: z.enum(['ltr', 'rtl']),
  format: z.strictObject({
    numberingSystem: z.string().regex(/^[a-z0-9]{3,8}$/).optional(),
    calendar: z.string().regex(/^[a-z0-9]{3,8}(?:-[a-z0-9]{3,8})*$/).optional(),
    hourCycle: z.enum(['h11', 'h12', 'h23', 'h24']).optional(),
  }).optional(),
  fontRoles: z.strictObject({
    body: z.enum(['system', 'custom']),
    display: z.enum(['system', 'custom']),
    export: z.enum(['noto-sans', 'custom']),
  }).optional(),
  messageFile: z.literal('messages.json'),
  messageFormat: z.literal('named-placeholders-v1'),
  coverage: z.literal('complete'),
  reviewStatus: z.enum(['unreviewed', 'reviewed']),
  license: z.string().min(1).max(100),
});

export type PackManifest = z.output<typeof manifestSchema>;

export function validatePackManifest(input: unknown): PackManifest {
  const manifest = manifestSchema.parse(input);
  const locale = canonicalLocale(manifest.locale);
  if (!locale || !Intl.DateTimeFormat.supportedLocalesOf([locale]).length) {
    throw new Error('The pack requires a canonical locale supported by this runtime’s ICU data.');
  }
  const supported = new Intl.DateTimeFormat(locale, { ...manifest.format }).resolvedOptions();
  if (manifest.format?.calendar !== undefined && supported.calendar !== manifest.format.calendar) {
    throw new Error('The pack calendar is unavailable in this runtime.');
  }
  if (manifest.format?.numberingSystem !== undefined && supported.numberingSystem !== manifest.format.numberingSystem) {
    throw new Error('The pack numbering system is unavailable in this runtime.');
  }
  return { ...manifest, locale };
}

/** Compare declarative messages with their caller-supplied key and parameter contract. */
export function validatePackMessages(input: unknown, contract: Readonly<Record<string, readonly string[]>>, optional: Readonly<Record<string, readonly string[]>> = {}): Record<string, string> {
  const messageKey = z.string().regex(/^[A-Za-z][A-Za-z0-9]*(?:\.[A-Za-z0-9][A-Za-z0-9-]*)*$/);
  const messages = z.record(messageKey, plainText).parse(input);
  const keys = Object.keys(contract);
  const missing = keys.filter((key) => !Object.hasOwn(messages, key));
  const unknown = Object.keys(messages).filter((key) => !Object.hasOwn(contract, key) && !Object.hasOwn(optional, key));
  if (missing.length || unknown.length) throw new Error(`Pack key mismatch. Missing ${missing.join(', ') || 'none'}. Unknown ${unknown.join(', ') || 'none'}.`);
  for (const key of Object.keys(messages)) {
    const parameters = contract[key] ?? optional[key];
    const pattern = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;
    const value = messages[key];
    const actual = new Set([...value.matchAll(pattern)].map(([, name]) => name));
    if (/[{}]/.test(value.replace(pattern, '')) || actual.size !== parameters.length || !parameters.every((name) => actual.has(name))) {
      throw new Error(`Pack message ${key} uses incorrect or unsupported placeholders.`);
    }
  }
  return messages;
}
