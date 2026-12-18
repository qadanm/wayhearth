import { homeKeys } from '../src/stay/model.ts';
import { maxGuideSteps } from '../src/stay/guide.ts';
import { localClockInstant } from '../src/trip-collaboration.ts';
import { randomUUID } from 'node:crypto';
import { nextDate } from '../src/dates.ts';
import { resolveContent } from '../src/i18n/content.ts';
import type { AuthoredLocales } from '../src/i18n/validation.ts';
import { readLiveSnapshot } from '../src/live/index.ts';
import type { Provider } from '../src/live/model.ts';
import { audiences } from '../src/model.ts';
import type { Audience, Locale, Localized, PublicItem, Seed, SeedEvent, TripSnapshot } from '../src/model.ts';
import { projectTrip } from '../src/projection.ts';
import { validateSeed } from '../src/seed.ts';
import { projectStay, readActivityObservations, readStayForecast, readStayTrips } from '../src/stay/projection.ts';
import { validateHome, validateStay } from '../src/stay/seed.ts';
import { readStayMember } from '../src/stay/store.ts';
import type { HomeProfile, StayImport, StaySnapshot } from '../src/stay/model.ts';
import { applyMilestones, digest, loadTripStop, readAssignedTrip } from '../src/store.ts';
import type { Sql } from '../scripts/database.ts';
import { importPlan, issueLinks } from '../scripts/plan-ops.ts';
import { confirmStayPlan, importCatalogObservations, importHome, importStay, issueStayLink } from '../scripts/stay-ops.ts';
import { ownerMessages } from './owner-copy.ts';

export const recordKinds = ['trip', 'stay', 'guide', 'activities', 'outing'] as const;
export type RecordKind = typeof recordKinds[number];
export type ShareKind = 'trip' | 'stay';
export type Fields = Record<string, string | undefined>;
export type RecordType = Seed | StayImport | HomeProfile;

export interface Modules { trips: boolean; stays: boolean }
interface RecordReference {
  kind: 'trip' | 'stay' | 'guide';
  id: string;
  parent: string | null;
  name: string;
  nameLocale?: Locale;
  audiences: { id: Audience; label: string; labelLocale?: Locale }[];
}

export interface LinkReference {
  kind: ShareKind;
  reference: string;
  target: string;
  role: string | null;
  stopId?: string | null;
  expires: string;
  revoked: string | null;
}

export interface RecipientPreview {
  kind: ShareKind;
  id: string;
  role?: Audience;
  stopId?: string;
  revision: string;
  heading: string;
  schedule: PublicItem[];
  optional: PublicItem[];
  data: TripSnapshot | StaySnapshot;
  linkedPlan?: TripSnapshot;
}

const identifier = /^[a-z0-9][a-z0-9-]{0,79}$/;

export function enabled(kind: string | undefined, modules: Modules): kind is RecordKind {
  if (kind === 'trip') return modules.trips;
  return modules.stays && (kind === 'stay' || kind === 'guide' || kind === 'activities' || kind === 'outing');
}

function validId(id: string | undefined): id is string {
  return typeof id === 'string' && identifier.test(id);
}

export async function record(sql: Sql, kind: RecordKind, id: string): Promise<RecordType | null> {
  if (!validId(id)) return null;
  if (kind === 'trip') {
    const [row] = await sql.rows<{ canonical: string }>('SELECT canonical FROM trips WHERE id=?', [id]);
    return row ? JSON.parse(row.canonical) as Seed : null;
  }
  if (kind === 'stay') {
    const [row] = await sql.rows<{ stay: string; member: string; assignments: string }>(`SELECT s.content AS stay,m.content AS member,
      (SELECT json_group_array(json_object('tripId',l.trip_id,'role',l.role) ORDER BY l.priority)
       FROM stay_trip_links l WHERE l.membership_id=m.id) AS assignments
       FROM stay_memberships m JOIN stays s ON s.id=m.stay_id WHERE m.id=?`, [id]);
    return row ? { schemaVersion: 1, stay: JSON.parse(row.stay), member: JSON.parse(row.member), trips: JSON.parse(row.assignments) } : null;
  }
  if (kind === 'guide') {
    const [row] = await sql.rows<{ content: string }>('SELECT content FROM home_profiles WHERE id=?', [id]);
    return row ? { id, ...JSON.parse(row.content) } as HomeProfile : null;
  }
  return null;
}

