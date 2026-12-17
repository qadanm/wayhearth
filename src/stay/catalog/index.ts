import { z } from 'zod';
import { nextDate } from '../../dates.ts';
import { authoredFallbackLocale, installationActivities } from '../../i18n/runtime.ts';
import { resolveContent } from '../../i18n/content.ts';
import { referencePublicCopy } from '../../i18n/validation.ts';
import { activities } from './data.ts';
import type { ActivityCategory, ActivityObservation, ActivityRecord, ActivityView, CatalogContext, HostAvailability } from './types.ts';
export type { ActivityCategory, ActivityObservation, ActivityRecord, ActivityView, CatalogContext } from './types.ts';

const indexed = new Map(activities.map((activity) => [activity.id, activity]));
export const catalogIds: ReadonlySet<string> = new Set(indexed.keys());

const approvedOrigins = new Set(activities.flatMap((activity) => activity.sources.map((source) => new URL(source).hostname.replace(/^www\./, ''))));
const sourceUrl = z.url({ protocol: /^https$/ }).refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  const official = approvedOrigins.has(url.hostname.replace(/^www\./, ''));
  const publicParkPage = url.hostname.replace(/^www\./, '') === 'parks.ca.gov' && /^\?page_id=\d+$/.test(url.search);
  return official && !url.username && !url.password && !url.port && !url.hash && (!url.search || publicParkPage);
}, 'Use an approved public organizer, venue or agency link');
const safeCopy = z.string().trim().min(1).max(1000).refine((value) => !/[\u202a-\u202e\u2066-\u2069\u0000-\u001f]/u.test(value), 'Use plain public copy');
const localized = referencePublicCopy(safeCopy);
export const catalogAmount = z.number().nonnegative().max(10_000).nullable();
const dateList = z.array(z.iso.date()).max(128).refine((dates) => new Set(dates).size === dates.length, 'Dates must be distinct');
const bounds = z.tuple([z.int().min(0).max(1439), z.int().min(1).max(1440)])
  .refine(([open, close]) => open < close, 'Opening time must precede closing time');
export const catalogPrice = z.object({
  admission: catalogAmount, sharedParking: catalogAmount, extrasPerPerson: catalogAmount,
  status: z.enum(['published', 'donation', 'unknown', 'estimate']),
  ageDiscount: z.object({ min: z.number().int().nonnegative(), max: z.number().int().max(125), admission: z.number().nonnegative().max(10_000) })
    .strict().refine(({ min, max }) => min <= max, 'Age discount must have a valid inclusive range').optional(),
}).strict().refine(({ status, admission, ageDiscount }) => (status === 'unknown') === (admission === null) &&
  (!ageDiscount || (admission !== null && ageDiscount.admission <= admission)), 'Set a matching price status and admission');
const observationSchema = z.object({
  id: z.string().refine((value) => catalogIds.has(value), 'Unknown activity ID'),
  checkedOn: z.iso.date(), sources: z.array(sourceUrl).min(1).max(6),
  price: catalogPrice.optional(), priceNote: localized.optional(), hours: localized.optional(), checks: localized.optional(),
  minimumAge: z.number().int().min(0).max(125).optional(),
  publishedDates: dateList.optional(), closedDates: dateList.optional(), reopenedDates: dateList.optional(),
  weekdayMinutes: z.partialRecord(z.enum(['0', '1', '2', '3', '4', '5', '6']), bounds).optional(),
  dateMinutes: z.record(z.iso.date(), bounds).refine((entries) => Object.keys(entries).length <= 64, 'Provide at most 64 specific dates').optional(),
}).strict().superRefine((record, ctx) => {
  if (record.price && !record.priceNote) {
    ctx.addIssue({ code: 'custom', message: 'An updated price needs a localized price note', path: ['priceNote'] });
  }
  if (record.publishedDates && indexed.get(record.id)?.status !== 'published_date') {
    ctx.addIssue({ code: 'custom', message: 'Date updates are for dated events. Use closure observations for regular venues.', path: ['publishedDates'] });
  }
  if ((record.weekdayMinutes || record.dateMinutes) && !record.hours) {
    ctx.addIssue({ code: 'custom', message: 'Numeric hours need a localized hours note', path: ['hours'] });
  }
  if ([...(record.publishedDates ?? []), ...(record.reopenedDates ?? []), ...Object.keys(record.dateMinutes ?? {})].some((date) => record.closedDates?.includes(date))) {
    ctx.addIssue({ code: 'custom', message: 'A date cannot be both published and closed', path: ['publishedDates'] });
  }
});

