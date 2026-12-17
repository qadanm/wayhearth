import { z } from 'zod';
import { authoredPublicCopy } from '../../i18n/validation.ts';
import type { AuthoredLocales } from '../../i18n/validation.ts';
import { catalogIds, catalogPrice } from './index.ts';
import type { ActivityRecord } from './types.ts';

const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/);
const safeText = z.string().trim().min(1).max(720).refine((value) =>
  !/[\p{Cc}<>\u202a-\u202e\u2066-\u2069]/u.test(value), 'Use plain public text');
const localMinutes = z.tuple([z.int().min(0).max(1439), z.int().min(1).max(1440)]).refine(([open, close]) => open < close);
const publicSource = z.url({ protocol: /^https$/ }).max(360).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.port && !url.search && !url.hash &&
    !/^(?:\[|\d+(?:\.\d+){3}$)|(?:^|\.)(?:local|localhost|internal|test)$/i.test(url.hostname);
}, 'Use a public HTTPS organizer or venue page without query or credentials');

export function installationCatalog(id: string, document: unknown, locales: AuthoredLocales): ActivityRecord[] {
  const text = authoredPublicCopy(safeText, locales);
  const record = z.strictObject({
    id: identifier, title: text, pitch: text, area: text, location: safeText.max(100),
    tags: z.array(identifier).max(20), category: z.enum(['cars', 'adventure', 'quirky', 'food', 'games', 'nearby']),
    effort: z.enum(['quick', 'half_day', 'full_day']), travel: text,
    onSite: z.tuple([z.int().min(5).max(720), z.int().min(5).max(720)]).refine(([min, max]) => min <= max),
    transitBuffer: z.int().min(0).max(720), solo: z.boolean(), daylight: z.boolean(), indoor: z.boolean(),
    accessible: z.boolean().optional(), evening: z.boolean(), minimumAge: z.int().min(0).max(125),
    priority: z.enum(['top', 'recommended', 'stretch']),
    status: z.enum(['published_date', 'regular_hours', 'needs_check', 'tentative']),
    checkedOn: z.iso.date(), price: catalogPrice, priceNote: text, hours: text, checks: text,
    sources: z.array(publicSource).min(1).max(6),
    weekdays: z.array(z.int().min(0).max(6)).max(7).optional(),
    publishedDates: z.array(z.iso.date()).max(90).optional(), closedDates: z.array(z.iso.date()).max(90).optional(),
    localMinutes: localMinutes.optional(),
  }).refine((activity) => !catalogIds.has(activity.id) && activity.id.startsWith(id + '-'), 'Prefix activity IDs with their catalog ID.');
  const parsed = z.strictObject({ schemaVersion: z.literal(1), id: z.literal(id), activities: z.array(record).min(1).max(50) }).parse(document);
  if (new Set(parsed.activities.map((activity) => activity.id)).size !== parsed.activities.length) throw new Error('Catalog activity IDs must be unique.');
  return parsed.activities.map((entry) => ({ ...entry, region: 'installation' }));
}

export function installationCatalogMap(parts: ActivityRecord[][]) {
  const entries = parts.flat();
  const result = new Map(entries.map((record) => [record.id, record]));
  if (result.size !== entries.length) throw new Error('Installed activity catalog IDs must be unique.');
  return result;
}
