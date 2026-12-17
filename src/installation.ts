import { localePreferenceCookie } from './i18n/reference.ts';
export { localePreferenceCookie } from './i18n/reference.ts';
import { z } from 'zod';
import { canonicalLocale, isReferenceLocale, localeTag, packId, referencePacks } from './i18n/registry.ts';
import type { Locale } from './model.ts';
import type { LocalePack } from './i18n/runtime.ts';

const displayText = z.string().trim().min(1).max(100).refine(
  (value) => !/[\p{Cc}\u202a-\u202e\u2066-\u2069<>]/u.test(value),
  'Use plain display text without markup or direction overrides',
);
const hex = z.string().regex(/^#[0-9a-f]{6}$/i, 'Use a six-digit hexadecimal color');
const png = z.string().min(44).max(40_000).regex(/^[A-Za-z0-9+/]+={0,2}$/).refine((value) => {
  try {
    const bytes = Uint8Array.from(atob(value), (byte) => byte.charCodeAt(0));
    if (bytes.length < 57 || [137, 80, 78, 71, 13, 10, 26, 10].some((byte, i) => bytes[i] !== byte)) return false;
    const data = new DataView(bytes.buffer);
    const width = data.getUint32(16);
    const height = data.getUint32(20);
    if (data.getUint32(8) !== 13 || data.getUint32(12) !== 0x49484452 ||
      width === 0 || width !== height || width > 512 || value.length % 4 !== 0) return false;
    const allowed = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'sRGB', 'gAMA', 'cHRM', 'pHYs']);
    let seenData = false;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = data.getUint32(offset);
      const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
      if (!allowed.has(type) || (type === 'IHDR' && offset !== 8)) return false;
      offset += length + 12;
      if (offset > bytes.length) return false;
      if (type === 'IDAT' && length > 0) seenData = true;
      if (type === 'IEND') return seenData && length === 0 && offset === bytes.length;
    }
    return false;
  } catch { return false; }
}, 'Use a square base64-encoded PNG of up to 512 pixels and 30 kB');

function contrast(first: string, second: string) {
  const luminance = (color: string) => {
    const linear = [1, 3, 5].map((index) => {
      const value = Number.parseInt(color.slice(index, index + 2), 16) / 255;
      return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    });
    return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
  };
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (high + .05) / (low + .05);
}

const currencies = new Set(Intl.supportedValuesOf('currency'));
const provider = z.enum(['aeroapi', 'routes', 'nws']);
const asciiHostname = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const webOrigin = z.url().max(253).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && value === url.origin;
  } catch {
    return false;
  }
}, 'Use an exact HTTPS origin without credentials, path, query or fragment');

function distinct<T>(values: T[]) {
  return values.length === new Set(values).size;
}

export const installationSchema = z.strictObject({
  $schema: z.string().max(2048).optional(),
  schemaVersion: z.literal(1),
  brand: z.strictObject({
    name: displayText.max(80),
    theme: packId,
    appearance: z.enum(['system', 'light', 'dark']).optional(),
    showCredit: z.boolean().optional(),
    artwork: z.boolean().optional(),
    logoAssetId: packId.optional(),
    logoPng: png.optional(),
    lightAccent: hex.optional(),
    darkAccent: hex.optional(),
    labels: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9.-]{0,63}$/), displayText)
      .refine((entries) => Object.keys(entries).length <= 64, 'Provide at most 64 labels').optional(),
  }),
  modules: z.strictObject({ trips: z.boolean(), stays: z.boolean() }),
  localization: z.strictObject({
    defaultLocale: localeTag,
    enabledLocales: z.array(localeTag).min(1).max(16),
    initialLocalePolicy: z.enum(['configured-default', 'browser-preference']),
    authoredContentPolicy: z.enum(['strict', 'explicit-fallback']),
    packs: z.array(z.strictObject({ locale: localeTag, packId })).max(16).optional(),
    preferenceScope: packId.optional(),
  }),
  defaults: z.strictObject({
    timeZone: z.string().max(80).refine((value) => {
      if (!/^(?:UTC|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)+)$/.test(value)) return false;
      try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; }
    }, 'Use an IANA time zone'),
    currency: z.string().regex(/^[A-Z]{3}$/).refine((value) => currencies.has(value), 'Use a supported ISO 4217 currency'),
    units: z.enum(['metric', 'imperial']),
    linkTtlDays: z.number().int().min(1).max(3650),
  }),
  privacy: z.strictObject({
    viewerAccess: z.literal('read-only-capability'),
    viewerIndexing: z.literal(false),
    telemetry: z.literal(false),
    allowExternalEmbeds: z.boolean(),
    privateContentOffline: z.literal(false),
    allowedEmbedOrigins: z.array(webOrigin).max(16).refine(distinct).optional(),
  }),
  providers: z.strictObject({ mode: z.enum(['manual', 'fixture', 'configured']), enabled: z.array(provider).refine(distinct) }),
  catalogs: z.array(packId).max(8).refine(distinct).optional(),
  calendarUidNamespace: z.string().max(253).regex(asciiHostname, 'Use a lowercase ASCII DNS hostname for calendar identity').optional(),
});

