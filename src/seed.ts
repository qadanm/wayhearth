import { z } from 'zod';
import { audiences, confidences, eventKinds, locales } from './model.ts';
import type { Seed } from './model.ts';
import { localDate, zonedDateTime } from './dates.ts';
import { publicCity, publicLocation, publicTerminal } from './i18n/public-terms.ts';
import { authoredLocale, authoredPublicCopy, authoredTags } from './i18n/validation.ts';
import { resolveContent } from './i18n/content.ts';
import type { AuthoredLocales } from './i18n/validation.ts';

const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
const containsPrivateIdentifier = /(?:\b(?:passport|tap|ticket|booking|confirmation|license plate|licence plate)\s*(?:number|reference|id|#|:)|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b|\b\d{1,6}\s+[\p{L}\s.]{1,30}\b(?:avenue|street|drive|lane|road|boulevard|way|court|place|ave|blvd|rd|ln|ct|pl)\b)/iu;
const publicText = (length: number) => z.string().trim().min(1).max(length).refine(
  (value) => !containsPrivateIdentifier.test(value), 'Use approved public copy without contact or address details',
);
const date = z.iso.date();
const airport = z.string().regex(/^[A-Z]{3}$/);
const zone = z.string().refine((value) => {
  try { zonedDateTime(0, value); return /^(?:[A-Za-z]+\/[^\s]+|UTC)$/.test(value); } catch { return false; }
}, 'Use an IANA time zone');
const instant = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/).refine(
  (value) => date.safeParse(value.slice(0, 10)).success && Number.isFinite(Date.parse(value)), 'Use an ISO date and time with seconds and offset',
);
const positiveMinutes = z.number().int().positive().max(2880);
const safeExternal = z.url({ protocol: /^https$/ }).refine((value) => {
  const url = new URL(value);
  return !url.username && !url.password && !url.search && !url.hash;
}, 'Use a public HTTPS route without credentials or query parameters');
const scope = { visibility: z.array(z.enum(audiences)).min(1), optionalFor: z.array(z.enum(audiences)).optional() };
const contextFor = z.array(z.enum(audiences)).max(audiences.length).optional();
const seedSchema = (authored?: AuthoredLocales) => {
  const localized = authoredPublicCopy(publicText(2000), authored);
  return z.object({
    schemaVersion: z.literal(1), sourceAsOf: date,
    trip: z.object({
      id, title: localized, friendsTitle: localized.optional(), timeZone: zone, travelStartLocalDate: date, travelEndLocalDate: date,
      hostVisitStart: date, expectedHomeReturnLocalDate: date, destinationAirport: airport.optional(),
      portlandNights: z.number().int().nonnegative(), portlandCalendarDays: z.number().int().positive().max(366),
      freeDaysTogether: z.array(date).max(366), defaultLocale: authored ? authoredLocale : z.literal('en'),
      supportedLocales: z.array(authored ? authoredLocale : z.enum(locales)).min(1).max(16),
    }),
    audiences: z.array(z.object({ id: z.enum(audiences), greeting: localized,
      travelDatesLabel: authoredPublicCopy(publicText(170), authored).optional(), })).length(audiences.length),
    airports: z.record(airport, z.object({ city: publicText(100), cityLabel: localized.optional(), timeZone: zone })),
    flightGroups: z.array(z.object({ id, flightIds: z.array(id).min(1).max(12), layoverMinutes: z.number().int().nonnegative(), totalMinutes: z.number().int().positive(), ...scope })).max(100),
    flights: z.array(z.object({
      id, flightNumber: z.string().regex(/^[A-Z0-9]{2,3} ?[0-9]{1,5}[A-Z]?$/), operatingFlightNumber: z.string().regex(/^[A-Z0-9]{2,3} ?[0-9]{1,5}[A-Z]?$/).optional(),
      airline: publicText(100), origin: airport, destination: airport, scheduledDeparture: instant, scheduledArrival: instant,
      departureTimeZone: zone, arrivalTimeZone: zone, departureLocalDate: date, scheduledDurationMinutes: positiveMinutes,
      scheduledAircraft: publicText(100).optional(), arrivalTerminal: publicText(120).optional(), departureTerminal: publicText(120).optional(),
      arrivalTerminalLabel: localized.optional(), departureTerminalLabel: localized.optional(), ...scope, contextFor, contextTitle: localized.optional(),
    })).max(100),
    events: z.array(z.object({
      id, kind: z.enum(eventKinds), title: localized, description: localized.optional(),
      start: z.union([instant, date]), end: z.union([instant, date]).nullable(), allDay: z.boolean().optional(),
      endDateExclusive: z.boolean().optional(), confidence: z.enum(confidences), location: publicText(150).optional(),
      locationLabel: localized.optional(), calendarSemantics: z.enum(['transparent', 'opaque']),
      dependsOn: z.array(id).max(12).optional(), estimateWindowMinutesAfterArrival: z.tuple([positiveMinutes, positiveMinutes]).optional(),
      estimateDriveMinutes: positiveMinutes.optional(), fallbackDrivingMinutes: positiveMinutes.optional(),
      trafficRoute: z.enum(['PDX-SEA', 'SEA-PDX']).optional(),
      subjectToAuthorization: z.boolean().optional(), approvedHours: z.number().positive().max(24).optional(),
      canceled: z.boolean().optional(), links: z.array(z.object({ label: localized, url: safeExternal })).max(6).optional(), ...scope, contextFor,
    })).max(350),
  });
};

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function distinct(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function duration(start: string, end: string): number {
  return (Date.parse(end) - Date.parse(start)) / 60_000;
}

function checkCycles(seed: Seed) {
  const edges = new Map(seed.events.map((event) => [event.id, event.dependsOn ?? []]));
  const settled = new Set<string>();
  const active = new Set<string>();
  function visit(node: string) {
    if (settled.has(node)) return;
    assert(!active.has(node), 'Estimate dependencies form a cycle');
    active.add(node);
    for (const child of edges.get(node) ?? []) visit(child);
    active.delete(node);
    settled.add(node);
  }
  for (const node of edges.keys()) visit(node);
}

export type TripImportOptions = Partial<AuthoredLocales> & { publicLocationAliases?: Readonly<Record<string, string>> };

function normalizeLegacyLocation(input: unknown, aliases?: Readonly<Record<string, string>>) {
  if (!aliases || !input || typeof input !== 'object' || !('events' in input) || !Array.isArray(input.events)) return input;
  return { ...input, events: input.events.map((event: unknown) => {
    if (event && typeof event === 'object' && 'location' in event && typeof event.location === 'string' && Object.hasOwn(aliases, event.location)) {
      return { ...event, location: aliases[event.location] };
    }
    return event;
  }) };
}

export function validateSeed(input: unknown, options?: TripImportOptions): Seed {
  const normalized = normalizeLegacyLocation(input, options?.publicLocationAliases);
  let authored: AuthoredLocales | undefined;
  if (options?.enabledLocales) {
    const declared = z.object({ trip: z.object({ supportedLocales: z.array(authoredLocale).max(16) }) }).safeParse(normalized);
    const enabledLocales = [...new Set([...options.enabledLocales, ...(declared.data?.trip.supportedLocales ?? [])])];
    authored = { enabledLocales, defaultLocale: options.defaultLocale, authoredContentPolicy: options.authoredContentPolicy };
  }
  const parsed = seedSchema(authored).safeParse(normalized);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(({ path, message }) => `${path.join('.') || 'seed'} — ${message}`);
    throw new Error(problems.join('\n'));
  }
  const seed = parsed.data;
  const { trip, flights, events, flightGroups, airports } = seed;
  assert(trip.hostVisitStart <= trip.travelStartLocalDate && trip.travelStartLocalDate <= trip.travelEndLocalDate && trip.travelEndLocalDate <= trip.expectedHomeReturnLocalDate, 'Trip date ranges are out of order');
  assert(duration(trip.travelStartLocalDate, trip.travelEndLocalDate) / 1440 + 1 === trip.portlandCalendarDays && trip.portlandCalendarDays - 1 === trip.portlandNights, 'Trip day and night counts disagree with dates');
  assert(distinct(trip.freeDaysTogether) && trip.freeDaysTogether.every((day) => trip.travelStartLocalDate <= day && day <= trip.travelEndLocalDate), 'Free days must be distinct and within the trip');
  assert(distinct(seed.audiences.map((entry) => entry.id)), 'Audiences must be unique');
  const required = authoredTags(options?.enabledLocales ? { ...options, enabledLocales: options.enabledLocales } : undefined);
  assert(distinct(trip.supportedLocales) && trip.supportedLocales.includes(trip.defaultLocale) && required.every((locale) => trip.supportedLocales.includes(locale)),
    'Available translations must include each requested locale and the trip default');
  const checkLabel = (value: Parameters<typeof resolveContent>[0]) => required.every(locale => resolveContent(value, locale));
  assert(!trip.destinationAirport || airports[trip.destinationAirport], 'Unknown trip destination airport');
  const entities = [...flights, ...events, ...flightGroups];
  assert(distinct(entities.map((entity) => entity.id)), 'Flight, event and group IDs must be unique');
  const records = new Set([...flights, ...events].map((entity) => entity.id));
  for (const [code, record] of Object.entries(airports)) {
    assert(checkLabel(publicCity(code, record.city, record.cityLabel)), 'Provide cityLabel for the airport in each required language');
  }
  for (const entity of entities) {
    assert(distinct(entity.visibility) && distinct(entity.optionalFor ?? []) && entity.optionalFor?.every((role) => entity.visibility.includes(role)) !== false, 'Optional audience must also have visibility');
  }
  for (const { visibility, contextFor, optionalFor } of [...events, ...flights]) {
    assert(distinct(contextFor ?? []) && contextFor?.every(role => visibility.includes(role) && !optionalFor?.includes(role)) !== false,
      'Context audiences must be visible, distinct, and outside the optional audience');
  }
  for (const flight of flights) {
    assert(!flight.arrivalTerminal || checkLabel(publicTerminal(flight.arrivalTerminal, flight.arrivalTerminalLabel)), 'Provide arrivalTerminalLabel in each required language');
    assert(!flight.departureTerminal || checkLabel(publicTerminal(flight.departureTerminal, flight.departureTerminalLabel)), 'Provide departureTerminalLabel in each required language');
    assert(flight.origin !== flight.destination && airports[flight.origin]?.timeZone === flight.departureTimeZone && airports[flight.destination]?.timeZone === flight.arrivalTimeZone, 'Flight airport and time zone disagree');
    assert(flight.departureLocalDate === localDate(flight.scheduledDeparture, flight.departureTimeZone), 'Flight departure date does not match origin local date');
    assert(zonedDateTime(flight.scheduledDeparture, flight.departureTimeZone) === flight.scheduledDeparture.slice(0, 19) && zonedDateTime(flight.scheduledArrival, flight.arrivalTimeZone) === flight.scheduledArrival.slice(0, 19), 'Flight time offset disagrees with its IANA zone');
    assert(duration(flight.scheduledDeparture, flight.scheduledArrival) === flight.scheduledDurationMinutes, 'Scheduled flight duration does not match instants');
  }
  assert(distinct(flights.map((flight) => `${(flight.operatingFlightNumber ?? flight.flightNumber).replaceAll(' ', '')}/${flight.origin}/${flight.destination}/${flight.departureLocalDate}`)), 'Ambiguous operating flight on the same route and local date');
  const flightsById = new Map(flights.map((flight) => [flight.id, flight]));
  for (const group of flightGroups) {
    assert(distinct(group.flightIds) && group.flightIds.every((flight) => flightsById.has(flight)), 'Group flight IDs must be known and distinct');
    const legs = group.flightIds.map((flight) => flightsById.get(flight)!);
    let layover = 0;
    for (let index = 1; index < legs.length; index++) {
      const previous = legs[index - 1];
      const current = legs[index];
      const minutes = duration(previous.scheduledArrival, current.scheduledDeparture);
      assert(previous.destination === current.origin && minutes >= 0, 'Flight group must connect in chronological order');
      layover += minutes;
    }
    assert(layover === group.layoverMinutes && duration(legs[0].scheduledDeparture, legs.at(-1)!.scheduledArrival) === group.totalMinutes, 'Connection or group duration disagrees with instants');
  }
  for (const event of events) {
    assert(!event.location || checkLabel(publicLocation(event.location, event.locationLabel)), 'Provide locationLabel in each required language');
    if (event.allDay) {
      assert(event.endDateExclusive && event.end && date.safeParse(event.start).success && date.safeParse(event.end).success && event.start < event.end, 'All-day events need increasing local dates and an exclusive end');
    } else {
      assert(!event.endDateExclusive && instant.safeParse(event.start).success && (!event.end || (instant.safeParse(event.end).success && duration(event.start, event.end) > 0)), 'Timed events need increasing instants');
      for (const value of [event.start, event.end]) {
        assert(!value || zonedDateTime(value, trip.timeZone) === value.slice(0, 19), 'Event time offset disagrees with trip zone');
      }
    }
    assert(distinct(event.dependsOn ?? []) && event.dependsOn?.every((dependency) => records.has(dependency)) !== false, 'Unknown or repeated estimate dependency');
    assert(!event.estimateWindowMinutesAfterArrival || event.estimateWindowMinutesAfterArrival[0] <= event.estimateWindowMinutesAfterArrival[1], 'Pickup bounds are reversed');
    assert((event.kind !== 'pto' && event.kind !== 'reminder' && !event.approvedHours) || (event.visibility.length === 1 && event.visibility[0] === 'self'), 'Owner reminders and PTO must be owner-only');
  }
  checkCycles(seed);
  return seed;
}
