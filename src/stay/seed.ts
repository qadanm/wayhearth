import { z } from 'zod';
import { localDate, zonedDateTime } from '../dates.ts';
import { authoredLocale, authoredPublicCopy } from '../i18n/validation.ts';
import type { AuthoredLocales } from '../i18n/validation.ts';
import type { Localized } from '../model.ts';
import { audiences } from '../model.ts';
import { installationActivities } from '../i18n/runtime.ts';
import { catalogIds } from './catalog/index.ts';
import { guidePhoto, maxGuidePhotos, maxGuideSteps } from './guide.ts';
import { availabilityStates, homeKeys, stayStates } from './model.ts';
import type { HomeProfile, StayImport, StayPlanDefinition } from './model.ts';

const identifier = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
const localDay = z.iso.date();
const privateValue = /(?:\b(?:wifi|wi-fi|network|door|entry|garage|gate|security|alarm|access|safe|lockbox)\b[^\n]{0,30}\b(?:password|passcode|code|pin)\s*[:=]\s*\S+|\b(?:password|passcode|door code|entry code|lockbox code|pin)\b\s*(?:is|:)\s*(?!needed\b|required\b|available\b)[\p{L}\p{N}\-_]{3,}|\b\d{1,6}\s+[\p{L}\s.]{1,30}\b(?:avenue|street|drive|lane|road|boulevard|way|court|place|ave|blvd|rd|ln|ct)\b|\b\d{2}\.\d{3,}\s*[,\u060C]\s*-?\d{2,3}\.\d{3,}\b|\b(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[a-z]{2,}\b)|(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4})/iu;
const publicText = (max: number) => z.string().trim().min(1).max(max).refine((value) => !privateValue.test(value), 'Keep private household details and contact information out of the guide copy');
const publicUrl = z.string().max(500).refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}, 'Use a public HTTPS link without credentials, query parameters or fragments');
const contactUrl = z.union([z.string().regex(/^tel:\+1[2-9]\d{9}$/), publicUrl]);
const emailUrl = z.string().max(260).regex(/^mailto:[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i);
const zone = z.string().refine((value) => {
  try { zonedDateTime(0, value); return /^(?:[A-Za-z]+\/[^\s]+|UTC)$/.test(value); } catch { return false; }
}, 'Use an IANA time zone');
const activityId = identifier.refine((value) => catalogIds.has(value) || installationActivities()?.has(value) === true, 'Activity does not exist in the curated catalog');
const instant = z.iso.datetime({ offset: true, precision: 0 });

function authoringSchemas(authoring?: AuthoredLocales) {
  const localized = (max: number) => authoredPublicCopy(publicText(max), authoring);
  const personName = authoredPublicCopy(publicText(80), authoring);
  const contact = z.strictObject({ approved: z.literal(true), label: localized(60), url: contactUrl });
  const photo = z.string().refine(value => Boolean(guidePhoto(value)), 'Use a small JPEG without metadata.');
  const step = z.strictObject({ text: localized(280), photo: photo.optional() });
  const section = z.strictObject({ key: z.enum(homeKeys), title: localized(90), body: localized(1100),
    links: z.array(z.strictObject({ label: localized(70), url: z.union([contactUrl, emailUrl]) })).max(4).optional(), steps: z.array(step).max(maxGuideSteps).optional() })
    .refine(section => ['hostContact', 'emergencyAndExit'].includes(section.key) ||
      (section.links ?? []).every(link => publicUrl.safeParse(link.url).success),
      'Use contact links only in the host contact or emergency section');
  const sections = z.array(section).max(homeKeys.length).refine(items =>
    items.flatMap(item => item.steps ?? []).filter(item => item.photo).length <= maxGuidePhotos, 'A guide supports up to five photos.');
  const homeContent = { sections, hostContact: contact.optional() };
  const busy = z.strictObject({ start: instant, end: instant, label: localized(40).optional() })
    .refine(item => Date.parse(item.start) < Date.parse(item.end), 'Busy windows must end after they start.');
  const entry = z.strictObject({ label: localized(80), code: z.string().regex(/^[A-Za-z0-9 #*–-]{3,24}$/),
    from: instant, until: instant }).refine(item => Date.parse(item.from) < Date.parse(item.until), 'Entry access must end after it starts.');
  const availability = z.strictObject({ date: localDay, status: z.enum(availabilityStates), note: localized(220).optional() });
  const window = z.strictObject({ date: localDay, kind: z.enum(['arrival', 'suggestion', 'tentative_departure']), activityIds: z.array(activityId).max(12), note: localized(280).optional() });
  const staySchema = z.strictObject({
    schemaVersion: z.literal(1),
    stay: z.strictObject({
      id: identifier, title: localized(100), area: localized(90), cityRegion: z.enum(['southern_california', 'none']), timeZone: zone,
      forecastArea: z.literal('LAX').optional(),
      countryCode: z.string().regex(/^[A-Z]{2}$/).optional(), transitGuide: z.enum(['la-metro', 'none']).optional(),
      startDate: localDay, endDate: localDay, endStatus: z.enum(stayStates), homeProfileId: identifier.optional(),
      home: z.strictObject(homeContent).optional(), availability: z.array(availability).max(180), busy: z.array(busy).max(240).optional(),
    }),
    member: z.strictObject({
      id: identifier, displayName: personName, ageBand: z.enum(['18–20', '21+', 'unknown']).optional(),
      maxAdmission: z.int().min(0).max(500).optional(),
      interests: z.array(identifier).max(24), featuredIds: z.array(activityId).max(44), excludedActivityIds: z.array(activityId).max(44),
      windows: z.array(window).max(120), excursion: z.strictObject({ activityId, status: z.literal('tentative'), dates: z.array(localDay).max(12) }).optional(),
      home: z.strictObject(homeContent).optional(), entry: entry.optional(),
      wifi: z.strictObject({ network: z.string().min(1).max(128), password: z.string().min(1).max(128), label: localized(80), instructions: localized(280) }).optional(),
    }),
    trips: z.array(z.strictObject({ tripId: identifier, role: z.enum(audiences) })).max(12),
  });
  const homeSchema = z.strictObject({ id: identifier, ...homeContent });
  const planSchema = z.strictObject({
    id: identifier, stayId: identifier, memberId: identifier.optional(), activityId, occurrenceId: identifier.optional(),
    start: z.union([instant, localDay]), end: z.union([instant, localDay]).nullable(), status: z.enum(['confirmed', 'cancelled', 'completed']), note: localized(650).optional(),
  });
  return { staySchema, homeSchema, planSchema };
}

const legacy = z.object({
  schemaVersion: z.literal(1), stay: z.object({
    id: identifier, displayName: publicText(80), languageDefault: z.literal('en'), languages: z.array(authoredLocale).min(1).max(16),
    startLocalDate: localDay, endLocalDate: localDay, endStatus: z.enum(stayStates), departureFlight: z.null(), homeArea: publicText(90), timezone: zone,
    guestAgeBand: z.enum(['18–20', '21+', 'unknown']), interests: z.array(identifier), previouslyVisitedSpecificPlaces: z.array(activityId),
    existingTripReference: identifier, existingAudience: z.enum(audiences),
    awayPeriod: z.object({ canonicalTripRef: identifier }), homeManualProfileId: identifier.nullable(),
    plannedExcursion: z.object({ catalogId: activityId, status: z.literal('tentative'), dates: z.array(localDay) }).optional(),
  }), featuredActivityIds: z.array(activityId),
  suggestedWindows: z.array(z.object({ date: localDay, status: z.enum(['arrival', 'suggestion', 'tentative_departure']), activityIds: z.array(activityId).optional() })),
});

function checked<T>(result: { success: true; data: T } | { success: false; error: z.ZodError }): T {
  if (result.success) return result.data;
  throw new Error(result.error.issues.map(({ path, message }) => `${path.join('.') || 'input'} — ${message}`).join('\n'));
}

function unique(values: readonly string[], label: string) {
  if (new Set(values).size !== values.length) throw new Error(`${label} must be unique.`);
}

export interface LegacyStayMapping {
  areas?: Readonly<Record<string, { label?: Localized; cityRegion: StayImport['stay']['cityRegion']; forecastArea?: StayImport['stay']['forecastArea'] }>>;
  guestNames?: Readonly<Record<string, Localized>>;
}

function legacyOverlay(input: unknown, mappings?: LegacyStayMapping) {
  if (!input || typeof input !== 'object' || !('stay' in input) || !input.stay || typeof input.stay !== 'object' || !('startLocalDate' in input.stay)) return input;
  const data = checked(legacy.safeParse(input));
  const { stay, featuredActivityIds, suggestedWindows } = data;
  if (stay.existingTripReference !== stay.awayPeriod.canonicalTripRef) throw new Error('The away period must reference the same canonical trip.');
  unique(stay.languages, 'Locales');
  const area = mappings?.areas && Object.hasOwn(mappings.areas, stay.homeArea) ? mappings.areas[stay.homeArea] : undefined;
  const guestName = mappings?.guestNames && Object.hasOwn(mappings.guestNames, stay.displayName) ? mappings.guestNames[stay.displayName] : undefined;
  return {
    schemaVersion: 1,
    stay: { id: stay.id, title: { en: 'Your stay' }, area: { en: stay.homeArea, ...area?.label },
      cityRegion: area?.cityRegion ?? 'none', forecastArea: area?.forecastArea,
      timeZone: stay.timezone, startDate: stay.startLocalDate, endDate: stay.endLocalDate, endStatus: stay.endStatus,
      homeProfileId: stay.homeManualProfileId ?? undefined, availability: [] },
    member: { id: stay.id, displayName: { en: stay.displayName, ...guestName }, ageBand: stay.guestAgeBand,
      interests: stay.interests, featuredIds: featuredActivityIds, excludedActivityIds: stay.previouslyVisitedSpecificPlaces,
      windows: suggestedWindows.map((entry) => ({ date: entry.date, kind: entry.status, activityIds: entry.activityIds ?? [] })),
      excursion: stay.plannedExcursion && { activityId: stay.plannedExcursion.catalogId, status: 'tentative', dates: stay.plannedExcursion.dates },
    }, trips: [{ tripId: stay.existingTripReference, role: stay.existingAudience }],
  };
}

export type StayImportOptions = Partial<AuthoredLocales> & { legacy?: LegacyStayMapping };

export function validateStay(input: unknown, options?: StayImportOptions): StayImport {
  const authoring = options?.enabledLocales ? {
    enabledLocales: options.enabledLocales, defaultLocale: options.defaultLocale, authoredContentPolicy: options.authoredContentPolicy,
  } : undefined;
  const plan = checked(authoringSchemas(authoring).staySchema.safeParse(legacyOverlay(input, options?.legacy)));
  const { stay, member, trips } = plan;
  if (stay.forecastArea && stay.cityRegion !== 'southern_california') throw new Error('A forecast area must match the stay region.');
  if (stay.endDate < stay.startDate || Date.parse(stay.endDate) - Date.parse(stay.startDate) > 366 * 86_400_000) throw new Error('Provide a stay in date order and no longer than a year.');
  const inside = (day: string) => day >= stay.startDate && day <= stay.endDate;
  const dates = [...stay.availability.map(({ date }) => date), ...member.windows.map(({ date }) => date), ...member.excursion?.dates ?? []];
  if (dates.some((date) => !inside(date))) throw new Error('Stay availability and suggested dates must be within the stay.');
  const lastDate = (end: string) => localDate(Date.parse(end) - 1, stay.timeZone);
  if (stay.busy?.some(block => !inside(localDate(block.start, stay.timeZone)) || !inside(lastDate(block.end)))) {
    throw new Error('Host busy windows must fall within the stay.');
  }
  if (member.entry && (!inside(localDate(member.entry.from, stay.timeZone)) || !inside(lastDate(member.entry.until)))) {
    throw new Error('Guest entry codes must only be available during the stay.');
  }
  unique(stay.availability.map(({ date }) => date), 'Availability dates');
  unique(member.windows.map(({ date }) => date), 'Candidate dates');
  unique(trips.map(({ tripId }) => tripId), 'Assigned trips');
  unique(member.featuredIds, 'Featured activities');
  unique(member.excludedActivityIds, 'Excluded activities');
  for (const entry of member.windows) unique(entry.activityIds, 'Activities on a candidate day');
  for (const guide of [stay.home, member.home]) unique(guide?.sections.map(({ key }) => key) ?? [], 'Guide section keys');
  return plan;
}

export function validateHome(input: unknown, authoring?: AuthoredLocales): HomeProfile {
  const profile = checked(authoringSchemas(authoring).homeSchema.safeParse(input));
  unique(profile.sections.map(({ key }) => key), 'Guide section keys');
  return profile;
}

export function validateStayPlan(input: unknown, stay: StayImport['stay'], authoring?: AuthoredLocales): StayPlanDefinition {
  const event = checked(authoringSchemas(authoring).planSchema.safeParse(input));
  if (event.stayId !== stay.id) throw new Error('The event belongs to a different stay.');
  const allDay = localDay.safeParse(event.start).success;
  if (event.end && localDay.safeParse(event.end).success !== allDay) throw new Error('The start and end must both be dates or both be timed.');
  if (event.end && Date.parse(event.end) <= Date.parse(event.start)) throw new Error('The plan end must follow the start. All-day ends are exclusive.');
  const start = allDay ? event.start : localDate(event.start, stay.timeZone);
  const last = event.end ? localDate(Date.parse(event.end) - 1, allDay ? 'UTC' : stay.timeZone) : start;
  if (start < stay.startDate || last > stay.endDate) throw new Error('The confirmed plan must fall within the stay.');
  return event;
}