export async function library(sql: Sql, modules: Modules, locale: Locale, fallbackLocale?: Locale): Promise<RecordReference[]> {
  const tripRows = modules.trips ? await sql.rows<{ id: string; canonical: string }>('SELECT id,canonical FROM trips ORDER BY modified_at DESC,id LIMIT 100') : [];
  const stayRows = modules.stays ? await sql.rows<{
    id: string; stay_id: string; content: string;
  }>('SELECT id,stay_id,content FROM stay_memberships ORDER BY updated_at DESC,id LIMIT 100') : [];
  const guideRows = modules.stays ? await sql.rows<{ id: string; content: string }>('SELECT id,content FROM home_profiles ORDER BY updated_at DESC,id LIMIT 100') : [];
  const nameOf = (value: Localized | undefined, id: string) => {
    const translated = resolveContent(value, locale, fallbackLocale);
    return translated && translated.locale !== locale ? { name: translated.text, nameLocale: translated.locale } : { name: translated?.text ?? id };
  };
  return [
    ...tripRows.map(({ id, canonical }): RecordReference => {
      const seed = JSON.parse(canonical) as Seed;
      return { kind: 'trip', id, parent: null, ...nameOf(seed.trip.title, id),
        audiences: seed.audiences.map(({ id, greeting }) => {
          const { name, nameLocale } = nameOf(greeting, id);
          return nameLocale ? { id, label: name, labelLocale: nameLocale } : { id, label: name };
        }) };
    }),
    ...stayRows.map(({ id, stay_id, content }): RecordReference => ({
      kind: 'stay', id, parent: stay_id, ...nameOf((JSON.parse(content) as StayImport['member']).displayName, id), audiences: [],
    })),
    ...guideRows.map(({ id, content }): RecordReference => ({
      kind: 'guide', id, parent: null, ...nameOf((JSON.parse(content) as HomeProfile).sections[0]?.title, id), audiences: [],
    })),
  ];
}

export async function linkList(sql: Sql, modules: Modules): Promise<LinkReference[]> {
  const trips = modules.trips ? await sql.rows<Omit<LinkReference, 'kind'>>(`SELECT substr(digest,1,16) AS reference,trip_id AS target,
    role,stop_id AS stopId,expires_at AS expires,disabled_at AS revoked FROM audience_links
    ${modules.stays ? 'WHERE NOT EXISTS (SELECT 1 FROM stay_links s WHERE s.legacy_digest=audience_links.digest)' : ''}
    ORDER BY created_at DESC LIMIT 100`) : [];
  const stays = modules.stays ? await sql.rows<Omit<LinkReference, 'kind'>>(`SELECT substr(s.digest,1,16) AS reference,s.membership_id AS target,
    NULL AS role,MIN(s.expires_at,COALESCE(a.expires_at,s.expires_at)) AS expires,COALESCE(s.disabled_at,a.disabled_at) AS revoked
    FROM stay_links s LEFT JOIN audience_links a ON a.digest=s.legacy_digest
    ORDER BY s.created_at DESC LIMIT 100`) : [];
  return [...trips.map((row) => ({ kind: 'trip' as const, ...row })), ...stays.map((row) => ({ kind: 'stay' as const, ...row }))];
}

export async function retire(sql: Sql, kind: ShareKind, reference: string | undefined, now: Date) {
  if (!reference || !/^[a-f0-9]{16}$/.test(reference)) return false;
  const table = kind === 'trip' ? 'audience_links' : 'stay_links';
  const rows = await sql.rows(`UPDATE ${table} SET disabled_at=? WHERE disabled_at IS NULL AND digest=(
    SELECT MIN(digest) FROM ${table} WHERE substr(digest,1,16)=? HAVING COUNT(*)=1) RETURNING 1`, [now.toISOString(), reference]);
  return rows.length === 1;
}