export function validateCatalogObservation(input: unknown): ActivityObservation {
  return observationSchema.parse(input);
}

export function validateCatalog(input: unknown): ActivityObservation[] {
  return z.array(observationSchema).max(catalogIds.size)
    .refine((records) => new Set(records.map((record) => record.id)).size === records.length, 'Each activity can have one observation in this import')
    .parse(input);
}

export function lookupActivity(id: string, observations: ActivityObservation | ActivityObservation[] = []): ActivityRecord | undefined {
  const baseline = installationActivities()?.get(id) ?? indexed.get(id);
  if (!baseline) return;
  const versions = (Array.isArray(observations) ? observations : [observations])
    .filter((record) => record.id === id && record.checkedOn >= baseline.checkedOn)
    .sort((a, b) => a.checkedOn.localeCompare(b.checkedOn));
  return versions.reduce<ActivityRecord>((activity, observation) => {
    const { closedDates, reopenedDates, ...update } = observation;
    return {
      ...activity, ...update,
      ...(update.hours ? { localMinutes: undefined, weekdayMinutes: update.weekdayMinutes, dateMinutes: update.dateMinutes } : {}),
      priceCheckedOn: update.price ? update.checkedOn : activity.priceCheckedOn ?? activity.checkedOn,
      hoursCheckedOn: update.hours ? update.checkedOn : activity.hoursCheckedOn ?? activity.checkedOn,
      closedDates: [...new Set([...(activity.closedDates ?? []), ...(closedDates ?? [])])],
      reopenedDates: [...new Set([...(activity.reopenedDates ?? []), ...(reopenedDates ?? [])])]
        .filter((date) => !closedDates?.includes(date)),
      sources: [...new Set([...activity.sources, ...observation.sources])],
    };
  }, baseline);
}

const dayMs = 86_400_000;

