import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const temporary = await mkdtemp(join(tmpdir(), 'wayhearth-package-check-'));
const artifacts = join(temporary, 'artifacts');
const consumer = join(temporary, 'consumer');
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const run = (command, args, cwd = process.cwd()) => execFileSync(command, args, { cwd, stdio: 'inherit', env: { ...process.env, WAYHEARTH_EXAMPLE_LOCALES: join(process.cwd(), 'examples/locales'), WAYHEARTH_EXAMPLE_CATALOGS: join(process.cwd(), 'examples/catalogs') } });

try {
  run(process.execPath, ['scripts/pack-runtime.mjs', artifacts]);
  run(process.execPath, ['scripts/install-packaged-consumer.mjs', artifacts, consumer]);
  run(npm, ['run', 'verify'], consumer);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
