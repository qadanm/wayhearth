import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { parseArgs } from 'node:util';
import { loadInstallationFiles } from '../server/locale-files.ts';
import { localeFontFiles } from '../src/i18n/font-assets.ts';
import type { LocaleFontFile } from '../src/i18n/font-assets.ts';
import { shareOrigin } from './plan-ops.ts';

const usage = [
  'Usage: npm run cloudflare:configure -- --worker <name> --origin <url> --database-id <uuid> --output <new directory>',
  'Options: --installation <file> --database-name <name> --kv-id <namespace id> --account-id <account id>',
  'Installation files also use WAYHEARTH_CONFIG, WAYHEARTH_LOCALES and WAYHEARTH_CATALOGS.',
].join('\n');

const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const cloudflareId = /^[a-f0-9]{32}$/;

async function configure() {
  const { values } = parseArgs({
    options: {
      worker: { type: 'string' }, origin: { type: 'string' }, output: { type: 'string' },
      installation: { type: 'string' }, 'database-id': { type: 'string' }, 'database-name': { type: 'string' },
      'kv-id': { type: 'string' }, 'account-id': { type: 'string' }, help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }

  const { worker, origin, output, 'database-id': databaseId, 'kv-id': kvId, 'account-id': accountId } = values;
  if (!worker || !origin || !output || !databaseId) throw new Error(usage);
  if (!label.test(worker)) throw new Error('Use a lowercase Worker name of up to 63 letters, digits and hyphens.');
  if (!uuid.test(databaseId)) throw new Error('Provide the D1 database ID from Wrangler.');
  if ((kvId && !cloudflareId.test(kvId)) || (accountId && !cloudflareId.test(accountId))) {
    throw new Error('Cloudflare account and KV namespace IDs each contain 32 hexadecimal characters.');
  }

  const address = new URL(shareOrigin(origin));
  const production = address.protocol === 'https:';
  const hostParts = address.hostname.split('.');
  const workersDev = address.hostname.endsWith('.workers.dev');
  if (production) {
    if (databaseId === '00000000-0000-0000-0000-000000000000') throw new Error('Use the actual D1 database ID for an HTTPS deployment.');
    if (address.port || hostParts.length < 2 || !hostParts.every(part => label.test(part)) || /^[0-9.]+$/.test(address.hostname)) {
      throw new Error('Use a Cloudflare hostname on the standard HTTPS port.');
    }
    if (workersDev && (hostParts.length !== 4 || hostParts[0] !== worker)) {
      throw new Error('Use the exact workers.dev URL for this Worker.');
    }
  }

  const workspace = await realpath(fileURLToPath(new NodeURL('..', import.meta.url)));
  const requested = resolve(output);
  const directory = join(await realpath(dirname(requested)), basename(requested));
  const within = relative(workspace, directory);
  if (!isAbsolute(within) && within !== '..' && !within.startsWith('..' + sep)) {
    throw new Error('Choose a new deployment directory outside the Wayhearth checkout.');
  }

  const input = values.installation ?? process.env.WAYHEARTH_CONFIG;
  const { installation, packs, readFont, catalogDocuments } = await loadInstallationFiles(input && await readFile(input, 'utf8'));
  if ((packs.size || catalogDocuments.size) && !kvId) throw new Error('Provide a KV namespace ID for the installed language packs or activity catalogs.');
  const installationJson = JSON.stringify(installation);
  if (Buffer.byteLength(installationJson) > 5 * 1024) {
    throw new Error('The installation settings exceed the Worker text binding limit of 5 KiB. Reduce the size of optional branding assets.');
  }

  const keys: Array<{ key: string; value: string; base64?: true }> = [];
  for (const pack of packs.values()) {
    const id = pack.manifest.packId;
    keys.push({ key: id, value: JSON.stringify(pack) });
    for (const name of Object.keys(localeFontFiles) as LocaleFontFile[]) {
      const font = await readFont(id, name);
      if (font) keys.push({ key: id + '/' + name, value: Buffer.from(font).toString('base64'), base64: true });
    }
  }
  for (const [id, catalog] of catalogDocuments) {
    keys.push({ key: 'catalog/' + id, value: JSON.stringify(catalog) });
  }

  const template = JSON.parse(await readFile(join(workspace, 'deploy/worker/wrangler.example.jsonc'), 'utf8'));
  const config = {
    ...template,
    name: worker,
    main: join(workspace, 'deploy/worker/index.ts'),
    ...(accountId ? { account_id: accountId } : {}),
    workers_dev: workersDev,
    ...(production && !workersDev ? { routes: [{ pattern: address.hostname, custom_domain: true }] } : {}),
    assets: { ...template.assets, directory: join(workspace, 'public') },
    vars: { INSTALLATION_CONFIG: installationJson, OWNER_ORIGIN: address.origin },
    d1_databases: [{ ...template.d1_databases[0], database_id: databaseId,
      database_name: values['database-name'] ?? worker + '-data', migrations_dir: join(workspace, 'migrations') }],
    ...(kvId ? { kv_namespaces: [{ binding: 'LOCALE_PACKS', id: kvId }] } : {}),
  };
  await mkdir(directory, { mode: 0o700 });
  try {
    await writeFile(join(directory, 'wrangler.json'), JSON.stringify(config, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    if (keys.length) await writeFile(join(directory, 'kv.json'), JSON.stringify(keys) + '\n', { mode: 0o600, flag: 'wx' });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  console.log(keys.length ? 'Prepared wrangler.json and kv.json.' : 'Prepared wrangler.json.');
}

await configure().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Could not prepare the Cloudflare installation.');
  process.exitCode = 1;
});

