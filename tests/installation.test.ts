import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import {
  defaultInstallation, localePreferenceCookie, parseInstallation, preferenceFromCookie, readInstallation, selectLocale,
} from '../src/installation.ts';
import { buildLocalePack } from '../src/i18n/pack-contract.ts';
import { canonicalLocale, validatePackManifest, validatePackMessages } from '../src/i18n/registry.ts';

function example(name: string) {
  return JSON.parse(readFileSync(new URL(`../examples/config-${name}.json`, import.meta.url), 'utf8'));
}

test('installation examples enable only their selected modules and complete reference locales', () => {
  const trips = parseInstallation(example('trips-only'));
  const stays = parseInstallation(example('stays-only'));
  assert.deepEqual(trips.modules, { trips: true, stays: false });
  assert.deepEqual(stays.modules, { trips: false, stays: true });
  assert.equal(selectLocale(trips, { explicit: 'de-DE' }), 'en');
  assert.equal(selectLocale(stays, { explicit: 'en' }), 'en');
  assert.deepEqual(parseInstallation(example('combined')).modules, { trips: true, stays: true });
  assert.equal(stays.calendarUidNamespace, 'wayhearth.invalid');
});

test('installation rejects invalid module, locale, provider, embed, identity and privacy settings', () => {
  const config = example('combined');
  const reject = (overrides: Record<string, unknown>, reason: RegExp) => assert.throws(
    () => parseInstallation({ ...config, ...overrides }), reason,
  );
  reject({ modules: { trips: false, stays: false } }, /Enable at least one module/);
  reject({ localization: { ...config.localization, enabledLocales: ['en', 'DE-de', 'de-DE'] } }, /distinct/);
  reject({ localization: { ...config.localization, enabledLocales: ['de-DE'] } }, /default locale/);
  reject({ localization: { ...config.localization, enabledLocales: ['en', 'de'] } }, /custom locale needs a pack ID/);
  reject({ localization: { ...config.localization, packs: [{ locale: 'en', packId: 'de-de' }, { locale: 'de-DE', packId: 'en' }] } }, /match an enabled locale/);
  reject({ providers: { mode: 'manual', enabled: ['nws'] } }, /configured mode/);
  reject({ privacy: { ...config.privacy, allowExternalEmbeds: true, allowedEmbedOrigins: ['https://demo.example.org'] } }, /embedding is unavailable/);
  reject({ privacy: { ...config.privacy, telemetry: true } }, /telemetry/);
  reject({ brand: { ...config.brand, name: '<script>' } }, /plain display text/);
  reject({ calendarUidNamespace: 'https://example.org' }, /ASCII DNS hostname/);
  reject({ defaults: { ...config.defaults, timeZone: '+01:00' } }, /IANA time zone/);
  reject({ defaults: { ...config.defaults, currency: 'ZZZ' } }, /ISO 4217/);
  reject({ secret: 'unused' }, /Unrecognized key/);
  assert.equal(parseInstallation({ ...config, calendarUidNamespace: 'calendar.example.org' }).calendarUidNamespace, 'calendar.example.org');
  assert.throws(() => readInstallation(''), /valid JSON/);
  assert.throws(() => readInstallation(' '.repeat(64_001)), /exceeds/);
});

test('custom branding validates contrast and accepts a small metadata-free PNG only', () => {
  const exampleBrand = parseInstallation(example('custom'));
  assert.equal(exampleBrand.brand.labels?.['trips.en'], 'Willow Trips');
  assert.equal(exampleBrand.brand.lightAccent, '#214258');
  const logo = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVcoAAAAASUVORK5CYII=';
  const config = { ...defaultInstallation, brand: { ...defaultInstallation.brand, logoPng: logo } };
  assert.equal(parseInstallation(config).brand.logoPng, logo);
  assert.throws(() => parseInstallation({ ...config, brand: { ...config.brand, logoPng: logo.slice(0, -8) } }), /PNG/);
  assert.throws(() => parseInstallation({ ...config, brand: { ...config.brand, lightAccent: '#F0F0F0' } }), /4.5:1 contrast/);
});

test('locale selection is scoped, canonical and explicit before optional browser negotiation', () => {
  const readExample = (name: string) => JSON.parse(readFileSync(new URL(`../examples/locales/de-de/${name}.json`, import.meta.url), 'utf8'));
  const pack = buildLocalePack(readExample('manifest'), readExample('messages'));
  const config = parseInstallation({
    ...defaultInstallation,
    localization: { ...defaultInstallation.localization, enabledLocales: ['en','de-DE'], packs: [{ locale: 'de-DE', packId: 'de-de' }], initialLocalePolicy: 'browser-preference', preferenceScope: 'example' },
  }, new Map([['de-DE', pack]]));
  assert.equal(localePreferenceCookie(config), 'example-language');
  assert.equal(preferenceFromCookie(config, 'other-language=en; example-language=de-DE'), 'de-DE');
  assert.equal(preferenceFromCookie(config, 'unrelated-example-language=de-DE'), undefined);
  assert.equal(selectLocale(config, { explicit: 'DE-de', preference: 'en' }), 'de-DE');
  assert.equal(selectLocale(config, { explicit: 'fr', preference: 'de-DE' }), 'en');
  assert.equal(selectLocale(config, { preference: 'de-DE', usePreference: false }), 'en');
  assert.equal(selectLocale(config, { preference: 'en', acceptLanguage: 'de-DE' }), 'en');
  assert.equal(selectLocale(config, { acceptLanguage: 'en;q=0.4,de-DE;q=0.9' }), 'de-DE');
  assert.equal(selectLocale(config, { acceptLanguage: 'de-DE;q=0,fr;q=0.9,en;q=0.2' }), 'en');
  assert.equal(selectLocale(defaultInstallation, { acceptLanguage: 'de-DE' }), 'en');
});

test('external pack tooling verifies an ICU-supported tag and exact keys and placeholders', () => {
  assert.equal(canonicalLocale('ja-jp'), 'ja-JP');
  assert.equal(canonicalLocale('de_DE'), undefined);
  const manifest = {
    schemaVersion: 1, packId: 'review-ja', locale: 'ja-jp', nativeName: '日本語', displayName: 'Japanese', direction: 'ltr',
    format: { calendar: 'gregory', numberingSystem: 'latn' }, messageFile: 'messages.json', messageFormat: 'named-placeholders-v1',
    coverage: 'complete', reviewStatus: 'unreviewed', license: 'MIT',
  } as const;
  assert.equal(validatePackManifest(manifest).locale, 'ja-JP');
  assert.throws(() => validatePackManifest({ ...manifest, locale: 'zz-ZZ' }), /runtime’s ICU data/);
  assert.throws(() => validatePackManifest({ ...manifest, messageFile: '../messages.json' }));
  const contract = { 'guest.welcome': ['name'], 'guest.home': [] };
  assert.deepEqual(validatePackMessages({ 'guest.welcome': 'ようこそ、{name}さん', 'guest.home': 'ホーム' }, contract), {
    'guest.welcome': 'ようこそ、{name}さん', 'guest.home': 'ホーム',
  });
  assert.throws(() => validatePackMessages({ 'guest.welcome': 'ようこそ', 'guest.home': 'ホーム' }, contract), /placeholders/);
  assert.throws(() => validatePackMessages({ 'guest.welcome': 'ようこそ、{name}さん', 'guest.wrong': '不明' }, contract), /key mismatch/);
});
