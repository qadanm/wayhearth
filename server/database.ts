import { createHash } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup, DatabaseSync } from 'node:sqlite';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { SQLInputValue } from 'node:sqlite';
import type { Sql } from '../scripts/database.ts';

const defaultMigrations = fileURLToPath(new NodeURL('../migrations/', import.meta.url));

class Prepared {
  readonly database: DatabaseSync;
  readonly query: string;
  readonly values: SQLInputValue[];

  constructor(database: DatabaseSync, query: string, values: SQLInputValue[] = []) {
    this.database = database;
    this.query = query;
    this.values = values;
  }

  bind(...values: SQLInputValue[]) {
    return new Prepared(this.database, this.query, values);
  }

  execute<T>(): D1Result<T> {
    const start = performance.now();
    const statement = this.database.prepare(this.query);
    let changes = 0;
    let lastRowId = 0;
    let results: T[] = [];
    if (statement.columns().length) {
      results = statement.all(...this.values) as T[];
    } else {
      const write = statement.run(...this.values);
      changes = Number(write.changes);
      lastRowId = Number(write.lastInsertRowid);
    }
    return { success: true, results, meta: {
      duration: performance.now() - start, size_after: 0, rows_read: results.length, rows_written: changes,
      last_row_id: lastRowId, changed_db: changes > 0, changes,
    } };
  }

  async all<T>() { return this.execute<T>(); }
  async run<T>() { return this.execute<T>(); }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.database.prepare(this.query).get(...this.values);
    if (!row) return null;
    if (column === undefined) return row as T;
    if (!Object.hasOwn(row, column)) throw new Error('The requested result column is missing.');
    return row[column] as T;
  }
}

function atomic<T>(database: DatabaseSync, work: () => T): T {
  database.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    database.exec('COMMIT');
    return result;
  } catch (error) {
    if (database.isTransaction) database.exec('ROLLBACK');
    throw error;
  }
}

function privateFile(path: string) {
  const file = lstatSync(path);
  if (!file.isFile() || (file.mode & 0o077)) throw new Error('Use a regular data file readable and writable only by its owner.');
}

function createPrivateFile(path: string) {
  const handle = openSync(path, 'wx', 0o600);
  closeSync(handle);
}

function initializeFile(path: string) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  try {
    createPrivateFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  privateFile(path);
}

interface Migration {
  name: string;
  text: string;
  sha256: string;
}

function loadMigrations(directory: string): Migration[] {
  const files = readdirSync(directory).filter((name) => /^\d{4}_[a-z0-9_]+\.sql$/.test(name)).sort();
  if (!files.length || new Set(files.map((name) => name.slice(0, 4))).size !== files.length) {
    throw new Error('The installation does not contain a valid migration chain.');
  }
  return files.map((name) => {
    const text = readFileSync(join(directory, name), 'utf8');
    return { name, text, sha256: createHash('sha256').update(text).digest('hex') };
  });
}

function verifyHistory(database: DatabaseSync, migrations: Migration[]): number {
  const exists = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='wayhearth_migrations'").get();
  if (!exists) return 0;
  const records = database.prepare('SELECT name, sha256 FROM wayhearth_migrations ORDER BY name').all();
  for (const [index, record] of records.entries()) {
    const expected = migrations[index];
    if (record.name !== expected?.name || record.sha256 !== expected.sha256) {
      throw new Error('The database migration history does not match this version.');
    }
  }
  return records.length;
}

async function backupTo(source: DatabaseSync, destination: string) {
  // Claim the path before SQLite opens it so a rehearsal cannot replace another file.
  createPrivateFile(destination);
  try {
    await backup(source, destination);
    privateFile(destination);
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
}

export function openDatabase(path: string, migrationDirectory = defaultMigrations) {
  const migrations = loadMigrations(migrationDirectory);
  const inMemory = path === ':memory:';
  if (!inMemory) initializeFile(path);
  const database = new DatabaseSync(path, { enableForeignKeyConstraints: true, allowExtension: false, timeout: 5_000 });
  try {
    if (!inMemory) database.exec('PRAGMA journal_mode = WAL');
  } catch (error) {
    database.close();
    throw error;
  }

  const prepare = (query: string) => new Prepared(database, query);
  // The portable bridge covers exactly the methods used by the viewer and provider jobs.
  // D1-only Sessions and instance metadata stay in the Cloudflare adapter.
  const db = {
    prepare,
    async batch<T>(statements: Prepared[]) {
      return atomic(database, () => statements.map((statement) => {
        if (statement.database !== database) throw new Error('A transaction cannot use two database connections.');
        return statement.execute<T>();
      }));
    },
  } as unknown as D1Database;
  const sql = { async rows<T>(statement: string, params: string[] = []) {
    return (await prepare(statement).bind(...params).all<T>()).results;
  } } satisfies Sql;

  const verify = () => verifyHistory(database, migrations);
  return {
    db,
    sql,
    migrate() {
      return atomic(database, () => {
        const installed = verify();
        database.exec('CREATE TABLE IF NOT EXISTS wayhearth_migrations (name TEXT PRIMARY KEY, sha256 TEXT NOT NULL) STRICT');
        const insert = database.prepare('INSERT INTO wayhearth_migrations (name, sha256) VALUES (?, ?)');
        for (const migration of migrations.slice(installed)) {
          database.exec(migration.text);
          insert.run(migration.name, migration.sha256);
        }
        return migrations.length - installed;
      });
    },
    healthy() { return verify() === migrations.length; },
    status() { return { applied: verify(), available: migrations.length }; },
    backup(destination: string) { return backupTo(database, destination); },
    close() { database.close(); },
  };
}

export type LocalDatabase = ReturnType<typeof openDatabase>;

export async function restoreDatabase(source: string, destination: string) {
  privateFile(source);
  const database = new DatabaseSync(source, { readOnly: true, allowExtension: false });
  try {
    if (database.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') {
      throw new Error('The backup did not pass the SQLite integrity check.');
    }
    if (!verifyHistory(database, loadMigrations(defaultMigrations))) throw new Error('Select a Wayhearth backup.');
    await backupTo(database, destination);
  } finally {
    database.close();
  }
}
