import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const travel = fileURLToPath(new URL('../', import.meta.url));
const policy = JSON.parse(await readFile(join(travel, 'docs/release/runtime-files.json'), 'utf8'));
const workspace = JSON.parse(await readFile(join(travel, 'package.json'), 'utf8'));
const workspaceLock = JSON.parse(await readFile(join(travel, 'package-lock.json'), 'utf8'));
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const isOutside = (path) => path === '..' || path.startsWith('..' + sep) || isAbsolute(path);

function hash(data) {
  return createHash('sha256').update(data).digest('hex');
}

function npmPack(folder, output) {
  const result = spawnSync(npm, ['pack', '--json', '--ignore-scripts', '--pack-destination', output], {
    cwd: folder, encoding: 'utf8', env: { ...process.env, npm_config_update_notifier: 'false' },
  });
  if (result.status !== 0) throw new Error('npm could not pack the staged artifact.');
  const [receipt] = JSON.parse(result.stdout);
  return receipt;
}

async function enumerate(folder, parent = '') {
  const files = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const name = parent + entry.name;
    if (entry.isDirectory()) files.push(...await enumerate(join(folder, entry.name), name + '/'));
    else if (entry.isFile()) files.push(name);
    else throw new Error(`Unexpected generated artifact entry: ${name}`);
  }
  return files.sort();
}

function assertContents(receipt, expected) {
  const actual = receipt.files.map(({ path }) => path).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected.toSorted())) throw new Error('Packed file list differs from the explicit artifact inventory.');
}

function standaloneLock(packageFile) {
  const { name, version, license, dependencies, engines } = packageFile;
  const runtimeDependencies = Object.fromEntries(Object.entries(workspaceLock.packages)
    .filter(([location, metadata]) => location && !metadata.dev));
  return {
    name, version, lockfileVersion: workspaceLock.lockfileVersion, requires: true,
    packages: { '': { name, version, license, dependencies, engines }, ...runtimeDependencies },
  };
}

async function stageFile(source, destination) {
  const path = resolve(travel, source);
  if (isOutside(relative(travel, path)) || await realpath(path) !== path || !(await lstat(path)).isFile()) {
    throw new Error(`Staging requires a regular file at the expected path: ${source}`);
  }
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(path, destination);
}

function checkBundleInputs(result) {
  const allowed = /^(?:src\/(?!cloudflare-settings\.ts$)|server\/|public\/ui\/|scripts\/(?:plan-ops|stay-ops)\.ts$|node_modules\/)/;
  for (const name of Object.keys(result.metafile.inputs)) {
    if (isOutside(name) || !allowed.test(name)) throw new Error(`Unexpected artifact bundle input: ${name}`);
  }
}

async function bundleArtifacts(folder) {
  const base = { absWorkingDir: travel, bundle: true, format: 'esm', metafile: true, logLevel: 'silent' };
  checkBundleInputs(await build({
    ...base, entryPoints: ['server/server.ts', 'server/cli.ts'], platform: 'node', target: 'node24', packages: 'external',
    outdir: join(folder, 'dist'), outExtension: { '.js': '.mjs' }, banner: { js: '#!/usr/bin/env node' },
  }));
  checkBundleInputs(await build({
    ...base, entryPoints: ['src/exports/browser.mjs'], platform: 'browser', minify: true,
    outfile: join(folder, 'public/ui/exports.js'),
  }));
}

async function artifactReceipt(directory, receipt) {
  return {
    filename: receipt.filename, sha256: hash(await readFile(join(directory, receipt.filename))),
    integrity: receipt.integrity, files: receipt.files.map(({ path, size }) => ({ path, size })),
  };
}

async function packageRuntime(destination) {
  const packageName = '@qadanm/wayhearth-runtime';
  const reason = 'Browser-ready release with a pinned runtime dependency lock.';
  const output = resolve(destination);
  if (!isOutside(relative(travel, output))) throw new Error('Choose a new output directory outside the workspace.');
  await mkdir(output, { mode: 0o700 });
  const scratch = await mkdtemp(join(tmpdir(), 'wayhearth-packing-'));
  try {
    const runtime = join(scratch, 'runtime');
    const sdk = join(scratch, 'sdk');
    await mkdir(runtime);
    await mkdir(sdk);
    for (const file of policy.runtime) await stageFile(file, join(runtime, file));
    await stageFile('docs/release/RUNTIME-PACKAGE.md', join(runtime, 'README.md'));
    for (const file of policy.sdk) await stageFile(`sdk/${file}`, join(sdk, file));
    await bundleArtifacts(runtime);
    const generated = ['README.md', 'dist/cli.mjs', 'dist/server.mjs', 'public/ui/exports.js'];
    assertContents({ files: (await enumerate(runtime)).map((path) => ({ path })) }, [...policy.runtime, ...generated]);
    const packageFile = {
      name: packageName, version: workspace.version, type: 'module', license: 'MIT', publishConfig: { access: 'public' },
      description: 'Wayhearth self-hosted Node and SQLite runtime',
      repository: { type: 'git', url: 'git+https://github.com/qadanm/wayhearth.git' },
      homepage: 'https://qadanm.github.io/wayhearth/',
      engines: workspace.engines, dependencies: workspace.dependencies,
      bin: { wayhearth: './dist/cli.mjs', 'wayhearth-server': './dist/server.mjs' },
      files: [...policy.runtime, ...generated, 'npm-shrinkwrap.json'].sort(),
    };
    await writeFile(join(runtime, 'package.json'), JSON.stringify(packageFile, null, 2) + '\n');
    await writeFile(join(runtime, 'npm-shrinkwrap.json'), JSON.stringify(standaloneLock(packageFile), null, 2) + '\n');
    // Keep tar members independent of private checkout modes. Scratch and output directories stay private.
    const runtimeBins = new Set(Object.values(packageFile.bin));
    for (const file of [...packageFile.files, 'package.json']) {
      await chmod(join(runtime, file), runtimeBins.has('./' + file) ? 0o755 : 0o644);
    }
    for (const file of policy.sdk) await chmod(join(sdk, file), 0o644);
    const runtimePack = npmPack(runtime, output);
    assertContents(runtimePack, [...packageFile.files, 'package.json']);
    const sdkPack = npmPack(sdk, output);
    assertContents(sdkPack, policy.sdk);
    await writeFile(join(output, 'pack-review.json'), JSON.stringify({
      schemaVersion: 1, status: 'verified-release-artifacts', reason,
      packages: { runtime: await artifactReceipt(output, runtimePack), sdk: await artifactReceipt(output, sdkPack) },
    }, null, 2) + '\n', { mode: 0o600 });
    console.log(`Packed and verified ${runtimePack.name} and ${sdkPack.name} for release.`);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

if (process.argv.length !== 3) throw new Error('Usage: node scripts/pack-runtime.mjs ../new-private-artifact-directory');
// The generated files otherwise inherit the caller's mask, changing tar headers.
if (process.platform !== 'win32') process.umask(0o077);
await packageRuntime(process.argv[2]);
