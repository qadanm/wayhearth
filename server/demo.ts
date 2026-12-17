import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { localDate, nextDate } from '../src/dates.ts';
import type { InstallationConfig } from '../src/installation.ts';
import type { Seed } from '../src/model.ts';
import type { StayImport } from '../src/stay/model.ts';
import { issueLinks, shareOrigin } from '../scripts/plan-ops.ts';
import { issueStayLink } from '../scripts/stay-ops.ts';
import { openDatabase } from './database.ts';
import { stayCopy } from '../src/stay/copy.ts';
import { uiCopy } from '../src/ui-copy.ts';
import { normalizedDocument, saveDocument, starter, translationField } from './owner-records.ts';

export async function createDemo(directory: string, origin: string, installation: InstallationConfig, now = new Date()) {
  const publicOrigin = shareOrigin(origin);
  // A fresh directory prevents the demo command from writing into a real installation.
  await mkdir(directory, { mode: 0o700 });
  const database = openDatabase(join(directory, 'wayhearth.sqlite'));
  try {
    database.migrate();
    const { modules, localization, defaults } = installation;
    const { defaultLocale, enabledLocales } = localization;
    const authoring = { defaultLocale, enabledLocales };
    const zone = defaults.timeZone;
    const start = localDate(now, zone);
    const end = nextDate(nextDate(start));
    const expires = new Date(now.getTime() + defaults.linkTtlDays * 86_400_000);
    const authoredFields = Object.fromEntries(enabledLocales.flatMap((locale) => locale === 'en' ? [] : [
      [translationField('title', locale), uiCopy(locale).schedule],
      [translationField('event', locale), stayCopy(locale).tabs.home],
      [translationField('area', locale), 'Willow'], [translationField('guest', locale), 'Maya'],
    ]));
    const localesWith = (en: string, alternate: (locale: string) => string) => Object.fromEntries(
      enabledLocales.map((locale) => [locale, locale === 'en' ? en : alternate(locale)]),
    );
    const links: Record<string, string> = {};
    let assignment: StayImport['trips'][number] | undefined;
    if (modules.trips) {
      const entry = starter('trip', {
        ...authoredFields, start, end, zone,
        titleEn: 'Demo trip · Willow District',
        eventEn: 'Meet at the reading room',
      }, now, modules, authoring);
      const seed = entry.data as Seed;
      await saveDocument(database.sql, 'trip', seed, now);
      const role = seed.events[0].visibility[0];
      assignment = { tripId: entry.id, role };
      const result = await issueLinks(database.sql, entry.id, [role], publicOrigin, expires, now);
      links.trip = result[role]!;
    }
    if (modules.stays) {
      const guide = normalizedDocument('guide', {
        id: 'demo-reading-room',
        sections: [{
          key: 'arrivalAndAccess', title: localesWith('When you get here', (locale) => stayCopy(locale).arrivalAccess),
          body: localesWith('Meet at the reading room in the fictional Willow District.', (locale) => stayCopy(locale).arrivalHelp),
        }, {
          key: 'bathroomLaundry', title: localesWith('Towels & toiletries', (locale) => stayCopy(locale).tabs.home),
          body: localesWith('Spare towels and an unopened toothbrush are on the bathroom shelf.', (locale) => stayCopy(locale).tabs.home),
        }, {
          key: 'foodAndKitchen', title: localesWith('Drinking water', (locale) => stayCopy(locale).tabs.home),
          body: localesWith('Fill a glass from the filter jug in the fridge.', (locale) => stayCopy(locale).tabs.home),
          steps: [{ text: localesWith('Lift the lid to refill the jug from the kitchen tap.', (locale) => stayCopy(locale).tabs.home) }],
        }],
      }, modules, authoring);
      await saveDocument(database.sql, 'guide', guide.data, now);
      const entry = starter('stay', {
        ...authoredFields, start, end, zone,
        titleEn: 'Demo stay · Willow District',
        areaEn: 'Willow District',
        guestEn: 'Maya',
      }, now, modules, authoring).data as StayImport;
      const stay = { ...entry.stay, homeProfileId: guide.id };
      const trips = assignment ? [assignment] : [];
      const first = normalizedDocument('stay', { ...entry, stay, trips }, modules, authoring).data;
      const second = normalizedDocument('stay', { ...entry, stay, trips,
        member: { ...entry.member, id: entry.member.id + '-second', displayName: localesWith('Rami', () => 'Rami') },
      }, modules, authoring).data;
      for (const [index, document] of [first, second].entries()) {
        const localStay = document as StayImport;
        await saveDocument(database.sql, 'stay', localStay, now);
        links[`guest${index + 1}`] = await issueStayLink(database.sql, localStay.member.id, publicOrigin, expires, now);
      }
    }
    await writeFile(join(directory, 'demo-links.json'), JSON.stringify(links, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(join(directory, 'demo-installation.json'),
      JSON.stringify({ ...installation, providers: { mode: 'manual', enabled: [] } }, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 });
  } finally {
    database.close();
  }
}
