import { importPlan, issueLinks } from '../scripts/plan-ops.ts';
import type { Sql } from '../scripts/database.ts';
import { starter } from '../server/owner-records.ts';
import type { Seed } from '../src/model.ts';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { createPseudolocales } from '../scripts/generate-pseudolocales.ts';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import ICAL from 'ical.js';
import { openDatabase } from '../server/database.ts';
import { createDemo } from '../server/demo.ts';
import { loadInstallationFiles } from '../server/locale-files.ts';
import { createApplication } from '../server/server.ts';
import { createExportSvg, renderPdf } from '../src/exports/visual.ts';
import { withLocaleContext } from '../src/i18n/scope.ts';
import type { LocalePack } from '../src/i18n/runtime.ts';
import type { TripSnapshot } from '../src/model.ts';

const origin = 'https://wayhearth-fixture.invalid';
const now = new Date('2028-02-13T16:00:00Z');
const localeDirectory = fileURLToPath(new NodeURL('../examples/locales/', import.meta.url));
const baseConfig = JSON.parse(await readFile(new NodeURL('../examples/config-combined.json', import.meta.url), 'utf8'));

async function withInstallation(locales: string[], stays: boolean, run: (instance: {
  get: (url: string, headers?: HeadersInit) => Promise<Response>;
  links: Record<string, string>;
  packs: ReadonlyMap<string, LocalePack>;
}) => Promise<void>, options: { directory?: string; packIds?: string[] } = {}) {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-custom-locale-'));
  const data = join(folder, 'fixtures');
  try {
    const raw = JSON.stringify({ ...baseConfig,
      brand: { name: 'Hafenhaus', theme: 'open-door', artwork: false },
      modules: { trips: true, stays },
      localization: { ...baseConfig.localization, defaultLocale: locales[0], enabledLocales: locales,
        packs: locales.map(locale => ({ locale, packId: options.packIds?.[locales.indexOf(locale)] ?? locale.toLowerCase() })),
        preferenceScope: 'hafenhaus',
      },
      defaults: { ...baseConfig.defaults, timeZone: 'Europe/Berlin', currency: 'EUR' },
      calendarUidNamespace: 'hafenhaus.invalid',
    });
    const { installation, packs } = await loadInstallationFiles(raw, options.directory ?? localeDirectory);
    await withLocaleContext({ packs }, () => createDemo(data, origin, installation, now));
    const database = openDatabase(join(data, 'wayhearth.sqlite'));
    try {
      const application = createApplication({ database, installationConfig: raw, localePacks: packs, now });
      const links: Record<string, string> = JSON.parse(await readFile(join(data, 'demo-links.json'), 'utf8'));
      await run({ links, packs, get: (url, headers) => application(new Request(new URL(url, origin), { headers })) });
    } finally {
      database.close();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const displaySnapshot = (response: Response) => response.json() as Promise<TripSnapshot & { localePack?: LocalePack }>;
const font = async (name: string) => Uint8Array.from(await readFile(new NodeURL(`../public/export-fonts/${name}`, import.meta.url))).buffer;

function events(calendar: string) {
  return new ICAL.Component(ICAL.parse(calendar)).getAllSubcomponents('vevent').map(event => ({
    uid: event.getFirstPropertyValue('uid'), title: event.getFirstPropertyValue('summary'),
    start: String(event.getFirstPropertyValue('dtstart')), end: String(event.getFirstPropertyValue('dtend')),
  }));
}

test('a standalone German installation keeps routes, errors and exports in German', () => withInstallation(['de-DE'], false, async ({ get, links }) => {
  const page = await get(links.trip);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  const html = await page.text();
  assert.match(html, /<html lang="de-DE" dir="ltr"/);
  assert.match(html, /Hafenhaus/);
  assert.match(html, /Sonntag, 13\. Februar/);
  assert.match(html, /Zum Kalender hinzufügen/);
  assert.doesNotMatch(html, /data-language=|Wayhearth Trips|Go to Seattle/);
  assert.equal(Object.hasOwn(links, 'guest1'), false);

  const manifest = await get('/ui/brand/manifest-de-DE.webmanifest');
  assert.equal(manifest.status, 200);
  const { lang, dir, name } = await manifest.json() as { lang: string; dir: string; name: string };
  assert.deepEqual({ lang, dir, name }, { lang: 'de-DE', dir: 'ltr', name: 'Hafenhaus' });
  assert.equal((await get('/ui/brand/manifest-en.webmanifest')).status, 404);

  const denied = await get(links.trip + '/home?lang=en');
  assert.equal(denied.status, 404);
  assert.equal(denied.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
  assert.match(await denied.text(), /Dieser Reiseplan ist nicht verfügbar/);
  const rejected = await get('/' + 'q'.repeat(32) + '/api/snapshot?lang=de-DE');
  assert.equal(rejected.status, 404);
  assert.match(await rejected.text(), /Dieser Reiseplan ist nicht verfügbar/);

  for (const format of ['pdf', 'png']) {
    const download = await get(links.trip + '/download/' + format);
    assert.equal(download.status, 200);
    const downloadHtml = await download.text();
    assert.match(downloadHtml, new RegExp(`Deinen Reiseplan als ${format.toUpperCase()} herunterladen`));
    assert.match(downloadHtml, /Datei wird erstellt/);
  }

  const snapshot = await displaySnapshot(await get(links.trip + '/api/snapshot'));
  assert.equal(snapshot.locale, 'de-DE');
  assert.equal(snapshot.localePack?.manifest.locale, 'de-DE');
  assert.equal(snapshot.title, 'Reiseplan');
  const pdf = await renderPdf(snapshot, font);
  assert.equal(Buffer.from(pdf.subarray(0, 5)).toString(), '%PDF-');
  assert.match(Buffer.from(pdf).toString('latin1'), /\/Lang \(de-DE\)/);
  assert.ok(pdf.byteLength > 1024);
  const image = await createExportSvg(snapshot, font);
  assert.match(image.svg, /^<svg[\s>]/);

  const feed = await get(links.trip + '/calendar.ics');
  const file = await get(links.trip + '/download/calendar.ics?lang=en');
  assert.equal(feed.status, 200);
  assert.match(file.headers.get('content-disposition') ?? '', /^attachment/);
  const calendar = await feed.text();
  assert.match(calendar, /NAME;LANGUAGE=de-DE:Reiseplan/);
  assert.match(calendar, /SUMMARY;LANGUAGE=de-DE:Unterkunft/);
  const rows = events(calendar);
  assert.ok(rows.length > 0);
  assert.ok(rows.every(event => String(event.uid).endsWith('@hafenhaus.invalid')));
  assert.deepEqual(events(await file.text()), rows);
}));

test('a German and Dutch installation switches viewer language while preserving calendar identity', () => withInstallation(['de-DE', 'nl-NL'], true, async ({ get, links, packs }) => {
  const base = links.guest1;
  assert.ok(base && links.guest2 && links.trip);
  const [german, dutch, plan] = await Promise.all([
    get(base + '/home?lang=de-DE'), get(base + '/home', { Cookie: 'hafenhaus-language=nl-NL' }), get(base + '/plan?lang=nl-NL'),
  ]);
  assert.equal(german.status, 200);
  assert.equal(dutch.status, 200);
  assert.equal(plan.status, 200);
  const germanHtml = await german.text();
  const dutchHtml = await dutch.text();
  assert.match(germanHtml, /<html lang="de-DE" dir="ltr"/);
  assert.match(dutchHtml, /<html lang="nl-NL" dir="ltr"/);
  assert.match(germanHtml, /\/home\?lang=nl-NL/);
  assert.match(dutchHtml, /\/home\?lang=de-DE/);
  assert.ok(germanHtml.includes(packs.get('de-DE')!.messages['guest.homeHeading']));
  assert.ok(dutchHtml.includes(packs.get('nl-NL')!.messages['guest.homeHeading']));
  assert.doesNotMatch(dutchHtml, /Household guide|Infos zur Unterkunft/);
  assert.match(await plan.text(), /\?lang=nl-NL/);
  assert.equal((await get(links.trip + '/home?lang=nl-NL')).status, 404);

  const [deManifest, nlManifest] = await Promise.all([get('/ui/brand/manifest-de-DE.webmanifest'), get('/ui/brand/manifest-nl-NL.webmanifest')]);
  assert.equal((await deManifest.json() as { lang: string }).lang, 'de-DE');
  assert.equal((await nlManifest.json() as { lang: string }).lang, 'nl-NL');
  const route = base + '/trip/api/snapshot';
  const [de, nl] = await Promise.all([
    get(route + '?lang=de-DE').then(displaySnapshot), get(route + '?lang=nl-NL').then(displaySnapshot),
  ]);
  assert.equal(de.locale, 'de-DE');
  assert.equal(nl.locale, 'nl-NL');
  assert.equal(de.revision, nl.revision);
  assert.notEqual(de.title, nl.title);
  assert.deepEqual(de.items.map(item => item.id), nl.items.map(item => item.id));

  const feed = async (tag: 'de-DE' | 'nl-NL') => {
    const result = await get(base + '/calendar.ics?lang=' + tag);
    assert.equal(result.status, 200);
    const calendar = await result.text();
    assert.ok(calendar.includes('SUMMARY;LANGUAGE=' + tag + ':'));
    return events(calendar);
  };
  const [deEvents, nlEvents] = await Promise.all([feed('de-DE'), feed('nl-NL')]);
  assert.deepEqual(deEvents.map(({ title: _title, ...item }) => item), nlEvents.map(({ title: _title, ...item }) => item));
  assert.notDeepEqual(deEvents.map(item => item.title), nlEvents.map(item => item.title));
}));


test('independent es-419 works as the only locale in Worker KV and the native viewer', async () => {
  await withInstallation(['es-419'], false, async ({ get, links }) => {
    const page = await get(links.trip);
    const html = await page.text();
    assert.equal(page.status, 200);
    assert.match(html, /lang="es-419" dir="ltr"/);
    assert.doesNotMatch(html, /data-language=/);
    const snapshot = await displaySnapshot(await get(links.trip + '/api/snapshot'));
    assert.equal(snapshot.locale, 'es-419');
    const feed = await get(links.trip + '/calendar.ics');
    assert.match(await feed.text(), /LANGUAGE=es-419/);
  });
  const temporary = await mkdtemp(join(tmpdir(), 'wayhearth-worker-language-'));
  let runtime: Miniflare | undefined;
  try {
    const bundle = join(temporary, 'worker.mjs');
    await build({ entryPoints: [fileURLToPath(new NodeURL('../src/index.ts', import.meta.url))], outfile: bundle,
      bundle: true, format: 'esm', external: ['node:async_hooks'] });
    const config = { ...baseConfig, localization: {
      ...baseConfig.localization, defaultLocale: 'es-419', enabledLocales: ['es-419'],
      packs: [{ locale: 'es-419', packId: 'es-419' }],
    }};
    runtime = new Miniflare(convertV4MiniflareOptions({ modules: true, modulesRoot: temporary, scriptPath: bundle,
      compatibilityDate: '2026-12-16', compatibilityFlags: ['nodejs_als'],
      bindings: { INSTALLATION_CONFIG: JSON.stringify(config), PREVIEW_NOW: now.toISOString() },
      kvNamespaces: ['LOCALE_PACKS'], d1Databases: ['DB'],
    }));
    const kv = await runtime.getKVNamespace('LOCALE_PACKS');
    const read = async (name: string) => JSON.parse(await readFile(join(localeDirectory, 'es-419', name), 'utf8'));
    await kv.put('es-419', JSON.stringify({ manifest: await read('manifest.json'), messages: await read('messages.json') }));
    const manifest = await runtime.dispatchFetch(origin + '/ui/brand/manifest-es-419.webmanifest');
    assert.equal(manifest.status, 200);
    assert.equal((await manifest.json() as { lang: string }).lang, 'es-419');
    const denied = await runtime.dispatchFetch(origin + '/not-a-viewer?lang=en');
    assert.equal(denied.status, 404);
    assert.match(await denied.text(), /lang="es-419" dir="ltr"/);
    assert.equal(denied.headers.get('Cache-Control'), 'private, no-store');
    const pack = (await loadInstallationFiles(JSON.stringify(config), localeDirectory)).packs;
    const seed = withLocaleContext({ packs: pack }, () => starter('trip', {
      start: '2028-02-13', end: '2028-02-15', zone: 'Etc/UTC', 'title.es-419': 'Viaje al estuario',
      'event.es-419': 'Encuentro en la estación de Mérida',
    }, now, config.modules, config.localization).data as Seed);
    const db = await runtime.getD1Database('DB');
    const migrationDirectory = new NodeURL('../migrations/', import.meta.url);
    const ddl = await readFile(new NodeURL('0001_trips.sql', migrationDirectory), 'utf8');
    const status = await readFile(new NodeURL('0002_live_monitoring.sql', migrationDirectory), 'utf8');
    const stay = await readFile(new NodeURL('0003_guest_stays.sql', migrationDirectory), 'utf8');
    const collaboration = await readFile(new NodeURL('0004_trip_collaboration.sql', migrationDirectory), 'utf8');
    const pickup = await readFile(new NodeURL('0005_pickup_itinerary.sql', migrationDirectory), 'utf8');
    await db.batch([ddl, status, stay, collaboration, pickup].flatMap(contents => contents.trim().split(/\r?\n\s*\r?\n/).map(query => db.prepare(query))));
    const sql: Sql = { rows: async <T>(query: string, parameters: string[] = []) =>
      (await db.prepare(query).bind(...parameters).all<T>()).results };
    await importPlan(sql, seed, now);
    const audience = seed.events[0].visibility[0];
    const link = (await issueLinks(sql, seed.trip.id, [audience], origin, new Date('2028-03-01T00:00:00Z'), now))[audience]!;
    const trip = await runtime.dispatchFetch(link);
    assert.equal(trip.status, 200);
    assert.match(await trip.text(), /Encuentro en la estación de Mérida/);
    const calendar = await runtime.dispatchFetch(link + '/calendar.ics');
    assert.equal(calendar.status, 200);
    assert.ok(events(await calendar.text()).some((event) => event.title === 'Encuentro en la estación de Mérida'));
  } finally {
    await runtime?.dispose();
    await rm(temporary, { force: true, recursive: true });
  }
});

test('expanded and mixed RTL pseudolocales drive the same routes and shape actual PDF text', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-pseudolocales-'));
  try {
    await createPseudolocales(folder);
    await withInstallation(['en-XA', 'en-XB'], true, async ({ get, links }) => {
      const [ltr, rtl] = await Promise.all([get(links.trip), get(links.trip + '?lang=en-XB')]);
      assert.match(await ltr.text(), /lang="en-XA" dir="ltr"/);
      const html = await rtl.text();
      assert.match(html, /lang="en-XB" dir="rtl"/);
      assert.match(html, /Mirrored/);
      const snapshot = await displaySnapshot(await get(links.trip + '/api/snapshot?lang=en-XB'));
      const pdf = Buffer.from(await renderPdf(snapshot, font)).toString('latin1');
      assert.match(pdf, /\/Lang \(en-XB\)/);
      assert.match(pdf, /\/ToUnicode/);
      const image = await createExportSvg(snapshot, font);
      assert.match(image.svg, /<path /);
    }, { directory: folder, packIds: ['test-expanded', 'test-mixed-rtl'] });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