type Input = z.output<typeof installationSchema>;
export type InstallationConfig = Omit<Input, 'localization' | 'calendarUidNamespace'> & {
  calendarUidNamespace: string;
  localization: Omit<Input['localization'], 'defaultLocale' | 'enabledLocales' | 'packs'> & {
    defaultLocale: Locale;
    enabledLocales: Locale[];
    packs?: { locale: Locale; packId: string }[];
  };
};

function normalizedLocale(value: string): Locale {
  const canonical = canonicalLocale(value);
  if (!canonical) throw new Error('Choose a canonical BCP 47 locale.');
  return canonical;
}

export function localePackRequirements(input: unknown) {
  const { localization } = installationSchema.parse(input);
  const external = localization.enabledLocales.map(normalizedLocale).filter((locale) => !isReferenceLocale(locale));
  return external.map((locale) => {
    const selection = localization.packs?.find((pack) => canonicalLocale(pack.locale) === locale);
    if (!selection) throw new Error('Each custom locale needs a pack ID.');
    return { locale, packId: selection.packId };
  });
}

export function parseInstallation(input: unknown, availablePacks: ReadonlyMap<string, LocalePack> = new Map()): InstallationConfig {
  const config = installationSchema.parse(input);
  const { modules, localization, privacy, providers } = config;
  if (!modules.trips && !modules.stays) throw new Error('Enable at least one module.');
  if (config.brand.theme !== 'open-door') throw new Error('Choose the installed open-door theme.');
  for (const [accent, surfaces] of [
    [config.brand.lightAccent, ['#f7f5ee', '#fffefa', '#e8eee2']],
    [config.brand.darkAccent, ['#141d18', '#1b2720', '#25382d']],
  ] as const) {
    if (accent && surfaces.some((surface) => contrast(accent, surface) < 4.5)) {
      throw new Error('The configured accent needs 4.5:1 contrast against the theme backgrounds.');
    }
  }
  const defaultLocale = normalizedLocale(localization.defaultLocale);
  const enabledLocales = localization.enabledLocales.map(normalizedLocale);
  if (!distinct(enabledLocales) || !enabledLocales.includes(defaultLocale)) {
    throw new Error('Enabled locales must be distinct after canonicalization and include the default locale.');
  }
  const packs = localization.packs?.map((pack) => ({ ...pack, locale: normalizedLocale(pack.locale) }));
  if (packs && (!distinct(packs.map(({ locale }) => locale)) || packs.some(({ locale, packId: selected }) =>
    !enabledLocales.includes(locale) || (isReferenceLocale(locale) && referencePacks[locale].packId !== selected),
  ))) throw new Error('Each explicit pack must match an enabled locale.');
  for (const { locale, packId: selected } of localePackRequirements(config)) {
    const pack = availablePacks.get(locale);
    if (!pack || pack.manifest.locale !== locale || pack.manifest.packId !== selected) {
      throw new Error('Choose a locale with a complete installed pack.');
    }
  }
  if (privacy.allowExternalEmbeds) throw new Error('External embedding is unavailable in this runtime.');
  if (privacy.allowedEmbedOrigins?.length) throw new Error('Clear embed origins while external embedding is disabled.');
  if (providers.mode !== 'configured' && providers.enabled.length) throw new Error('Enable providers only in configured mode.');
  if (!modules.stays && config.catalogs?.length) throw new Error('Activity catalogs require the Stays module.');
  if (!modules.trips && providers.enabled.length) throw new Error('Scheduled provider adapters require the Trips module.');
  return { ...config, calendarUidNamespace: config.calendarUidNamespace ?? 'wayhearth.invalid', localization: { ...localization, defaultLocale, enabledLocales, packs } };
}