export async function sharePreview(db: D1Database, kind: ShareKind, id: string | undefined, role: string | undefined, locale: Locale,
  modules: Modules, now: Date, providers: readonly Provider[], stopId?: string): Promise<RecipientPreview | null> {
  if (!validId(id)) return null;
  if (kind === 'trip') {
    if (!role || !audiences.includes(role as Audience)) return null;
    const audience = role as Audience;
    const trip = await readAssignedTrip(db, id, audience);
    if (!trip?.seed.audiences.some((entry) => entry.id === audience)) return null;
    if (stopId) {
      const stop = await loadTripStop(db, id, stopId);
      if (!stop) return null;
      trip.stop = stop;
    }
    const live = await readLiveSnapshot(db, applyMilestones(trip), now, providers);
    const data = await projectTrip(trip, live, locale, now);
    if (stopId && !data.items.length && !data.optional.length) return null;
    if (trip.stop?.includeTripPlan && data.focus !== 'pickup') return null;
    const linkedPlan = trip.stop?.includeTripPlan ? await projectTrip({ ...trip, stop: undefined }, live, locale, now) : undefined;
    return { kind, id, role: audience, ...(stopId ? { stopId } : {}), revision: data.revision, heading: data.title, schedule: data.items, optional: data.optional, data, ...(linkedPlan ? { linkedPlan } : {}) };
  }
  const stay = await readStayMember(db, id);
  if (!stay) return null;
  const trips = modules.trips ? await readStayTrips(db, stay, locale, now, providers) : [];
  const weather = providers.includes('nws') ? await readStayForecast(db, stay, trips, now) : null;
  const data = await projectStay(stay, trips, await readActivityObservations(db), locale, now, true, weather);
  return { kind, id, revision: data.revision, heading: data.title,
    schedule: [...data.trips.flatMap(({ snapshot }) => snapshot.items), ...data.confirmed], optional: data.trips.flatMap(({ snapshot }) => snapshot.optional), data };
}

export async function share(sql: Sql, preview: RecipientPreview, origin: string, expires: Date, now: Date) {
  if (preview.kind === 'stay') return issueStayLink(sql, preview.id, origin, expires, now);
  const role = preview.role!;
  return (await issueLinks(sql, preview.id, [role], origin, expires, now, undefined, preview.stopId))[role]!;
}

export function normalizedDocument(kind: 'trip' | 'stay' | 'guide', input: unknown, modules: Modules, locales?: AuthoredLocales): { id: string; data: RecordType } {
  if (kind === 'trip') {
    const data = validateSeed(input, locales);
    return { id: data.trip.id, data };
  }
  if (kind === 'stay') {
    const data = validateStay(input, locales);
    if (!modules.trips && data.trips.length) throw new Error('This installation does not have a Trip module.');
    return { id: data.member.id, data };
  }
  const data = validateHome(input, locales);
  return { id: data.id, data };
}

export async function recordRevision(data: RecordType | null) {
  return data ? digest(JSON.stringify(data)) : 'new';
}

export async function saveDocument(sql: Sql, kind: 'trip' | 'stay' | 'guide', data: RecordType, now: Date) {
  if (kind === 'trip') return importPlan(sql, data as Seed, now);
  if (kind === 'stay') return importStay(sql, data as StayImport, now);
  return importHome(sql, data as HomeProfile, now);
}

export async function applyOperationalUpdate(sql: Sql, kind: 'activities' | 'outing', input: unknown, stay: string | undefined, now: Date, locales?: AuthoredLocales) {
  if (kind === 'activities') return importCatalogObservations(sql, input, now);
  if (!validId(stay)) throw new Error('Provide the stay ID for this outing.');
  return confirmStayPlan(sql, input, stay, now, locales);
}

const greeting: Record<Audience, Localized> = {
  traveler: { en: 'Your trip' },
  friends: { en: 'Availability' },
  mom: { en: 'Pickup details' },
  sister: { en: 'Family itinerary' },
  self: { en: 'Organizer view' },
};

export function translationField(prefix: string, locale: Locale) {
  if (locale === 'en') return `${prefix}En`;
  return `${prefix}.${locale}`;
}

function localizedFields(fields: Fields, prefix: string, locales: AuthoredLocales, existing?: Localized): Localized {
  return { ...existing, ...Object.fromEntries(locales.enabledLocales.map(locale => [locale, fields[translationField(prefix, locale)] ?? ''])) };
}

const roleMessages = { traveler: 'traveler', friends: 'observer', mom: 'pickup', sister: 'family', self: 'organizerView' } as const;

function starterGreeting(id: Audience, locales: AuthoredLocales): Localized {
  return Object.fromEntries(locales.enabledLocales.map(locale => [
    locale, greeting[id][locale] ?? ownerMessages(locale)[roleMessages[id]],
  ]));
}

