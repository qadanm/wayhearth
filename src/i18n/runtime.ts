import type { ActivityRecord } from '../stay/catalog/types.ts';
import type { PackManifest } from './registry.ts';
import { referencePacks } from './reference.ts';

export interface LocalePack {
  manifest: PackManifest;
  messages: Readonly<Record<string, string>>;
}

export interface LocaleContext {
  packs: ReadonlyMap<string, LocalePack>;
  fallbackLocale?: string;
  activities?: ReadonlyMap<string, ActivityRecord>;
  currency?: string;
}

let requestContext: (() => LocaleContext | undefined) | undefined;
let renderPack: LocalePack | undefined;

export function bindRequestLocaleContext(read: () => LocaleContext | undefined) {
  requestContext = read;
}

// The browser lays out each export synchronously after loading fonts.
// Restrict the inline pack to this call so concurrent downloads stay independent.
export function withRenderPack<T>(pack: LocalePack | undefined, render: () => T): T {
  const previous = renderPack;
  renderPack = pack;
  try { return render(); }
  finally { renderPack = previous; }
}

export function runtimePack(locale: string) {
  return renderPack?.manifest.locale === locale ? renderPack : requestContext?.()?.packs.get(locale);
}

export function installationCurrency() {
  return requestContext?.()?.currency;
}

export function installationActivities() {
  return requestContext?.()?.activities;
}

export function authoredFallbackLocale() {
  return requestContext?.()?.fallbackLocale;
}

export function packPresentation(locale: string) {
  const values = runtimePack(locale)?.manifest ?? referencePacks[locale as keyof typeof referencePacks];
  if (!values) throw new Error('No locale pack is active for this locale.');
  return values;
}

const token = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

export function packText(locale: string, key: string, values: Readonly<Record<string, string | number>> = {}): string {
  const message = runtimePack(locale)?.messages[key];
  if (message === undefined) throw new Error(`Locale pack is missing ${key}.`);
  return message.replace(token, (_, name: string) => String(values[name] ?? ''));
}

const cardinals = new Map<string, Intl.PluralRules>();

export function packPlural(locale: string, key: string, value: number, field: string): string {
  let rules = cardinals.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    cardinals.set(locale, rules);
  }
  const category = rules.select(value);
  const name = runtimePack(locale)?.messages[`${key}.${category}`] === undefined ? 'other' : category;
  const count = new Intl.NumberFormat(locale, runtimePack(locale)?.manifest.format?.numberingSystem
    ? { numberingSystem: runtimePack(locale)?.manifest.format?.numberingSystem } : undefined).format(value);
  return packText(locale, `${key}.${name}`, { [field]: count });
}

type Callable = (...args: never[]) => string;
type Methods<T> = Partial<{ [K in keyof T as T[K] extends Callable ? K : never]: T[K] }>;

const preparedCopy = new WeakMap<LocalePack, Map<string, unknown>>();

export function packedCopy<T extends object>(locale: string, namespace: string, reference: T, methods: Methods<T> = {}): T {
  const pack = runtimePack(locale);
  if (!pack) throw new Error('No locale pack is active for this locale.');
  let cached = preparedCopy.get(pack);
  if (!cached) {
    cached = new Map();
    preparedCopy.set(pack, cached);
  }
  if (cached.has(namespace)) return cached.get(namespace) as T;
  function convert(value: unknown, path: string): unknown {
    if (typeof value === 'string') return packText(locale, path);
    if (Array.isArray(value)) return value.map((entry, index) => convert(entry, `${path}.${index}`));
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, convert(entry, `${path}.${key}`)]));
    }
    return value;
  }
  const copy = Object.fromEntries(Object.entries(reference).map(([key, value]) => [
    key, typeof value === 'function' ? methods[key as keyof Methods<T>] ?? value : convert(value, `${namespace}.${key}`),
  ])) as T;
  cached.set(namespace, copy);
  return copy;
}
