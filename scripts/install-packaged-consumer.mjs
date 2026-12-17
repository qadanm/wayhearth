import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 4) throw new Error('Usage: node scripts/install-packaged-consumer.mjs <private artifact directory> <new consumer directory>');
const travel = fileURLToPath(new URL('../', import.meta.url));
const artifacts = resolve(process.argv[2]);
const consumer = resolve(process.argv[3]);
const local = relative(travel, consumer);
if (local !== '..' && !local.startsWith('..' + sep) && !isAbsolute(local)) {
  throw new Error('Create the independent consumer outside the source checkout.');
}
const receipt = JSON.parse(await readFile(join(artifacts, 'pack-review.json'), 'utf8'));
if (receipt.status !== 'verified-release-artifacts') throw new Error('Use an inspected Wayhearth artifact directory.');
for (const { filename, sha256 } of Object.values(receipt.packages)) {
  if (!/^[a-z0-9-.]+\.tgz$/.test(filename)) throw new Error('Unexpected package filename.');
  const digest = createHash('sha256').update(await readFile(join(artifacts, filename))).digest('hex');
  if (digest !== sha256) throw new Error('An artifact no longer matches its recorded digest.');
}
await mkdir(consumer, { mode: 0o700 });
await mkdir(join(consumer, 'artifacts'));
for (const { filename } of Object.values(receipt.packages)) {
  await copyFile(join(artifacts, filename), join(consumer, 'artifacts', filename));
}
for (const filename of ['README.md', 'verify.mjs']) {
  await copyFile(join(travel, 'examples/packaged-consumer', filename), join(consumer, filename));
}
await writeFile(join(consumer, 'package.json'), JSON.stringify({
  name: 'linden-room-synthetic-consumer', version: '0.0.0',
  private: true, type: 'module',
  dependencies: {
    '@qadanm/wayhearth-runtime': `file:./artifacts/${receipt.packages.runtime.filename}`,
    '@qadanm/wayhearth': `file:./artifacts/${receipt.packages.sdk.filename}`,
  },
  scripts: { verify: 'node verify.mjs' },
}, null, 2) + '\n', { flag: 'wx' });
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npmInstall = spawnSync(npm, ['install', '--no-fund', '--no-audit', '--ignore-scripts'], { cwd: consumer, stdio: 'inherit' });
if (npmInstall.status !== 0) throw new Error('Consumer package installation failed.');
