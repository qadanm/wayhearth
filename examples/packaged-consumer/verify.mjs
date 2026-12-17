import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { createViewer } from '@qadanm/wayhearth';

const text = {
  en: { trip: 'A weekend at Linden Room', event: 'Meet in the reading room', stay: 'Linden Room guest guide', area: 'Willow district', guest: 'Nora' },
  'de-DE': { trip: 'Ein Wochenende im Lindenzimmer', event: 'Treffen im Lesesaal', stay: 'Gäste im Lindenzimmer', area: 'Lindenviertel', guest: 'Nora' },
  'es-419': { trip: 'Un fin de semana en Casa del Tilo', event: 'Reunión en la sala de lectura', stay: 'Estadía en Casa del Tilo', area: 'Barrio del Sauce', guest: 'Nora' },
  'nl-NL': { trip: 'Een weekend in het Lindenhuis', event: 'Afspreken in de leeszaal', stay: 'Logeren in het Lindenhuis', area: 'Wilgenwijk', guest: 'Nora' },
};
const bins = resolve('node_modules/.bin');
const fixture = await mkdtemp(join(process.cwd(), '.linden-private-'));
const localeRoot = process.env.WAYHEARTH_EXAMPLE_LOCALES ? resolve(process.env.WAYHEARTH_EXAMPLE_LOCALES) : null;
const catalogRoot = process.env.WAYHEARTH_EXAMPLE_CATALOGS ? resolve(process.env.WAYHEARTH_EXAMPLE_CATALOGS) : null;
const packs = {};
if (localeRoot) {
  for (const entry of await readdir(localeRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const pack = JSON.parse(await readFile(join(localeRoot, entry.name, 'manifest.json'), 'utf8'));
    assert.equal(pack.packId, entry.name);
    packs[pack.locale] = { locale: pack.locale, packId: pack.packId, direction: pack.direction };
  }
  for (const locale of ['de-DE', 'nl-NL', 'es-419']) assert.ok(packs[locale], `Install the ${locale} example pack.`);
}

const wait = (ms) => new Promise((settled) => setTimeout(settled, ms));
const timeZone = 'Europe/Zurich';
const today = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const date = (daysFromNow) => new Date(Date.parse(today) + daysFromNow * 86_400_000).toISOString().slice(0, 10);
const suffix = (locale) => locale === 'en' ? 'En' : `.${locale}`;
const translations = (locales, names) => Object.fromEntries(locales.flatMap((locale) =>
  Object.entries(names).map(([field, value]) => [field + suffix(locale), text[locale][value]])));

async function openPort() {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise((done) => socket.close(done));
  return port;
}

async function ready(origin) {
  for (let turn = 0; turn < 50; turn += 1) {
    if ((await fetch(origin + '/healthz').catch(() => null))?.ok) return;
    await wait(100);
  }
  throw new Error('The packaged service did not become healthy.');
}

async function verifyInstall(name, locales, { trips = true, stays = false, catalog, sharedGuests = false } = {}) {
  const instance = join(fixture, name);
  await mkdir(instance, { mode: 0o700 });
  const port = await openPort();
  const origin = `http://127.0.0.1:${port}`;
  const env = {
    PATH: process.env.PATH, WAYHEARTH_DATA_DIR: instance, WAYHEARTH_PORT: String(port), WAYHEARTH_ORIGIN: origin,
    WAYHEARTH_CONFIG: join(instance, 'installation.json'), ...(localeRoot ? { WAYHEARTH_LOCALES: localeRoot } : {}),
    ...(catalog ? { WAYHEARTH_CATALOGS: catalogRoot } : {}),
  };
  const installation = {
    schemaVersion: 1,
    brand: { name: 'Linden Room', theme: 'open-door', appearance: 'dark', artwork: false, lightAccent: '#214258', darkAccent: '#BDDDF0' },
    modules: { trips, stays },
    ...(catalog ? { catalogs: [catalog.id] } : {}),
    localization: {
      defaultLocale: locales[0], enabledLocales: locales, initialLocalePolicy: 'configured-default',
      authoredContentPolicy: 'strict', preferenceScope: `linden-${name}`,
      ...(locales.some((locale) => packs[locale]) ? { packs: locales.filter((locale) => packs[locale]).map((locale) => ({ locale, packId: packs[locale].packId })) } : {}),
    },
    defaults: { timeZone, currency: 'CHF', units: 'metric', linkTtlDays: 14 },
    privacy: { viewerAccess: 'read-only-capability', viewerIndexing: false, telemetry: false, allowExternalEmbeds: false, privateContentOffline: false },
    providers: { mode: 'manual', enabled: [] }, calendarUidNamespace: 'linden-room.invalid',
  };
  await writeFile(env.WAYHEARTH_CONFIG, JSON.stringify(installation, null, 2), { mode: 0o600 });
  const init = spawnSync(join(bins, 'wayhearth'), ['init-owner'], { env, encoding: 'utf8' });
  assert.equal(init.status, 0, 'Packaged CLI must provision the owner key.');
  const key = (await readFile(join(instance, 'owner.key'), 'utf8')).trim();
  const server = spawn(join(bins, 'wayhearth-server'), { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let bootMessages = '';
  server.stderr.on('data', (chunk) => { bootMessages += chunk; });
  try {
    await ready(origin);
    const firstLanguage = locales[0];
    const beforeSignIn = await fetch(origin + '/owner');
    assert.match(await beforeSignIn.text(), new RegExp(`<html lang="${firstLanguage}"`));
    const header = { Origin: origin, 'Content-Type': 'application/json' };
    const login = await fetch(origin + '/owner/v1', {
      method: 'POST', headers: header, body: JSON.stringify({ action: 'sign-in', key }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';', 1)[0];
    const { csrf } = await login.json();
    const request = async (body, expected = 200) => {
      const response = await fetch(origin + '/owner/v1', {
        method: 'POST', headers: { ...header, Cookie: cookie }, body: JSON.stringify({ ...body, csrf }),
      });
      assert.equal(response.status, expected, `Unexpected HTTP response to ${body.action}/${body.kind ?? ''}.`);
      return response.json();
    };
    const tripRequest = {
      action: 'create', kind: 'trip', start: date(sharedGuests ? 1 : 0), end: date(2), zone: timeZone,
      ...translations(locales, { title: 'trip', event: 'event' }),
    };
    const links = {};
    let tripScope;
    if (trips) {
      const { records } = await request(tripRequest);
      const trip = records.find((record) => record.kind === 'trip');
      assert.equal(trip.name, text[firstLanguage].trip);
      let tripPreview;
      for (const { id: role } of trip.audiences) {
        const scope = { kind: 'trip', id: trip.id, role };
        const preview = await request({ action: 'preview', ...scope });
        if (preview.schedule.some((event) => event.title === text[firstLanguage].event)) {
          tripScope = scope;
          tripPreview = preview;
          break;
        }
      }
      assert.ok(tripPreview, 'The intended traveler scope must include the plan.');
      const { link, invitation } = await request({ action: 'issue', ...tripScope, preview: tripPreview.preview, expires: date(14) }, 201);
      links.trip = link;
      assert.throws(() => createViewer(new URL('/invite/trip#invalid', origin)), TypeError);
      const identities = [];
      for (const locale of locales) {
        const viewer = createViewer(link, { locale });
        const fromChat = createViewer(invitation, { locale });
        const itinerary = await viewer.snapshot();
        assert.equal((await fromChat.snapshot()).revision, itinerary.revision);
        assert.equal(fromChat.calendar(), viewer.calendar());
        assert.equal(itinerary.locale, locale);
        assert.equal(itinerary.title, text[locale].trip);
        assert.ok(itinerary.items.some((item) => item.title === text[locale].event));
        assert.equal(itinerary.brandName, 'Linden Room');
        const calendar = await fetch(viewer.calendar());
        assert.equal(calendar.status, 200);
        const calendarBody = await calendar.text();
        identities.push(calendarBody.match(/^UID:.+@linden-room\.invalid\r?$/gm));
        assert.ok(identities.at(-1)?.length);
        const page = await fetch(`${link}?lang=${locale}`);
        assert.match(page.headers.get('cache-control'), /private, no-store/);
        assert.match(page.headers.get('x-robots-tag'), /noindex/);
        const html = await page.text();
        const direction = packs[locale]?.direction ?? 'ltr';
        assert.ok(html.includes(`<html lang="${locale}" dir="${direction}"`));
        assert.ok(html.includes('data-appearance="dark"'));
        assert.ok(html.includes(text[locale].event));
        assert.equal(html.includes('data-language='), locales.length > 1);
        for (const format of ['pdf', 'png']) {
          const download = await fetch(`${link}/download/${format}?lang=${locale}`);
          assert.equal(download.status, 200);
          assert.ok((await download.text()).includes(`<html lang="${locale}" dir="${direction}"`));
        }
      }
      for (const list of identities) assert.deepEqual(list, identities[0]);
    } else {
      await request(tripRequest, 404);
    }
    const color = await fetch(origin + '/ui/installation-theme.css');
    assert.match((await color.text()).toLowerCase(), /#bdddf0/);
    const stayRequest = {
      action: 'create', kind: 'stay', start: date(0), end: date(2), zone: timeZone,
      ...translations(locales, { title: 'stay', area: 'area', guest: 'guest' }),
    };
    let firstGuest;
    if (stays) {
      if (sharedGuests || catalog) {
        const localized = (key) => Object.fromEntries(locales.map((locale) => [locale, text[locale][key]]));
        // Import one fictional stay and optionally issue two independently scoped membership links.
        const stay = {
          id: 'linden-weekend', title: localized('stay'), area: localized('area'), cityRegion: 'none',
          timeZone, startDate: date(-1), endDate: date(2), endStatus: 'unknown', availability: [],
        };
        const names = sharedGuests ? [localized('guest'), Object.fromEntries(locales.map((tag) => [tag, 'Ivo']))] : [localized('guest')];
        for (const [index, displayName] of names.entries()) {
          const id = 'linden-guest-' + (index + 1);
          const content = JSON.stringify({
            schemaVersion: 1, stay,
            member: { id, displayName, interests: [], featuredIds: catalog?.activityId ? [catalog.activityId] : [], excludedActivityIds: [], windows: [] },
            trips: tripScope ? [{ tripId: tripScope.id, role: tripScope.role }] : [],
          });
          const review = await request({ action: 'validate', kind: 'stay', content });
          await request({ action: 'apply', kind: 'stay', content, version: review.version, validated: review.validated });
          const scope = { kind: 'stay', id };
          const visible = await request({ action: 'preview', ...scope });
          assert.equal(visible.data.displayName, displayName[firstLanguage]);
          const { link } = await request({ action: 'issue', ...scope, preview: visible.preview, expires: date(14) }, 201);
          links[index === 0 ? 'stay' : 'secondStay'] = link;
          firstGuest ??= { scope, link };
        }
      } else {
        const { records } = await request(stayRequest);
        const stay = records.find((entry) => entry.kind === 'stay');
        const scope = { kind: 'stay', id: stay.id };
        const preview = await request({ action: 'preview', ...scope });
        const { link } = await request({ action: 'issue', ...scope, preview: preview.preview, expires: date(14) }, 201);
        links.stay = link;
        firstGuest = { scope, link };
      }
      for (const locale of locales) {
        for (const tab of ['', '/plan', '/explore', '/home']) {
          const page = await fetch(`${links.stay}${tab}?lang=${locale}`);
          assert.equal(page.status, 200);
          assert.match(page.headers.get('cache-control'), /private, no-store/);
          const html = await page.text();
          assert.ok(html.includes(`<html lang="${locale}"`));
          assert.equal(html.includes('data-guest-language='), locales.length > 1);
          if (tab === '/explore' && catalog) assert.ok(html.includes(catalog.title[locale]), 'The custom activity must appear.');
          if (tab === '' && links.secondStay) {
            assert.ok(html.includes(text[locale].guest));
            assert.ok(!html.includes('Ivo'));
          }
        }
        if (links.secondStay) {
          const first = await createViewer(links.stay + '/trip', { locale }).snapshot();
          const second = await createViewer(links.secondStay + '/trip', { locale }).snapshot();
          assert.equal(first.title, text[locale].trip);
          assert.deepEqual(first.items.map(({id}) => id), second.items.map(({id}) => id));
          const secondToday = await fetch(`${links.secondStay}?lang=${locale}`);
          assert.match(await secondToday.text(), /Ivo/);
        }
      }
      if (!trips) assert.equal((await fetch(links.stay + '/trip')).status, 404);
    } else {
      await request(stayRequest, 404);
    }
    const libraryResponse = await fetch(origin + '/owner/v1', { headers: { Cookie: cookie } });
    const library = await libraryResponse.json();
    const revokedLink = tripScope ? links.trip : firstGuest.link;
    const revocationScope = tripScope ?? firstGuest.scope;
    const issued = library.links.find((entry) => entry.kind === revocationScope.kind && entry.target === revocationScope.id);
    if (process.env.WAYHEARTH_EXAMPLE_KEEP) {
      const localReview = await request({ action: 'preview', ...revocationScope });
      const extra = await request({ action: 'issue', ...revocationScope, preview: localReview.preview, expires: date(14) }, 201);
      links[tripScope ? 'trip' : 'stay'] = extra.link;
      await writeFile(join(instance, 'synthetic-links.json'), JSON.stringify(links, null, 2) + '\n', { mode: 0o600 });
      console.log(`Kept the ${name} fixture for local review.`);
    }
    await request({ action: 'revoke', kind: revocationScope.kind, reference: issued.reference });
    assert.equal((await fetch(revokedLink)).status, 404);
    if (tripScope) await assert.rejects(createViewer(revokedLink).snapshot(), { code: 'unavailable' });
    if (links.secondStay) assert.equal((await fetch(links.secondStay)).status, 200);
    console.log(`${name}: ${locales.join(', ')} · ${trips ? 'Trips' : ''}${trips && stays ? ' and ' : ''}${stays ? 'Stays' : ''}${catalog ? ' + custom catalog' : ''}${sharedGuests ? ' + two distinct guests on one trip' : ''} · independent package verified.`);
  } catch (error) {
    if (bootMessages) console.error(bootMessages.trim());
    throw error;
  } finally {
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      await once(server, 'exit');
    }
  }
}

try {
  await verifyInstall('a-english-trips', ['en']);
  if (catalogRoot) {
    const catalog = JSON.parse(await readFile(join(catalogRoot, 'reading-room.json'), 'utf8'));
    const firstActivity = catalog.activities[0];
    await verifyInstall('b-english-stays', ['en'], { trips: false, stays: true,
      catalog: { id: 'reading-room', activityId: firstActivity.id, title: firstActivity.title } });
  }
  await verifyInstall('c-combined', ['en'], { stays: true, sharedGuests: true });
  if (localeRoot) {
    await verifyInstall('d-spanish-trips', ['es-419']);
    await verifyInstall('single', ['de-DE']);
    await verifyInstall('multi', ['nl-NL', 'de-DE'], { stays: true });
  }
} finally {
  if (!process.env.WAYHEARTH_EXAMPLE_KEEP) await rm(fixture, { recursive: true, force: true });
}
