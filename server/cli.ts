import { calendarBusy } from './availability.ts';
import { readFile, stat } from 'node:fs/promises';
import { buildLocalePack, translationTemplate } from '../src/i18n/pack-contract.ts';
import { canonicalLocale } from '../src/i18n/registry.ts';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { openDatabase, restoreDatabase } from './database.ts';
import { withLocaleContext } from '../src/i18n/scope.ts';
import { loadInstallationFiles } from './locale-files.ts';
import { createDemo } from './demo.ts';
import { databasePath, initializeOwner, installationContents, readOwnerKey } from './settings.ts';

const usage = 'Commands: doctor, migrate, init-owner, demo <new-directory>, locale-template <locale>, locale-check <pack-directory>, backup <file>, restore <backup> <new-file>, calendar-busy <file.ics> <start> <end> <zone>';

async function run([command, ...args]: string[]) {
  if (command === 'calendar-busy' && args.length === 4) {
    const [file, start, end, zone] = args;
    if ((await stat(file)).size > 5_000_000) throw new Error('Calendar export exceeds 5 MB.');
    let blocks;
    try { blocks = calendarBusy(await readFile(file, 'utf8'), start, end, zone); }
    catch { throw new Error('Calendar could not be converted. Check the date range, time zone and iCalendar export.'); }
    console.log(JSON.stringify(blocks, null, 2));
    return;
  }
  if (command === 'locale-template' && args.length === 1) {
    const locale = canonicalLocale(args[0]);
    if (!locale || !Intl.DateTimeFormat.supportedLocalesOf([locale]).length) throw new Error('Unsupported locale.');
    console.log(JSON.stringify(translationTemplate(locale), null, 2));
    return;
  }
  if (command === 'locale-check' && args.length === 1) {
    const read = async (file: string) => {
      const bytes = await readFile(resolve(args[0], file));
      if (bytes.length > 1_200_000) throw new Error('Pack file exceeds 1.2 MB.');
      return JSON.parse(bytes.toString('utf8'));
    };
    const pack = buildLocalePack(await read('manifest.json'), await read('messages.json'));
    console.log(JSON.stringify({ locale: pack.manifest.locale, messages: Object.keys(pack.messages).length, review: pack.manifest.reviewStatus }));
    return;
  }
  if (command === 'demo' && args.length === 1) {
    const origin = process.env.WAYHEARTH_ORIGIN ?? `http://127.0.0.1:${process.env.WAYHEARTH_PORT ?? '8787'}`;
    const { installation, packs, activities } = await loadInstallationFiles(installationContents());
    await withLocaleContext({ packs, activities }, () => createDemo(resolve(args[0]), origin, installation));
    console.log('Synthetic records created in the new directory. Open the protected demo-links.json file for the links.');
    return;
  }
  if (command === 'init-owner' && !args.length) {
    initializeOwner();
    console.log('Owner key created in the private data directory. Restart the service to open the owner page.');
    return;
  }
  if (command === 'restore' && args.length === 2) {
    await restoreDatabase(resolve(args[0]), resolve(args[1]));
    console.log('Backup restored to a new database. Verify it before switching the service.');
    return;
  }
  if (command === 'doctor' && !args.length) {
    const { installation: config } = await loadInstallationFiles(installationContents());
    const initialized = existsSync(databasePath);
    let migrations;
    if (initialized) {
      const instance = openDatabase(databasePath);
      try { migrations = instance.status(); } finally { instance.close(); }
    }
    console.log(JSON.stringify({ node: process.versions.node, modules: config.modules,
      locale: config.localization.defaultLocale, providerMode: config.providers.mode,
      ownerKey: Boolean(readOwnerKey()), initialized, migrations }, null, 2));
    return;
  }
  if ((command === 'migrate' && !args.length) || (command === 'backup' && args.length === 1)) {
    if (command === 'backup' && !existsSync(databasePath)) throw new Error('Migrate the local database before taking a backup.');
    const database = openDatabase(databasePath);
    try {
      if (command === 'migrate') console.log(`Applied ${database.migrate()} pending migrations.`);
      else {
        if (!database.healthy()) throw new Error('Migrations are pending.');
        await database.backup(resolve(args[0]));
        console.log('Private backup saved.');
      }
    } finally {
      database.close();
    }
    return;
  }
  console.error(usage);
  process.exitCode = 1;
}

if (import.meta.main) {
  try {
    await run(process.argv.slice(2));
  } catch {
    console.error('The command failed. Check file access, configuration and migration status. Backup destinations and owner key files must be new.');
    process.exitCode = 1;
  }
}