export function starter(kind: ShareKind, fields: Fields, now: Date, modules: Modules, locales: AuthoredLocales) {
  const id = `${kind}-${randomUUID().slice(0, 12)}`;
  const { start = '', end = '', zone = '' } = fields;
  const localized = (prefix: string) => localizedFields(fields, prefix, locales);
  const title = localized('title');
  // An omitted optional event is different from a partially translated one.
  const event = localized('event');
  if (kind === 'stay') {
    return normalizedDocument(kind, {
      schemaVersion: 1,
      stay: { id, title, area: localized('area'), cityRegion: 'none', timeZone: zone, startDate: start, endDate: end, endStatus: 'unknown', availability: [] },
      member: { id: `${id}-guest`, displayName: localized('guest'), interests: [], featuredIds: [], excludedActivityIds: [], windows: [] }, trips: [],
    }, modules, locales);
  }
  if (!Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end)) || !/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) {
    throw new Error('Enter both calendar dates.');
  }
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  const events: SeedEvent[] = [{
    id: 'trip-overview', kind: 'trip', title, start, end: nextDate(end), allDay: true, endDateExclusive: true,
    confidence: 'planned', calendarSemantics: 'transparent', visibility: ['traveler', 'self'],
  }];
  if (Object.values(event).some(value => value.trim())) events.push({
    id: 'first-plan', kind: 'milestone', title: event, start, end: nextDate(start), allDay: true, endDateExclusive: true,
    confidence: 'planned', calendarSemantics: 'opaque', visibility: ['traveler', 'self'],
  });
  return normalizedDocument(kind, {
    schemaVersion: 1, sourceAsOf: now.toISOString().slice(0, 10),
    trip: { id, title, timeZone: zone, travelStartLocalDate: start, travelEndLocalDate: end,
      hostVisitStart: start, expectedHomeReturnLocalDate: end, portlandNights: days - 1, portlandCalendarDays: days,
      freeDaysTogether: [], defaultLocale: locales.defaultLocale ?? locales.enabledLocales[0], supportedLocales: [...locales.enabledLocales] },
    audiences: audiences.map((id) => ({ id, greeting: starterGreeting(id, locales) })), airports: {}, flightGroups: [], flights: [], events,
  }, modules, locales);
}

function revisedSections(fields: Fields, locales: AuthoredLocales, sections: HomeProfile['sections']) {
  const key = fields.section ?? 'arrivalAndAccess';
  const target = homeKeys.find(value => value === key);
  if (!target) throw new Error('Unknown guide section.');
  const saved = sections.find(section => section.key === target);
  const steps = fields.editSteps === 'on' ? Array.from({ length: maxGuideSteps }, (_, index) => {
    const text = localizedFields(fields, 'step' + index, locales);
    const photo = fields['removePhoto' + index] === 'on' ? undefined
      : fields['photo' + index] || saved?.steps?.[index]?.photo;
    if (!Object.values(text).some(value => value.trim())) {
      if (photo) throw new Error('Describe the step shown in each photo.');
      return null;
    }
    return { text, photo };
  }).filter(step => step !== null) : saved?.steps;
  const update: HomeProfile['sections'][number] = { ...saved, key: target, steps,
    title: localizedFields(fields, 'title', locales, saved?.title),
    body: localizedFields(fields, 'notes', locales, saved?.body),
  };
  return saved ? sections.map(section => section === saved ? update : section) : [...sections, update];
}

export function guideStarter(fields: Fields, modules: Modules, locales: AuthoredLocales, previous?: HomeProfile) {
  return normalizedDocument('guide', {
    ...previous, id: previous?.id ?? `guide-${randomUUID().slice(0, 12)}`,
    sections: revisedSections(fields, locales, previous?.sections ?? []),
  }, modules, locales);
}

export function reviseGuestGuide(saved: StayImport, fields: Fields, modules: Modules, locales: AuthoredLocales) {
  const home = saved.member.home;
  const sections = revisedSections(fields, locales, home?.sections ?? []);
  return normalizedDocument('stay', { ...saved, member: { ...saved.member, home: { ...home, sections } } }, modules, locales);
}

export function reviseBusyWindow(saved: StayImport, fields: Fields, modules: Modules, locales: AuthoredLocales) {
  const current = [...saved.stay.busy ?? []];
  const index = fields.row === 'new' ? current.length : /^[0-9]{1,3}$/.test(fields.row ?? '') ? Number(fields.row) : -1;
  if (index < 0 || index >= current.length && fields.row !== 'new') throw new Error('Unknown busy window.');
  if (fields.action === 'remove-busy-row') {
    if (index >= current.length) throw new Error('Unknown busy window.');
    current.splice(index, 1);
  } else {
    const { timeZone } = saved.stay;
    const start = localClockInstant(fields.busyStart ?? '', timeZone);
    const end = localClockInstant(fields.busyEnd ?? '', timeZone);
    if (!start || !end) throw new Error('Choose valid local times.');
    current[index] = { ...current[index], start: start.replace('.000Z', 'Z'), end: end.replace('.000Z', 'Z') };
    current.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }
  return normalizedDocument('stay', { ...saved, stay: { ...saved.stay, busy: current } }, modules, locales);
}

