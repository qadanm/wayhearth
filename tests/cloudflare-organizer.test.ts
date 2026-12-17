import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
  const entry = fileURLToPath(new NodeURL('../deploy/worker/index.ts', import.meta.url));
  const bundle = join(directory, 'worker.mjs');
  const source = (path: string) => readFile(new NodeURL(path, import.meta.url), 'utf8');
  const config = JSON.parse(await source('../examples/config-combined.json'));
  config.brand.name = 'Pier House';
  config.localization.enabledLocales = ['en', 'en-XB'];
  config.localization.packs = [{ locale: 'en-XB', packId: 'test-mixed-rtl' }];
  const start = (secret: string = key) => new Miniflare(convertV4MiniflareOptions({
    modules: true, modulesRoot: directory, scriptPath: bundle,
    compatibilityDate: '2026-12-14', compatibilityFlags: ['nodejs_compat'],
    bindings: { OWNER_ORIGIN: origin, WAYHEARTH_OWNER_KEY: secret, PREVIEW_NOW: now, INSTALLATION_CONFIG: JSON.stringify(config) },
    durableObjects: { ORGANIZER: { className: 'Organizer', useSQLite: true } },
    isolatedResourcePersistencePath: join(directory, 'state'),
    resourcePersistencePath: join(directory, 'state'),
    d1Databases: ['DB'], kvNamespaces: ['LOCALE_PACKS'],
  }));
  let runtime: Miniflare | undefined;
  try {
    await build({ entryPoints: [entry], outfile: bundle, bundle: true, format: 'esm',
      external: ['cloudflare:workers', 'node:*'] });
    await createPseudolocales(directory);
    runtime = start();
    const db = await runtime.getD1Database('DB');
    for (const name of ['0001_trips', '0002_live_monitoring', '0003_guest_stays', '0004_trip_collaboration']) {
      const migration = await source('../migrations/' + name + '.sql');
      await db.batch(migration.trim().split(/\r?\n\s*\r?\n/).map(query => db.prepare(query)));
    }
    const kv = await runtime.getKVNamespace('LOCALE_PACKS');
    const readPack = async (name: string) => JSON.parse(await readFile(join(directory, 'test-mixed-rtl', name), 'utf8'));
    await kv.put('test-mixed-rtl', JSON.stringify({ manifest: await readPack('manifest.json'), messages: await readPack('messages.json') }));

    let session = '';
    let csrf = '';
    const request = (path: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => runtime!.dispatchFetch(new NodeURL(path, origin), init);
    const organizer = (path = '/owner/v1') => request(path, { headers: { Cookie: session } });
    async function action(action: string, fields: Record<string, string> = {}, status = 200, site = origin) {
      const response = await request('/owner/v1', { method: 'POST', headers: {
        Origin: site, 'Content-Type': 'application/json', Cookie: session,
      }, body: JSON.stringify({ action, csrf, ...fields }) });
      assert.equal(response.status, status, action);
      return response;
    }
    assert.equal((await request('https://other.example/owner')).status, 404);
    assert.equal((await organizer()).status, 401);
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
      planTitleEn: 'Dinner on the pier', 'planTitle.en-XB': 'Dinner on the pier RTL', 'audience.friends': 'on' };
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
    const stayLink = await issue({ kind: 'stay', id: stay });
    const stayPage = await request(stayLink.link + '/plan?lang=en-XB');
    assert.equal(stayPage.status, 200);
    assert.match(await stayPage.text(), /<html lang="en-XB" dir="rtl"/);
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

