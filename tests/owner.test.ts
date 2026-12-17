import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../server/database.ts';
import { createOwner } from '../server/owner.ts';
import { importPlan } from '../scripts/plan-ops.ts';
import { syntheticSeed } from './fixtures/seed.ts';
import { resolveTrip } from '../src/store.ts';
import { resolveStay } from '../src/stay/store.ts';
import { digest } from '../src/store.ts';

const origin = 'https://example.test';
const now = new Date('2028-02-13T16:00:00Z');

async function exercise(stays: boolean, trips: boolean, run: (context: {
  bootstrap: string;
  call: (data?: Record<string, string>, cookie?: string, source?: string) => Promise<Response>;
  db: ReturnType<typeof openDatabase>;
}) => Promise<void>, mono?: 'en') {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-owner-test-'));
  const db = openDatabase(join(folder, 'instance.sqlite'));
  try {
    db.migrate();
    const bootstrap = randomBytes(32).toString('base64url');
    const owner = createOwner({ db: db.db, sql: db.sql, modules: { trips, stays }, origin, bootstrapToken: bootstrap,
      now: () => now, ...(mono ? { locale: mono, enabledLocales: [mono] } : {}),
    });
    const call = (data?: Record<string, string>, cookie?: string, source = origin) => owner(new Request(origin + '/owner/v1', {
      method: data ? 'POST' : 'GET', headers: { origin: source, ...(data ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      body: data ? JSON.stringify(data) : undefined,
    }));
    await run({ bootstrap, call, db });
  } finally {
    db.close();
    await rm(folder, { force: true, recursive: true });
  }
}

test('organizer sessions, scoped Trip preview and issuance, stale edits and revocation', async () => exercise(true, true, async ({ bootstrap, call, db }) => {
  await importPlan(db.sql, syntheticSeed, now);
  assert.equal((await call()).status, 401);
  assert.equal((await call({ action: 'sign-in', key: bootstrap }, undefined, 'https://other.test')).status, 403);
  const logged = await call({ action: 'sign-in', key: bootstrap });
  assert.equal(logged.status, 200);
  assert.match(logged.headers.get('set-cookie')!, /HttpOnly; SameSite=Strict; Max-Age=28800; Secure$/);
  assert.equal(logged.headers.get('cache-control'), 'private, no-store');
  const cookie = logged.headers.get('set-cookie')!.split(';')[0];
  const { csrf } = await logged.json() as { csrf: string };
  const action = (input: Record<string, string>) => call({ csrf, ...input }, cookie);
  assert.equal((await call({ action: 'revoke', kind: 'trip' }, cookie)).status, 403);
  const unsupported = await action({ action: 'preview', kind: 'trip', id: syntheticSeed.trip.id, role: 'arbitrary' });
  assert.equal(unsupported.status, 404);

  const scope = { kind: 'trip', id: syntheticSeed.trip.id, role: 'friends' };
  const preview = await action({ action: 'preview', ...scope });
  assert.equal(preview.status, 200);
  const payload = await preview.json() as { preview: string; schedule: { kind: string }[]; optional: unknown[] };
  assert.ok(payload.schedule.length);
  assert.ok(payload.schedule.every(({ kind }) => ['trip', 'availability', 'remote_work'].includes(kind)));
  assert.deepEqual(payload.optional, []);
  const traveler = await (await action({ action: 'preview', ...scope, role: 'traveler' })).json() as { schedule: { title: string }[]; optional: { title: string }[] };
  assert.ok(traveler.optional.some(({ title }) => title.includes('Meet Mom')));
  assert.ok(!traveler.schedule.some(({ title }) => title.includes('Meet Mom')));
  assert.equal(await db.db.prepare('SELECT COUNT(*) AS n FROM audience_links').first<number>('n'), 0);
  assert.equal((await action({ action: 'issue', ...scope, role: 'self', preview: payload.preview, expires: '2028-03-10' })).status, 409);
  const issued = await action({ action: 'issue', ...scope, preview: payload.preview, expires: '2028-03-10' });
  assert.equal(issued.status, 201);
  const { link } = await issued.json() as { link: string };
  const token = new URL(link).pathname.slice(1);
  assert.equal((await resolveTrip(db.db, token, now))?.role, 'friends');
  const listed = await (await call(undefined, cookie)).text();
  assert.doesNotMatch(listed, new RegExp(token));
  const { links } = JSON.parse(listed) as { links: { reference: string }[] };

  const edited = structuredClone(syntheticSeed);
  edited.trip.title.en = 'New title for the private preview';
  const check = await action({ action: 'validate', kind: 'trip', content: JSON.stringify(edited) });
  assert.equal(check.status, 200);
  const ticket = await check.json() as { version: string; validated: string };
  assert.equal((await action({ action: 'apply', kind: 'trip', content: JSON.stringify(edited), ...ticket })).status, 200);
  assert.equal((await action({ action: 'apply', kind: 'trip', content: JSON.stringify(edited), ...ticket })).status, 409);
  assert.equal((await action({ action: 'revoke', kind: 'trip', reference: links[0].reference })).status, 200);
  assert.equal(await resolveTrip(db.db, token, now), null);
  assert.equal((await action({ action: 'sign-out' })).status, 200);
  assert.equal((await call(undefined, cookie)).status, 401);
}));

test('stay-only organizer creates a private guest guide experience without a Trip', async () => exercise(true, false, async ({ bootstrap, call, db }) => {
  const logged = await call({ action: 'sign-in', key: bootstrap });
  const cookie = logged.headers.get('set-cookie')!.split(';')[0];
  const { csrf } = await logged.json() as { csrf: string };
  const action = (input: Record<string, string>) => call({ csrf, ...input }, cookie);
  const create = { action: 'create', titleEn: 'Spring stay', start: '2028-02-11', end: '2028-02-17', zone: 'Etc/UTC' };
  assert.equal((await action({ ...create, kind: 'trip' })).status, 404);
  const created = await action({ ...create, kind: 'stay', guestEn: 'Sam', areaEn: 'Cedar Lake' });
  assert.equal(created.status, 200);
  const { records } = await created.json() as { records: { id: string; kind: string }[] };
  assert.equal(records[0].kind, 'stay');
  const scope = { kind: 'stay', id: records[0].id };
  const preview = await action({ action: 'preview', ...scope });
  assert.equal(preview.status, 200);
  const { preview: proof, data } = await preview.json() as { preview: string; data: { trips: unknown[] } };
  assert.deepEqual(data.trips, []);
  const issued = await action({ action: 'issue', ...scope, preview: proof, expires: '2028-03-10' });
  assert.equal(issued.status, 201);
  const { link } = await issued.json() as { link: string };
  const resolved = await resolveStay(db.db, await digest(new URL(link).pathname.slice(1)), now);
  assert.equal(resolved.kind, 'stay');
  if (resolved.kind === 'stay') assert.equal(resolved.value.member.displayName.en, 'Sam');
}));

test('organizer creates, attaches and updates a reusable guide', async () => exercise(true, false, async ({ bootstrap, call, db }) => {
  const logged = await call({ action: 'sign-in', key: bootstrap });
  const cookie = logged.headers.get('set-cookie')!.split(';')[0];
  const { csrf } = await logged.json() as { csrf: string };
  const action = (input: Record<string, string>) => call({ csrf, ...input }, cookie);
  const guide = await action({ action: 'create-guide', kind: 'guide', titleEn: 'Arrival guide', notesEn: 'Meet at the public library.' });
  assert.equal(guide.status, 200);
  const { records } = await guide.json() as { records: { id: string }[] };
  const created = await action({ action: 'create', kind: 'stay', titleEn: 'Spring stay', guestEn: 'Sam', areaEn: 'Cedar Lake',
    start: '2028-02-11', end: '2028-02-17', zone: 'Etc/UTC',
  });
  assert.equal(created.status, 200);
  const member = (await created.json() as { records: { id: string; kind: string }[] }).records.find((record) => record.kind === 'stay')!;
  const raw = db.db.prepare(`SELECT s.content AS stay,m.content AS member FROM stay_memberships m
    JOIN stays s ON s.id=m.stay_id WHERE m.id=?`).bind(member.id);
  const row = (await raw.first<{ stay: string; member: string }>())!;
  const checked = await action({ action: 'validate', kind: 'stay', content: JSON.stringify({
    schemaVersion: 1, stay: JSON.parse(row.stay), member: JSON.parse(row.member), trips: [],
  }) });
  const { version } = await checked.json() as { version: string };
  const edited = await action({ action: 'basics', kind: 'stay', id: member.id, version, titleEn: 'Spring stay', guestEn: 'Sam',
    areaEn: 'Cedar Lake', guide: records[0].id,
  });
  assert.equal(edited.status, 200);
  const preview = await action({ action: 'preview', kind: 'stay', id: member.id });
  assert.equal(preview.status, 200);
  assert.match(await preview.text(), /Meet at the public library/);

  const guideId = records[0].id;
  const registered = await action({ action: 'validate', kind: 'guide', content: JSON.stringify({
    id: guideId, sections: [{ key: 'arrivalAndAccess', title: { 'en': 'Arrival guide' }, body: { 'en': 'Meet at the public library.' } }],
  }) });
  const guideVersion = (await registered.json() as { version: string }).version;
  const update = { action: 'create-guide', kind: 'guide', id: guideId, version: guideVersion,
    titleEn: 'Arrival guide', notesEn: 'Meet at the library entrance.' };
  assert.equal((await action(update)).status, 200);
  assert.equal((await action(update)).status, 409);
  const after = await action({ action: 'preview', kind: 'stay', id: member.id });
  assert.match(await after.text(), /Meet at the library entrance/);
}, 'en'));