export const defaultInstallation = parseInstallation({
  schemaVersion: 1,
  brand: { name: 'Wayhearth', theme: 'open-door', appearance: 'system' },
  modules: { trips: true, stays: true },
  localization: { defaultLocale: 'en', enabledLocales: ['en'], initialLocalePolicy: 'configured-default', authoredContentPolicy: 'strict', preferenceScope: 'wayhearth' },
  defaults: { timeZone: 'Etc/UTC', currency: 'USD', units: 'metric', linkTtlDays: 30 },
  privacy: { viewerAccess: 'read-only-capability', viewerIndexing: false, telemetry: false, allowExternalEmbeds: false, privateContentOffline: false },
  providers: { mode: 'manual', enabled: [] },
});

export function readInstallation(raw?: string, fallback = defaultInstallation, availablePacks?: ReadonlyMap<string, LocalePack>): InstallationConfig {
  if (raw === undefined) return fallback;
  if (raw.length > 64_000) throw new Error('Installation configuration exceeds 64,000 characters.');
  let input: unknown;
  try { input = JSON.parse(raw); } catch { throw new Error('Installation configuration must be valid JSON.'); }
  return parseInstallation(input, availablePacks);
}

export function preferenceFromCookie(config: InstallationConfig, cookieHeader: string | null) {
  const name = localePreferenceCookie(config) + '=';
  return cookieHeader?.split(';').map((entry) => entry.trim()).find((entry) => entry.startsWith(name))?.slice(name.length);
}

function browserPreference(acceptLanguage: string, enabledLocales: readonly Locale[]): Locale | undefined {
  const ranges = acceptLanguage.slice(0, 4096).split(',').flatMap((range) => {
    const [tag, quality = 'q=1', ...extras] = range.trim().split(';').map((part) => part.trim());
    if (extras.length || !/^q=(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(quality)) return [];
    const canonical = canonicalLocale(tag);
    const weight = Number(quality.slice(2));
    return canonical ? [{ canonical, weight }] : [];
  }).sort((first, second) => second.weight - first.weight);
  const rejected = new Set(ranges.filter(({ weight }) => weight === 0).map(({ canonical }) => canonical));
  for (const { canonical, weight } of ranges) {
    if (weight === 0) break;
    const exact = enabledLocales.find((locale) => locale === canonical && !rejected.has(locale));
    const language = canonical.split('-')[0];
    const preferred = exact ?? enabledLocales.find((locale) => locale.split('-')[0] === language && !rejected.has(locale) && !rejected.has(language));
    if (preferred) return preferred;
  }
}

export function selectLocale(config: InstallationConfig, options: {
  explicit?: string | null;
  preference?: string | null;
  acceptLanguage?: string | null;
  usePreference?: boolean;
} = {}): Locale {
  const { defaultLocale, enabledLocales, initialLocalePolicy } = config.localization;
  const explicit = canonicalLocale(options.explicit);
  if (explicit && enabledLocales.includes(explicit)) return explicit;
  if (options.explicit != null || options.usePreference === false) return defaultLocale;
  const saved = canonicalLocale(options.preference);
  if (saved && enabledLocales.includes(saved)) return saved;
  if (initialLocalePolicy === 'browser-preference' && options.acceptLanguage) {
    return browserPreference(options.acceptLanguage, enabledLocales) ?? defaultLocale;
  }
  return defaultLocale;
}
