import { randomBytes } from 'node:crypto';
import { closeSync, constants, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export const dataDirectory = resolve(process.env.WAYHEARTH_DATA_DIR ?? join(homedir(), '.local', 'share', 'wayhearth'));
export const databasePath = join(dataDirectory, 'wayhearth.sqlite');
export const ownerKeyPath = process.env.WAYHEARTH_OWNER_KEY_FILE ?? join(dataDirectory, 'owner.key');

function readFile(path: string, limit: number, privateOnly: boolean) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(file);
    if (!info.isFile() || info.size > limit || (privateOnly && (info.mode & 0o077))) {
      throw new Error('Unexpected file size or permissions.');
    }
    const contents = Buffer.alloc(limit + 1);
    let sum = 0;
    while (sum < contents.length) {
      const count = readSync(file, contents, sum, contents.length - sum, null);
      if (!count) break;
      sum += count;
    }
    if (sum > limit) throw new Error('File is too large.');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(contents.subarray(0, sum));
  } finally {
    closeSync(file);
  }
}

export function installationContents() {
  const path = process.env.WAYHEARTH_CONFIG;
  if (!path) return undefined;
  try {
    return readFile(path, 1_048_576, false);
  } catch {
    throw new Error('The installation configuration file is unreadable or exceeds 1 MiB.');
  }
}

export function readOwnerKey(): string | undefined {
  try {
    const value = readFile(ownerKeyPath, 512, true).trim();
    if (!/^[A-Za-z0-9_-]{43,128}$/.test(value)) throw new Error('Invalid owner key.');
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' && !process.env.WAYHEARTH_OWNER_KEY_FILE) return undefined;
    throw new Error('The owner key file is invalid or unreadable. It must be readable only by its owner.');
  }
}

export function initializeOwner() {
  mkdirSync(dirname(ownerKeyPath), { recursive: true, mode: 0o700 });
  writeFileSync(ownerKeyPath, randomBytes(32).toString('base64url') + '\n', { flag: 'wx', mode: 0o600 });
}
