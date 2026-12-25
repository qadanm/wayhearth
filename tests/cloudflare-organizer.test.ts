import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { createPseudolocales } from '../scripts/generate-pseudolocales.ts';
import type { TripSnapshot } from '../src/model.ts';

const origin = 'https://wayhearth.example';
const now = '2028-05-20T15:00:00Z';

test('the Cloudflare installation stores organizer sessions, bilingual stays and same-link collaboration', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wayhearth-cloudflare-'));
  const key = randomBytes(32).toString('base64url');
  const bundle = join(directory, 'worker.mjs');
  const source = (path: string) => readFile(new NodeURL(path, import.meta.url), 'utf8');
  const config = JSON.parse(await source('../examples/config-combined.json'));
  config.brand.name = 'Pier House';
  config.localization.enabledLocales = ['en', 'en-XB'];
  config.localization.packs = [{ locale: 'en-XB', packId: 'test-mixed-rtl' }];
  config.catalogs = ['reading-room'];
  let runtime: Miniflare | undefined;
  try {
    await createPseudolocales(directory);
    const pack = join(directory, 'test-mixed-rtl');
    const manifestFile = join(pack, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    manifest.fontRoles.export = 'custom';
    await writeFile(manifestFile, JSON.stringify(manifest));
    for (const [part, file] of [['Regular', 'regular.ttf'], ['Bold', 'bold.ttf']]) {
      await copyFile(new NodeURL('../public/export-fonts/NotoSans-' + part + '.ttf', import.meta.url), join(pack, file));
    }
    const catalog = JSON.parse(await source('../examples/catalogs/reading-room.json'));
    for (const field of ['title', 'pitch', 'area', 'travel', 'priceNote', 'hours', 'checks']) {
      catalog.activities[0][field]['en-XB'] = 'Mirrored · ' + catalog.activities[0][field].en;
    }
    const installationFile = join(directory, 'installation.json');
    await writeFile(installationFile, JSON.stringify(config));
    await writeFile(join(directory, 'reading-room.json'), JSON.stringify(catalog));

    const output = join(directory, 'deployment');
    const configure = fileURLToPath(new NodeURL('../scripts/configure-cloudflare.ts', import.meta.url));
    execFileSync(process.execPath, [configure, '--worker', 'pier-house', '--origin', origin,
      '--database-id', '10000000-0000-0000-0000-000000000001',
      '--kv-id', '10000000000000000000000000000001', '--output', output], {
      env: { ...process.env, WAYHEARTH_CONFIG: installationFile, WAYHEARTH_LOCALES: directory, WAYHEARTH_CATALOGS: directory },
    });
    const deployment = JSON.parse(await readFile(join(output, 'wrangler.json'), 'utf8'));
    assert.deepEqual(deployment.routes, [{ pattern: 'wayhearth.example', custom_domain: true }]);
    assert.equal(deployment.name, 'pier-house');
    assert.equal(deployment.preview_urls, false);
    assert.equal(deployment.vars.OWNER_ORIGIN, origin);
    assert.equal(Object.hasOwn(deployment.vars, 'WAYHEARTH_OWNER_KEY'), false);

    await build({ entryPoints: [deployment.main], outfile: bundle, bundle: true, format: 'esm',
      external: ['cloudflare:workers', 'node:*'] });
    const start = (secret: string = key) => new Miniflare(convertV4MiniflareOptions({
      modules: true, modulesRoot: directory, scriptPath: bundle,
      compatibilityDate: deployment.compatibility_date, compatibilityFlags: deployment.compatibility_flags,
      bindings: { ...deployment.vars, WAYHEARTH_OWNER_KEY: secret, PREVIEW_NOW: now },
      durableObjects: { ORGANIZER: { className: deployment.durable_objects.bindings[0].class_name, useSQLite: true } },
      isolatedResourcePersistencePath: join(directory, 'state'),
      resourcePersistencePath: join(directory, 'state'),
      d1Databases: { DB: deployment.d1_databases[0].database_id },
      kvNamespaces: { LOCALE_PACKS: deployment.kv_namespaces[0].id },
    }));
    runtime = start();
    const db = await runtime.getD1Database('DB');
    for (const name of ['0001_trips', '0002_live_monitoring', '0003_guest_stays', '0004_trip_collaboration', '0005_pickup_itinerary']) {
      const migration = await readFile(join(deployment.d1_databases[0].migrations_dir, name + '.sql'), 'utf8');
      await db.batch(migration.trim().split(/\r?\n\s*\r?\n/).map(query => db.prepare(query)));
    }
    const kv = await runtime.getKVNamespace('LOCALE_PACKS');
    const entries = JSON.parse(await readFile(join(output, 'kv.json'), 'utf8')) as { key: string; value: string; base64?: boolean }[];
    assert.deepEqual(entries.map(entry => entry.key), [
      'test-mixed-rtl', 'test-mixed-rtl/regular.ttf', 'test-mixed-rtl/bold.ttf', 'catalog/reading-room',
    ]);
    for (const entry of entries) await kv.put(entry.key, entry.base64 ? Buffer.from(entry.value, 'base64') : entry.value);

    let session = '';
    let csrf = '';
    const request = (path: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => runtime!.dispatchFetch(new NodeURL(path, origin), init);
    const organizer = (path = '/owner/v1') => request(path, { headers: { Cookie: session } });
    async function action(action: string, fields: Record<string, string> = {}, status = 200, site = origin) {
      const response = await request('/owner/v1', { method: 'POST', headers: {
        Origin: site, 'Content-Type': 'application/json', Cookie: session,
      }, body: JSON.stringify({ action, csrf, ...fields }) });
      assert.equal(response.status, status, response.status === status ? action : action + ': ' + await response.clone().text());
      return response;
    }
    assert.equal((await request('https://other.example/owner')).status, 404);
    assert.equal((await organizer()).status, 401);
    const exportFont = await request('/ui/locale-font/test-mixed-rtl/regular.ttf');
    assert.equal(exportFont.status, 200);
    assert.equal(exportFont.headers.get('Content-Type'), 'font/ttf');
    await action('sign-in', { key }, 403, 'https://other.example');
    const signed = await action('sign-in', { key });
    const cookie = signed.headers.get('Set-Cookie') ?? '';
    assert.match(cookie, /; HttpOnly; SameSite=Strict; .*; Secure$/);
    session = cookie.split(';')[0];
    ({ csrf } = await signed.json() as { csrf: string });

    const create = async (kind: 'trip' | 'stay', fields: Record<string, string>) =>
      (await (await action('create', { kind, start: '2028-05-20', end: '2028-05-21', zone: 'Etc/UTC', ...fields })).json() as {
        records: { kind: string; id: string }[];
      }).records.find(entry => entry.kind === kind)!.id;
    const trip = await create('trip', { titleEn: 'Harbor weekend', 'title.en-XB': 'Harbor weekend RTL' });
    const stay = await create('stay', { titleEn: 'Pier visit', 'title.en-XB': 'Pier visit RTL', guestEn: 'Test guest',
      'guest.en-XB': 'Test guest RTL', areaEn: 'Harbor district', 'area.en-XB': 'Harbor district RTL' });
    assert.match(await (await organizer('/owner?lang=en-XB')).text(), /<html lang="en-XB" dir="rtl"/);
    const library = await (await organizer('/owner/trip?kind=trip&id=' + trip)).text();
    assert.match(library, /Harbor weekend/);

    const scope = { kind: 'trip', id: trip };
    async function revision() {
      return (await (await request('/owner/trip?kind=trip&id=' + trip, {
        headers: { Cookie: session, 'Content-Type': 'application/json' },
      })).json() as { version: string }).version;
    }
    const version = await revision();
    const item = 'plan-' + crypto.randomUUID();
    const edit = { ...scope, version, item, mode: 'new', start: '2028-05-20T18:00', end: '2028-05-20T19:00',
      planTitleEn: 'Dinner on the pier', 'planTitle.en-XB': 'Dinner on the pier RTL',
      planDetailsEn: 'By the ferry entrance.', 'planDetails.en-XB': 'By the ferry entrance RTL.', 'audience.friends': 'on' };
    const review = await (await action('plan-review', edit)).json() as { proof: string };
    await runtime.dispose();
    runtime = start();
    assert.equal((await organizer()).status, 200);
    const publish = () => request('/owner/v1', { method: 'POST', headers: {
      Origin: origin, 'Content-Type': 'application/json', Cookie: session,
    }, body: JSON.stringify({ action: 'plan-publish', csrf, ...edit, proof: review.proof }) });
    const overlapping = await Promise.all([publish(), publish()]);
    assert.deepEqual(overlapping.map(response => response.status).sort(), [200, 409]);
    await action('plan-publish', { ...edit, proof: review.proof }, 409);

    const { stop } = await (await action('save-stop', { ...scope, version: await revision(), stopTitleEn: 'Pier',
      'stopTitle.en-XB': 'Pier RTL', items: JSON.stringify([item]) }, 201)).json() as { stop: string };
    async function issue(scope: Record<string, string>) {
      const { preview } = await (await action('preview', scope)).json() as { preview: string };
      return await (await action('issue', { ...scope, preview, expires: '2028-05-31' }, 201)).json() as { link: string; invitation: string };
    }
    await action('preview', { ...scope, stop, role: 'mom' }, 404);
    const share = await issue({ ...scope, stop, role: 'friends' });
    const friendsOverview = await issue({ ...scope, role: 'friends' });
    assert.match(await (await request(new URL(friendsOverview.link).pathname + '?lang=en-XB')).text(), /By the ferry entrance RTL/);
    const stayLink = await issue({ kind: 'stay', id: stay });
    const guestHeading = await (await request(new URL(stayLink.link).pathname + '?lang=en')).text();
    assert.match(guestHeading, /<dl class="date-fact">[^]*?<dd><time datetime="2028-05-20">[^<]+<\/time><\/dd>/);
    const stayInvite = new URL(stayLink.invitation);
    assert.equal(stayInvite.pathname, '/invite/stay');
    assert.equal(stayInvite.hash, '#' + new URL(stayLink.link).pathname.slice(1));
    const stayInvitation = await request(stayInvite.origin + stayInvite.pathname + '?lang=en-XB');
    const stayInvitationHtml = await stayInvitation.text();
    assert.match(stayInvitationHtml, /<html lang="en-XB" dir="rtl"/);
    assert.match(stayInvitationHtml, /stay-invite-v2\.jpg/);
    assert.match(stayInvitationHtml, /data-invite-language="en-XB"/);
    assert.doesNotMatch(stayInvitationHtml, /Pier visit|Test guest|Courtyard gate/);
    assert.ok(!stayInvitationHtml.includes(stayInvite.hash.slice(1)));
    const stayScope = { kind: 'stay', id: stay };
    async function stayRevision() {
      const page = await (await organizer('/owner/basics?kind=stay&id=' + stay)).text();
      const version = page.match(/name="version" value="([a-f0-9]{64})"/)?.[1];
      assert.ok(version);
      return version;
    }
    const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIfIiEmKzcvJik0KSEiMEExNDk7Pj4+JS5ESUM8SDc9Pjv/2wBDAQoLCw4NDhwQEBw7KCIoOzs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozs7Ozv/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABP/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJABwX//2Q==';
    const { records: guideRecords } = await (await action('create-guide', { kind: 'guide', section: 'bathroomLaundry',
      titleEn: 'Towels and spare supplies', notesEn: 'The spare supplies are on the shelf.',
      'title.en-XB': 'Towels and supplies RTL', 'notes.en-XB': 'The supplies are on the shelf RTL', 'step0.en-XB': 'Green compartment RTL',
      step0En: 'Look for the green compartment.', photo0: jpeg, editSteps: 'on',
    })).json() as { records: { kind: string; id: string }[] };
    await action('basics', { ...stayScope, version: await stayRevision(), titleEn: 'Pier visit',
      'title.en-XB': 'Pier visit RTL', guestEn: 'Test guest', 'guest.en-XB': 'Test guest RTL',
      areaEn: 'Harbor district', 'area.en-XB': 'Harbor district RTL', countryCode: 'US', transitGuide: 'la-metro', guide: guideRecords.find(item => item.kind === 'guide')!.id });
    const codeFields = { ...stayScope, version: await stayRevision(), entryLabelEn: 'Courtyard gate', 'entryLabel.en-XB': 'Courtyard gate RTL', entryCode: '7932#',
      entryFrom: '2028-05-20T14:00', entryUntil: '2028-05-20T19:00' };
    await action('save-entry', { ...codeFields, entryUntil: '2028-05-22T19:00' }, 400);
    await action('save-entry', codeFields);
    await action('save-busy', { ...stayScope, version: await stayRevision(), busy: JSON.stringify([
      { start: '2028-05-20T14:00:00Z', end: '2028-05-20T17:00:00Z', label: { en: 'Class', 'en-XB': 'Class RTL' } },
    ]) });
    const stayEditor = await (await organizer('/owner/edit?kind=stay&id=' + stay)).text();
    const storedDocument = stayEditor.match(/<textarea\b[^>]*\bname="content"[^>]*>([\s\S]*?)<\/textarea>/)?.[1];
    assert.ok(storedDocument);
    const entities: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", '#39': "'" };
    const document = JSON.parse(storedDocument.replace(/&(amp|quot|lt|gt|apos|#39);/g, (_, name: string) => entities[name]));
    document.member.wifi = {
      network: 'Fictional guest network', password: 'example<&>password',
      label: { en: 'View Wi-Fi password', 'en-XB': 'View Wi-Fi password RTL' },
      instructions: { en: 'Choose this network in Settings and use the password below.', 'en-XB': 'Choose this network RTL.' },
    };
    const wifiFields = { ...stayScope, content: JSON.stringify(document) };
    const reviewedWifi = await (await action('validate', wifiFields)).json() as { version: string; validated: string };
    await action('apply', { ...wifiFields, version: reviewedWifi.version, validated: reviewedWifi.validated });
    for (const lang of ['en', 'en-XB']) {
      const wifi = await request(stayLink.link + '/home/wifi?lang=' + lang);
      assert.equal(wifi.status, 200);
      assert.equal(wifi.headers.get('Cache-Control'), 'private, no-store');
      const wifiMarkup = await wifi.text();
      assert.match(wifiMarkup, /Fictional guest network/);
      assert.match(wifiMarkup, /example&lt;&amp;&gt;password/);
      assert.doesNotMatch(await (await request(stayLink.link + '/home?lang=' + lang)).text(), /example&lt;/);
    }
    assert.equal((await request(share.link + '/home/wifi')).status, 404);
    assert.doesNotMatch(await (await request(stayLink.link + '/calendar.ics')).text(), /example<&>password|Fictional guest network/);
    const guidePage = await (await request(stayLink.link + '/home')).text();
    assert.match(guidePage, /guest-home-wifi/);
    assert.match(guidePage, /View Wi-Fi password/);
    assert.match(guidePage, /Towels and spare supplies/);
    assert.match(guidePage, /Look for the green compartment/);
    assert.doesNotMatch(guidePage, /7932|data:image/);
    for (const lang of ['en', 'en-XB']) {
      const markup = await (await request(stayLink.link + '/home?lang=' + lang)).text();
      assert.match(markup, /href="tel:911"/);
      assert.match(markup, /href="https:\/\/www\.metro\.net\/riding\//);
      assert.match(markup, /href="#guest-home-emergency"/);
    }
    const versionBeforeGuide = await stayRevision();
    const guestGuide = { ...stayScope, version: versionBeforeGuide, section: 'foodAndKitchen', titleEn: 'Water for your visit',
      'title.en-XB': 'Water for your visit RTL', notesEn: 'Use the dispenser in the fridge.', 'notes.en-XB': 'Use the dispenser RTL', editSteps: 'on',
    };
    await action('save-guest-guide', guestGuide);
    await action('save-guest-guide', guestGuide, 409);
    assert.match(await (await request(stayLink.link + '/home')).text(), /Use the dispenser in the fridge/);
    assert.doesNotMatch(await (await request(share.link)).text(), /Use the dispenser in the fridge/);
    const editor = await (await organizer('/owner/stay-guide?kind=stay&section=foodAndKitchen&id=' + stay)).text();
    assert.match(editor, /Use the dispenser in the fridge/);
    const row = { ...stayScope, version: await stayRevision(), row: '0', busyStart: '2028-05-20T15:00', busyEnd: '2028-05-20T18:00' };
    await action('save-busy-row', { ...row, busyEnd: '2028-05-20T13:00' }, 400);
    await action('save-busy-row', row);
    await action('remove-busy-row', row, 409);
    assert.match(await (await request(stayLink.link + '/plan')).text(), /datetime="2028-05-20T18:00:00.000Z"/);

    assert.doesNotMatch(await (await request(stayLink.link + '/calendar.ics')).text(), /7932|Class|Courtyard gate/);
    const assetPath = '/home/photos/bathroomLaundry/0';
    const photo = await request(stayLink.link + assetPath);
    assert.equal(photo.headers.get('Content-Type'), 'image/jpeg');
    assert.equal(photo.headers.get('Cache-Control'), 'private, no-store');
    assert.deepEqual(Buffer.from(await photo.arrayBuffer()), Buffer.from(jpeg, 'base64'));
    assert.equal((await request(share.link + assetPath)).status, 404);
    assert.equal((await request(share.link + '/home/entry')).status, 404);
    const entry = await request(stayLink.link + '/home/entry');
    assert.equal(entry.headers.get('Cache-Control'), 'private, no-store');
    assert.match(await entry.text(), /7932#/);
    await action('save-entry', { ...codeFields, version: await stayRevision(), entryFrom: '2028-05-20T16:00' });
    assert.equal((await request(stayLink.link + '/home/entry')).status, 404);
    const stayPage = await request(stayLink.link + '/plan?lang=en-XB');
    assert.equal(stayPage.status, 200);
    const planMarkup = await stayPage.text();
    assert.match(planMarkup, /<html lang="en-XB" dir="rtl"/);
    assert.match(planMarkup, /Class/);
    const explore = await request(stayLink.link + '/explore?lang=en-XB');
    assert.equal(explore.status, 200);
    const listing = await explore.text();
    assert.match(listing, /Reading room visit/);
    assert.match(listing, /data-guest-more-ideas/);
    assert.doesNotMatch(listing, /class="guest-activity-facts"/);
    const details = await request(stayLink.link + '/explore?lang=en-XB&idea=reading-room-public-library');
    assert.match(await details.text(), /class="guest-activity-facts"/);
    const invite = await (await request(share.invitation)).text();
    assert.match(invite, /og:title/);
    assert.doesNotMatch(invite, /Dinner on the pier|Harbor weekend/);
    const guest = await request(share.link);
    const guestCookie = guest.headers.get('Set-Cookie')?.split(';')[0] ?? '';
    const markup = await guest.text();
    const proof = markup.match(/data-reply-proof="([a-f0-9]{64})"/)?.[1];
    const replyVersion = markup.match(/data-version="([a-f0-9]{64})"/)?.[1];
    assert.ok(proof && replyVersion);
    const snapshot = async () => (await (await request(share.link + '/api/snapshot')).json()) as TripSnapshot;
    const previous = await snapshot();
    assert.equal(previous.items.length, 1);
    const calendar = async () => (await (await request(share.link + '/calendar.ics')).text()).match(/^UID:(.*)$/m)?.[1];
    const uid = await calendar();
    assert.ok(uid);
    const guestAction = (fields: Record<string, string>) => request(share.link + '/api/reply', { method: 'POST',
      headers: { Origin: origin, Cookie: guestCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ proof, revision: replyVersion, item: previous.items[0].id, ...fields }) });
    assert.equal((await guestAction({ action: 'respond', choice: 'going', name: 'Avery' })).status, 200);
    assert.equal((await guestAction({ action: 'suggest', start: '2028-05-20T21:00', name: 'Avery' })).status, 200);
    const workbench = await (await organizer('/owner/trip?kind=trip&id=' + trip)).text();
    assert.match(workbench, /Avery/);
    const updatedDb = await runtime.getD1Database('DB');
    const proposal = await updatedDb.prepare('SELECT id FROM trip_time_proposals').first<string>('id');
    assert.ok(proposal);
    const move = { ...scope, version: await revision(), item, mode: 'move', start: '2028-05-20T21:00', proposal };
    const next = await (await action('plan-review', move)).json() as { proof: string };
    await action('plan-publish', { ...move, proof: next.proof });
    const after = await snapshot();
    assert.equal(after.items[0].id, previous.items[0].id);
    assert.notEqual(after.items[0].start, previous.items[0].start);
    assert.equal(await calendar(), uid);
    assert.equal((await request(share.link)).headers.get('Cache-Control'), 'private, no-store');

    await action('sign-out');
    assert.equal((await organizer()).status, 401);
    const relogin = await action('sign-in', { key });
    session = relogin.headers.get('Set-Cookie')!.split(';')[0];
    await runtime.dispose();
    const rotatedKey = randomBytes(32).toString('base64url');
    runtime = start(rotatedKey);
    assert.equal((await organizer()).status, 401);
    assert.equal((await request(share.link)).status, 200);
    for (let attempt = 0; attempt < 8; attempt++) await action('sign-in', { key }, 401);
    await runtime.dispose();
    runtime = start(rotatedKey);
    await action('sign-in', { key: rotatedKey }, 429);
  } finally {
    await runtime?.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});

