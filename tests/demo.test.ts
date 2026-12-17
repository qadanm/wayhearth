import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { URL as NodeURL } from 'node:url';
import { openDatabase } from '../server/database.ts';
import { createDemo } from '../server/demo.ts';
import { createApplication } from '../server/server.ts';
import { readInstallation } from '../src/installation.ts';

const origin = 'http://127.0.0.1:8787';
const now = new Date('2030-04-14T13:00:00Z');

test('demo safely creates scoped links in combined, trip-only and stay-only installations', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'wayhearth-demo-test-'));
  try {
    for (const name of ['combined', 'trips-only', 'stays-only']) {
      const path = join(temp, name);
      const config = readInstallation(await readFile(new NodeURL(`../examples/config-${name}.json`, import.meta.url), 'utf8'));
      await createDemo(path, origin, config, now);
      await assert.rejects(createDemo(path, origin, config, now), { code: 'EEXIST' });
      const install = await readFile(join(path, 'demo-installation.json'), 'utf8');
      const receipt = join(path, 'demo-links.json');
      assert.equal((await stat(receipt)).mode & 0o077, 0);
      const links = JSON.parse(await readFile(receipt, 'utf8')) as Record<string, string>;
      assert.equal('trip' in links, config.modules.trips);
      assert.equal('guest1' in links && 'guest2' in links, config.modules.stays);
      assert.equal(readInstallation(install).providers.mode, 'manual');
      const database = openDatabase(join(path, 'wayhearth.sqlite'));
      try {
        const viewer = createApplication({ database, installationConfig: install, now });
        for (const link of Object.values(links)) {
          const calendar = await viewer(new Request(link + '/calendar.ics'));
          assert.equal(calendar.status, 200);
          assert.match(await calendar.text(), /^BEGIN:VCALENDAR/);
        }
        if (config.modules.stays) {
          const home = await viewer(new Request(links.guest1 + '/home'));
          assert.match(await home.text(), /reading room/);
          assert.notEqual(links.guest1, links.guest2);
          const sharedTrip = await viewer(new Request(links.guest2 + '/trip'));
          assert.equal(sharedTrip.status, config.modules.trips ? 200 : 404);
          const bindings = await database.sql.rows<{ total: number; uniqueTrips: number }>(
            'SELECT COUNT(*) AS total, COUNT(DISTINCT trip_id) AS uniqueTrips FROM stay_trip_links');
          assert.equal(bindings[0].total, config.modules.trips ? 2 : 0);
          assert.equal(bindings[0].uniqueTrips, config.modules.trips ? 1 : 0);
        }
      } finally {
        database.close();
      }
    }
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test('branded viewer icons use real packaged files and respect an installation PNG override', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'wayhearth-brand-test-'));
  const database = openDatabase(join(temp, 'wayhearth.sqlite'));
  try {
    database.migrate();
    const config = readInstallation();
    const base = { database, now };
    const viewer = (installationConfig: object) => createApplication({ ...base, installationConfig: JSON.stringify(installationConfig) });
    const standard = viewer(config);
    const manifestPath = '/ui/brand/manifest-en.webmanifest';
    const { icons } = await (await standard(new Request(origin + manifestPath))).json() as {
      icons: { src: string; sizes: string; purpose: string }[];
    };
    const maskable = icons.find(({ purpose }) => purpose === 'maskable');
    assert.ok(maskable);
    assert.equal(maskable.sizes, '512x512');
    for (const { src, sizes } of icons) {
      const response = await standard(new Request(origin + src));
      assert.equal(response.status, 200);
      const png = Buffer.from(await response.arrayBuffer());
      assert.equal(png.subarray(1, 4).toString(), 'PNG');
      assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes);
    }

    const named = viewer({ ...config, brand: { ...config.brand, name: 'Willow' } });
    const namedPage = await (await named(new Request(origin + '/invalid'))).text();
    assert.match(namedPage, /social-v1\.png/);
    assert.doesNotMatch(namedPage, /wayhearth-lockup\.svg/);

    const logoPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVcoAAAAASUVORK5CYII=';
    const custom = viewer({ ...config, brand: { ...config.brand, name: 'Willow', logoPng } });
    const customManifest = await (await custom(new Request(origin + manifestPath))).json() as { icons: unknown[] };
    assert.deepEqual(customManifest.icons, [{ src: '/ui/installation-logo.png', type: 'image/png', purpose: 'any' }]);
    const customPage = await (await custom(new Request(origin + '/invalid'))).text();
    assert.match(customPage, /class="brand-custom" src="\/ui\/installation-logo\.png"/);
    assert.doesNotMatch(customPage, /wayhearth-lockup\.svg|social-v[12]\.png/);
  } finally {
    database.close();
    await rm(temp, { recursive: true, force: true });
  }
});