function weekday(date: string) {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

function openingHours(activity: ActivityRecord, date: string) {
  return activity.dateMinutes?.[date] ?? activity.dateMinutes?.[date.slice(5)] ?? activity.weekdayMinutes?.[weekday(date)] ?? activity.localMinutes;
}

function inRange(date: string, range: { start: string; end: string }) {
  return range.start <= date && date <= range.end;
}

function ageBounds(band?: string): [number, number] {
  const ages = band?.match(/\d+/g)?.map(Number) ?? [];
  if (!ages.length) return band?.toLowerCase().includes('adult') ? [18, 125] : [0, 125];
  return [ages[0], ages[1] ?? 125];
}

function priceView(activity: ActivityRecord, ages: [number, number]): ActivityView['price'] {
  const { ageDiscount, ...observed } = activity.price;
  const { admission, extrasPerPerson, sharedParking } = observed;
  const guestRate = ageDiscount && ages[0] >= ageDiscount.min && ages[1] <= ageDiscount.max ? ageDiscount.admission : admission;
  const totalForTwo = guestRate === null || admission === null ? null : guestRate + admission + 2 * (extrasPerPerson ?? 0) + (sharedParking ?? 0);
  return { ...observed, admission: guestRate, totalForTwo, incomplete: sharedParking === null || observed.status !== 'published' };
}

function freeDays(ctx: CatalogContext): string[] {
  const earliest = ctx.today < ctx.startDate ? ctx.startDate : ctx.today;
  const blocked = new Set(ctx.blockedDates ?? []);
  const dates = [];
  for (let date = earliest; date <= ctx.endDate && dates.length < 366 && Date.parse(date) - Date.parse(earliest) < 366 * dayMs; date = nextDate(date)) {
    if (!blocked.has(date) && !ctx.away?.some((away) => inRange(date, away))) dates.push(date);
  }
  return dates;
}

function supportsDate(activity: ActivityRecord, date: string, ctx: CatalogContext, host?: HostAvailability) {
  if (activity.publishedDates && !activity.publishedDates.includes(date)) return false;
  const reopened = activity.reopenedDates?.includes(date);
  if (!reopened && activity.weekdays && !activity.weekdays.includes(weekday(date))) return false;
  if (activity.seasonalDates && !inRange(date, activity.seasonalDates)) return false;
  if (!reopened && (activity.closedDates?.some((closed) => closed === date || closed === date.slice(5)) ||
    activity.closedRanges?.some((range) => inRange(date, range)))) return false;
  if (ctx.lowEffortDates?.includes(date) && activity.onSite[0] + activity.transitBuffer > 120) return false;
  if (ctx.preferredParty === 'together' && (host === 'unavailable' || (host === 'after-work' && !activity.evening))) return false;
  // A weekday regional flight stays a check-with-host option, unless daytime availability is explicitly ruled out.
  if (activity.id === 'el-centro' && (host === 'unavailable' || host === 'after-work')) return false;
  const hours = openingHours(activity, date);
  const close = hours?.[1] ?? (activity.daylight ? 1000 : undefined);
  if (date === ctx.today && ctx.nowMinute !== undefined && close !== undefined) {
    const travel = activity.transitBuffer / 2;
    const earliestStart = Math.max(ctx.nowMinute + travel, hours?.[0] ?? 0);
    const finish = earliestStart + activity.onSite[0];
    if (finish > close || (ctx.timeBudgetMinutes !== undefined && finish + travel - ctx.nowMinute > ctx.timeBudgetMinutes)) return false;
  }
  return true;
}

function mapsUrl(activity: ActivityRecord) {
  const publicPlace = activity.id === 'el-centro' ? 'Advanced Air, Hawthorne Municipal Airport, California' : activity.location;
  const query = new URLSearchParams({ api: '1', query: publicPlace });
  return `https://www.google.com/maps/search/?${query}`;
}

function rankedScore(activity: ActivityRecord, summary: ActivityView, ctx: CatalogContext) {
  const interest = (ctx.interests ?? []).filter((tag) => activity.tags.includes(tag) || activity.category === tag).length;
  const interests = Math.min(35, interest * 10);
  const admission = summary.price.admission === null ? 0 : Math.max(0, 18 - summary.price.admission / 2);
  const effort = activity.effort === 'quick' ? 16 : activity.effort === 'half_day' ? 9 : 2;
  const editorial = activity.priority === 'top' ? 10 : activity.priority === 'recommended' ? 5 : 0;
  const explicit = ctx.featuredIds?.includes(activity.id) ? 8 : 0;
  const occurrenceSoon = activity.status === 'published_date' && summary.primaryDate
    ? Date.parse(summary.primaryDate) - Date.parse(ctx.today) <= 4 * dayMs ? 32 : 13
    : 0;
  return interests + admission + effort + editorial + explicit + occurrenceSoon + (summary.fresh ? 5 : 0);
}

export function projectActivities(ctx: CatalogContext): ActivityView[] {
  const custom = installationActivities();
  const candidates = ctx.region === 'none' ? [...(custom?.values() ?? [])] : activities;
  if (!candidates.length) return [];
  const dates = freeDays(ctx);
  const hosts = new Map(ctx.hostAvailability?.map(({ date, status }) => [date, status]));
  const observations = (ctx.observations ?? []).filter((record) => record.checkedOn <= ctx.today);
  const rejected = new Set(ctx.rejectedIds ?? []);
  const ages = ageBounds(ctx.guestAgeBand);
  const ranked = candidates.flatMap((entry) => {
    const activity = lookupActivity(entry.id, observations)!;
    if (rejected.has(activity.id) || activity.minimumAge > ages[0] || (ctx.preferredParty === 'solo' && !activity.solo)) return [];
    const price = priceView(activity, ages);
    const priceCheckedOn = activity.priceCheckedOn ?? activity.checkedOn;
    const hoursCheckedOn = activity.hoursCheckedOn ?? activity.checkedOn;
    const hours = openingHours(activity, ctx.today);
    const verifiedOn = priceCheckedOn < hoursCheckedOn ? priceCheckedOn : hoursCheckedOn;
    const fresh = Date.parse(ctx.today) - Date.parse(verifiedOn) <= 45 * dayMs && ctx.today >= verifiedOn;
    const knownCost = (price.status === 'published' || price.status === 'estimate') && price.admission !== null;
    if (ctx.maxAdmission !== undefined && (!knownCost || (price.admission ?? Infinity) + (price.extrasPerPerson ?? 0) > ctx.maxAdmission)) return [];
    const totalDuration: [number, number] = [activity.onSite[0] + activity.transitBuffer, activity.onSite[1] + activity.transitBuffer];
    if (ctx.timeBudgetMinutes !== undefined && totalDuration[0] > ctx.timeBudgetMinutes) return [];
    const activityDates = activity.region === 'imperial_valley_add_on' ? [] : dates.filter((date) => supportsDate(activity, date, ctx, hosts.get(date)));
    // Dated entries never appear after their last valid occurrence. Remote add-ons remain browse-only.
    if (activity.status === 'published_date' && !activityDates.length) return [];
    const targeted = ctx.preferredDates?.[activity.id]?.find((date) => activityDates.includes(date));
    const text = (value: ActivityRecord['title']) => resolveContent(value, ctx.locale, authoredFallbackLocale())?.text;
    const title = text(activity.title), pitch = text(activity.pitch), area = text(activity.area);
    if (!title || !pitch || !area) return [];
    const model: ActivityView = {
      id: activity.id, title, pitch, area, location: activity.location, category: activity.category,
      tags: activity.tags, price, priceNote: text(activity.priceNote) ?? '', hours: text(activity.hours) ?? '',
      checks: text(activity.checks) ?? '', duration: activity.onSite, totalDuration, effort: activity.effort,
      travel: text(activity.travel) ?? '', solo: activity.solo, daylight: activity.daylight, indoor: activity.indoor, accessible: activity.accessible ?? null,
      evening: activity.evening, status: activity.status, checkedOn: activity.checkedOn, priceCheckedOn, hoursCheckedOn, fresh, sources: activity.sources,
      todayHours: hours ? { start: hours[0], end: hours[1] } : null,
      mapUrl: mapsUrl(activity), dates: activityDates, primaryDate: targeted ?? (activity.status === 'published_date' ? activityDates[0] ?? null : null),
      afterWorkDates: activityDates.filter((date) => hosts.get(date) === 'after-work' && activity.evening),
      hostCheckDates: activityDates.filter((date) => (hosts.get(date) !== 'available' && hosts.get(date) !== 'after-work') ||
        (activity.id === 'el-centro' && weekday(date) === 5 && hosts.get(date) !== 'available')),
    };
    const score = rankedScore(activity, model, ctx) + (targeted ? 4 : 0);
    return [{ model, score }];
  });
  ranked.sort((a, b) => b.score - a.score || a.model.totalDuration[0] - b.model.totalDuration[0] ||
    (a.model.price.admission ?? Infinity) - (b.model.price.admission ?? Infinity) || a.model.id.localeCompare(b.model.id));
  return ranked.map(({ model }) => model);
}

export function recommendActivities(inventory: ActivityView[], date: string, limit = 3): ActivityView[] {
  const eligible = inventory.filter((item) => item.dates.includes(date) && item.status !== 'tentative');
  const ranked = [...eligible.filter((item) => item.status === 'published_date' && item.primaryDate === date),
    ...eligible.filter((item) => item.status !== 'published_date' || item.primaryDate !== date)];
  const categories = new Set<ActivityCategory>();
  const distinct = ranked.filter((item) => {
    if (categories.has(item.category)) return false;
    categories.add(item.category);
    return true;
  });
  if (distinct.length >= limit) return distinct.slice(0, limit);
  return [...distinct, ...ranked.filter((item) => !distinct.includes(item))].slice(0, limit);
}
