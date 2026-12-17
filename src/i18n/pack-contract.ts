import { guideMessages } from '../stay/guide-copy.ts';
import { ownerCopy } from '../../server/owner-copy.ts';
import { stayMessages as planner } from '../../public/ui/stay-messages.js';
import { tripInteraction } from './trip-interaction.ts';
import { messageManifest } from './manifest.ts';
import { validatePackManifest, validatePackMessages } from './registry.ts';
import type { LocalePack } from './runtime.ts';

const templates = {
  'trip.timeRange': '{from} – {to}',
  'trip.freeDays.one': '{count} full day together',
  'trip.freeDays.other': '{count} full days together',
  'trip.fromTime': 'After {time}',
  'trip.duration.both': '{hours} hr {minutes} min',
  'trip.duration.hours': '{hours} hr',
  'trip.duration.minutes': '{minutes} min',
  'trip.nights.one': '{count} night',
  'trip.nights.other': '{count} nights',
  'trip.todayAria': 'Today is {date}',
  'guest.welcome.named': 'Welcome, {name}',
  'guest.welcome.anonymous': 'Welcome',
  'guest.welcomeBack.named': 'Welcome back, {name}',
  'guest.welcomeBack.anonymous': 'Welcome back',
  'guest.durationRange.minutes': '{from}–{to} min',
  'guest.durationRange.hours': '{from}–{to} hr',
  'guest.resultCount.one': '{total} idea',
  'guest.resultCount.other': '{total} ideas',
  'guest.source': 'Source {index}',
  'guest.minimumTotal': 'At least {price} for two',
  'guest.donation': '{price} suggested donation',
  'guest.estimatedPrice': 'About {price}',
  'projection.driveTime.one': 'About {minutes} minute of driving.',
  'projection.driveTime.other': 'About {minutes} minutes of driving.',
  'projection.arriveCity': 'Arrive in {city}',
  'projection.leaveCity': 'Leave {city}',
  'projection.spokenRoute': '{from} to {to}',
  'exportActions.title': 'Download your {format} itinerary',
  'planner.count.one': '{total} idea',
  'planner.count.other': '{total} ideas',
  'planner.partyCount.one': '{total} person',
  'planner.partyCount.other': '{total} people',
};

export function translationTemplate(locale?: string, includeInteraction = true): Record<string, string> {
  const messages: Record<string, string> = {};
  function collect(value: unknown, prefix: string) {
    if (typeof value === 'string') messages[prefix] = value;
    else if (value && typeof value === 'object') {
      for (const [key, entry] of Object.entries(value)) collect(entry, `${prefix}.${key}`);
    }
  }
  for (const [namespace, catalog] of Object.entries(messageManifest)) {
    if (namespace !== 'languageNames') collect(catalog.en, namespace);
  }
  if (includeInteraction) {
    collect(tripInteraction.en, 'tripInteraction');
    collect(guideMessages, 'guide');
  }
  collect(ownerCopy.en, 'owner');
  collect(planner.en, 'planner');
  const template: Record<string, string> = { ...messages, ...templates };
  if (locale) {
    const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;
    for (const [key, value] of Object.entries(templates)) {
      // Each locale supplies the plural forms used by its own CLDR rules.
      if (key.endsWith('.other')) for (const category of categories) template[key.replace(/\.other$/, `.${category}`)] ??= value;
    }
  }
  return Object.fromEntries(Object.entries(template).sort(([a], [b]) => a.localeCompare(b, 'en')));
}

export function buildLocalePack(manifestInput: unknown, messageInput: unknown): LocalePack {
  const manifest = validatePackManifest(manifestInput);
  const script = new Intl.Locale(manifest.locale).maximize().script;
  const exportFont = manifest.fontRoles?.export;
  if (script && !['Latn', 'Cyrl', 'Grek'].includes(script) && exportFont !== 'custom') {
    throw new Error('Choose an available export font for this pack’s writing system.');
  }
  const template = translationTemplate(manifest.locale, false);
  const contract = Object.fromEntries(Object.entries(template).map(([key, value]) => [key,
    [...new Set([...value.matchAll(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g)].map((match) => match[1]))],
  ]));
  const messages = validatePackMessages(messageInput, contract, Object.fromEntries(
    [...Object.keys(tripInteraction.en).map(key => ['tripInteraction.' + key, []]),
      ...Object.keys(guideMessages).map(key => ['guide.' + key, []])],
  ));
  for (const key of ['exports.fileBase', 'exports.optionalFileBase']) {
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N}-]{0,79}$/u.test(messages[key])) throw new Error(`Use a portable filename for ${key}.`);
  }
  return { manifest, messages };
}
