import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase, restoreDatabase } from '../server/database.ts';
import { importPlan, issueLinks } from '../scripts/plan-ops.ts';
import { syntheticSeed } from './fixtures/seed.ts';
import { resolveTrip } from '../src/store.ts';

test('portable SQLite migrations and batches preserve the canonical link across backup and restore', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-sqlite-test-'));
  const data = openDatabase(join(folder, 'original.sqlite'));
  try {
    assert.equal(data.migrate(), 5);
    assert.equal(data.migrate(), 0);
    assert.equal(data.healthy(), true);
    await assert.rejects(data.db.batch([
      data.db.prepare('INSERT INTO live_attempts VALUES (?, ?, ?, ?)').bind('lease-1', 'aeroapi', 1, 1),
      data.db.prepare('INSERT INTO live_attempts VALUES (?, ?, ?, ?)').bind('lease-2', 'aeroapi', 1, 0),
    ]));
    assert.equal(await data.db.prepare('SELECT COUNT(*) AS count FROM live_attempts').first<number>('count'), 0);

    const now = new Date('2028-02-13T12:00:00Z');
    await importPlan(data.sql, syntheticSeed, now);
    const links = await issueLinks(data.sql, syntheticSeed.trip.id, ['friends'], 'https://example.test', new Date('2028-03-01'), now);
    const token = new URL(links.friends).pathname.slice(1);
    const previous = await resolveTrip(data.db, token, now);
    assert.ok(previous);

    const backup = join(folder, 'portable.backup.sqlite');
    await data.backup(backup);
    assert.equal((await stat(backup)).mode & 0o077, 0);
    await assert.rejects(data.backup(backup), { code: 'EEXIST' });
    await assert.rejects(restoreDatabase(backup, backup), { code: 'EEXIST' });

    const destination = join(folder, 'restored.sqlite');
    await restoreDatabase(backup, destination);
    const restored = openDatabase(destination);
    try {
      assert.equal(restored.migrate(), 0);
      assert.deepEqual(await resolveTrip(restored.db, token, now), previous);
    } finally {
      restored.close();
    }
  } finally {
    data.close();
    await rm(folder, { recursive: true, force: true });
  }
});