export function reviseEntry(saved: StayImport, fields: Fields, modules: Modules, locales: AuthoredLocales) {
  const { entry, ...member } = saved.member;
  if (fields.clearEntry === 'on') return normalizedDocument('stay', { ...saved, member }, modules, locales);
  const zone = saved.stay.timeZone;
  const from = localClockInstant(fields.entryFrom ?? '', zone);
  const until = localClockInstant(fields.entryUntil ?? '', zone);
  if (!from || !until) throw new Error('Choose a valid local start and end time.');
  return normalizedDocument('stay', { ...saved, member: { ...member, entry: {
    label: localizedFields(fields, 'entryLabel', locales, entry?.label),
    code: fields.entryCode?.trim() || entry?.code, from: from.replace('.000Z', 'Z'), until: until.replace('.000Z', 'Z'),
  } } }, modules, locales);
}

export async function reviseBasics(sql: Sql, kind: ShareKind, data: RecordType, fields: Fields, modules: Modules, locales: AuthoredLocales) {
  if (kind === 'trip') {
    const trip = data as Seed;
    const title = localizedFields(fields, 'title', locales, trip.trip.title);
    const friendsTitle = { ...trip.trip.friendsTitle };
    for (const locale of locales.enabledLocales) {
      const field = translationField('friendsTitle', locale);
      if (Object.hasOwn(fields, field)) friendsTitle[locale] = fields[field]?.trim() ?? '';
    }
    const oldTitle = JSON.stringify(trip.trip.title);
    const recipients = trip.audiences.map(recipient => {
      const labels = { ...recipient.travelDatesLabel };
      const changes = locales.enabledLocales.flatMap(locale => {
        const key = translationField('travelDatesLabel.' + recipient.id, locale);
        return Object.hasOwn(fields, key) ? [[locale, fields[key]?.trim() ?? ''] as const] : [];
      });
      if (!changes.length) return recipient;
      const updated = { ...labels, ...Object.fromEntries(changes) };
      return { ...recipient, travelDatesLabel: locales.enabledLocales.some(locale => updated[locale]) ? updated : undefined };
    });
    return normalizedDocument('trip', { ...trip, trip: { ...trip.trip, title,
      friendsTitle: Object.values(friendsTitle).some(Boolean) ? friendsTitle : undefined }, audiences: recipients, events: trip.events.map((event) =>
      event.kind === 'trip' && JSON.stringify(event.title) === oldTitle ? { ...event, title } : event) }, modules, locales);
  }
  const { stay, member, trips } = data as StayImport;
  const guide = fields.guide;
  if (guide && !await record(sql, 'guide', guide)) throw new Error('The selected home guide is missing.');
  return normalizedDocument('stay', {
    schemaVersion: 1,
    stay: { ...stay, title: localizedFields(fields, 'title', locales, stay.title), area: localizedFields(fields, 'area', locales, stay.area), homeProfileId: guide || undefined,
      countryCode: fields.countryCode === undefined ? stay.countryCode : fields.countryCode.trim().toUpperCase() || undefined,
      transitGuide: fields.transitGuide === undefined ? stay.transitGuide : fields.transitGuide || undefined },
    member: { ...member, displayName: localizedFields(fields, 'guest', locales, member.displayName) }, trips,
  }, modules, locales);
}

export function planDay(trip: Seed, fields: Fields, modules: Modules, locales: AuthoredLocales) {
  const start = fields.day ?? '';
  const { travelStartLocalDate, travelEndLocalDate } = trip.trip;
  const role = fields.role as Audience;
  if (!trip.audiences.some(({ id }) => id === role) || !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    start < travelStartLocalDate || start > travelEndLocalDate) throw new Error('Choose a valid day and share scope.');
  const event: SeedEvent = { id: `plan-${randomUUID().slice(0, 12)}`, kind: 'milestone', title: localizedFields(fields, 'event', locales),
    start, end: nextDate(start), allDay: true, endDateExclusive: true, confidence: 'planned', calendarSemantics: 'opaque',
    visibility: [role], ...(fields.optional === 'on' ? { optionalFor: [role] } : {}) };
  return normalizedDocument('trip', { ...trip, events: [...trip.events, event] }, modules, locales);
}
