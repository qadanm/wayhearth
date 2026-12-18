import { resolveContent } from './i18n/content.ts';
import { authoredFallbackLocale } from './i18n/runtime.ts';
import { localDate, nextDate, utc } from './dates.ts';
import { digest } from './store.ts';
import type { ItemVersion, ResolvedTrip } from './store.ts';
import type { Audience, Locale, Localized, PublicEstimate, PublicItem, PublicStatus, Seed, SeedEvent, SeedFlight, TripSnapshot } from './model.ts';
import type { readLiveSnapshot } from './live/index.ts';
import { projectionCopy, projectionMessages } from './i18n/projection-copy.ts';
import { publicCity, publicLocation, publicTerminal, spokenRoute } from './i18n/public-terms.ts';
import { interactionCopy, interactionMessageLocale } from './i18n/trip-interaction.ts';
import { uiCopy } from './ui-copy.ts';

type Live = Awaited<ReturnType<typeof readLiveSnapshot>>;
const focus = { mom: 'pickup', sister: 'family', friends: 'availability', traveler: 'traveler', self: 'overview' } as const;
const airlineSites: Record<string, string> = {
  FJ: 'https://www.fijiairways.com/en-us/flight-status', F9: 'https://www.flyfrontier.com/travel/my-trips/flight-status/',
  EK: 'https://www.emirates.com/english/manage-booking/flight-status/', AS: 'https://www.alaskaair.com/status',
};
function authored(value: Localized | undefined, locale: Locale) {
  return resolveContent(value, locale, authoredFallbackLocale())?.text;
}

function airportCity(seed: Seed, code: string, locale: Locale) {
  const airport = seed.airports[code];
  return airport ? authored(publicCity(code, airport.city, airport.cityLabel), locale) ?? code : code;
}

function calendar(version: ItemVersion, transparent: boolean, canceled: boolean, observationAt?: string): PublicItem['calendar'] {
  // Keep USEC-independent sequencing and preserve the original UID during estimates and cancellations.
  const updatedAt = observationAt && observationAt > version.updatedAt ? observationAt : version.updatedAt;
  const seconds = Math.max(0, Math.floor((Date.parse(updatedAt) - Date.UTC(2020, 0, 1)) / 1000));
  return { createdAt: version.createdAt, updatedAt, sequence: Math.max(seconds, version.sequence), transparent, canceled };
}

function canSee(record: { visibility: Audience[]; optionalFor?: Audience[] }, role: Audience, optional: boolean) {
  return record.visibility.includes(role) && (record.optionalFor?.includes(role) ?? false) === optional;
}

function authorizedSources(dependencies: string[], allowed: ReadonlySet<string>) {
  return dependencies.every((id) => allowed.has(id));
}

function estimateView(live: Live, event: SeedEvent, allowed: ReadonlySet<string>, locale: Locale): PublicEstimate | undefined {
  const estimate = live.estimates[event.id];
  if (event.canceled || !estimate || !authorizedSources(estimate.dependencyIds, allowed)) return;
  const messages = projectionCopy(locale);
  const driving = estimate.drivingMinutes ? messages.driveTime(estimate.drivingMinutes) : '';
  const risk = estimate.risk === 'late-transit' ? messages.lateTransit : '';
  const copy = estimate.status === 'uncertain' ? messages.timingUncertain : {
    plan: messages.basisPlan, flight: messages.basisFlight, traffic: messages.basisTraffic, manual: messages.basisManual,
  }[estimate.source];
  return {
    state: estimate.status, source: estimate.source, start: estimate.start, end: estimate.end,
    arrivalEarliest: estimate.arrivalEarliest, arrivalLatest: estimate.arrivalLatest, drivingMinutes: estimate.drivingMinutes,
    stale: estimate.stale, risk: estimate.risk, text: [copy, driving, risk].filter(Boolean).join(' '),
  };
}

function groundLinks(event: SeedEvent, locale: Locale) {
  const copy = projectionCopy(locale);
  const explicit = event.links?.flatMap((link) => {
    const label = authored(link.label, locale);
    return label ? [{ label, url: link.url }] : [];
  });
  if (explicit?.length) return explicit;
  if (event.fallbackDrivingMinutes) return [
    { label: copy.washingtonRoads, url: 'https://wsdot.com/Travel/Real-time/Map/' },
    { label: copy.oregonRoads, url: 'https://www.tripcheck.com/' },
  ];
  if (event.kind === 'ground' && Object.values(event.description ?? {}).some((copy) => /\bK Line\b/.test(copy))) return [
    { label: copy.metroTimes, url: 'https://www.metro.net/riding/schedules-2/' },
    { label: copy.airportShuttle, url: 'https://www.flylax.com/lax-traffic-and-ground-transportation' },
  ];
}

function projectEvent(trip: ResolvedTrip, event: SeedEvent, live: Live, allowed: Set<string>, locale: Locale): PublicItem {
  const copy = projectionCopy(locale);
  const version = trip.versions[event.id];
  const milestone = trip.milestones[event.id];
  const manual = milestone?.instant && !event.canceled ? milestone : undefined;
  const estimate = manual ? undefined : estimateView(live, event, allowed, locale);
  const estimateRecord = estimate ? live.estimates[event.id] : undefined;
  const dependentChanges = estimateRecord?.dependencyIds.flatMap((id) => [trip.versions[id]?.updatedAt, trip.milestones[id]?.recordedAt]) ?? [];
  const lastChange = [milestone?.recordedAt, estimateRecord?.changedAt, ...dependentChanges].filter(Boolean).sort().at(-1);
  const projectedDescription = resolveContent(event.description, locale, authoredFallbackLocale());
  const projectedTitle = resolveContent(event.title, locale, authoredFallbackLocale());
  let description = projectedDescription?.text;
  let title = projectedTitle?.text;
  if (event.kind === 'remote_work') {
    if (trip.role === 'friends') {
      title = copy.work;
      description = event.start.slice(0, 10) === trip.seed.trip.travelEndLocalDate
        ? copy.workTravel
        : copy.afterWork;
    } else if (event.start.slice(0, 10) !== trip.seed.trip.travelEndLocalDate && !description) {
      description = copy.afterWork;
    }
  }
  if (event.kind === 'ground' && event.location === 'Redondo Beach Station') {
    description = copy.parkRide;
  }
  if (!title) throw new Error('The plan title is unavailable in this language.');
  const titleLanguage = projectedTitle?.text === title && projectedTitle.locale !== locale ? projectedTitle.locale : undefined;
  const descriptionLanguage = projectedDescription && projectedDescription.text === description && projectedDescription.locale !== locale ? projectedDescription.locale : undefined;
  const textLanguages = titleLanguage || descriptionLanguage ? { title: titleLanguage, description: descriptionLanguage } : undefined;
  const allDay = event.allDay ?? false;
  const windowOverlaps = event.kind === 'remote_work' && trip.role === 'self' && trip.seed.events.some((other) => (
    other.kind === 'ground' && other.visibility.includes('self') && !other.canceled && event.end &&
    Date.parse(other.start) > Date.parse(event.start) && Date.parse(other.start) < Date.parse(event.end)
  ));
  return {
    id: version.publicId, kind: event.kind, title, description, ...(textLanguages ? { textLanguages } : {}),
    location: trip.role === 'friends' ? undefined : authored(event.locationLabel, locale) ?? (event.location ? authored(publicLocation(event.location), locale) ?? copy.locationUnavailable : undefined),
    date: allDay ? event.start : localDate(event.start, trip.seed.trip.timeZone),
    start: allDay ? event.start : utc(event.start), end: event.end && (allDay ? event.end : utc(event.end)), allDay,
    ...(event.contextFor?.includes(trip.role) ? { contextOnly: true as const } : {}),
    confidence: manual ? 'confirmed' : event.confidence, estimate,
    status: event.canceled ? { state: 'cancelled', freshness: 'final' } : manual ? {
      state: 'confirmed', freshness: 'final', actualArrival: manual.instant, checkedAt: manual.recordedAt,
      text: copy.confirmedByHost,
    } : undefined,
    links: trip.role === 'friends' ? undefined : groundLinks(event, locale),
    note: windowOverlaps ? copy.workOverlap : undefined,
    calendar: calendar(version, event.calendarSemantics === 'transparent', event.canceled ?? false, lastChange),
  };
}

function projectFlight(trip: ResolvedTrip, flight: SeedFlight, live: Live, allowed: Set<string>, locale: Locale, optional: boolean, destination?: string): PublicItem {
  const copy = projectionCopy(locale);
  const terminal = (value?: string, label?: SeedFlight['departureTerminalLabel']) => authored(label, locale) ?? (value ? authored(publicTerminal(value), locale) ?? copy.terminalUnavailable : undefined);
  const observation = live.flights[flight.id];
  const status: PublicStatus = {
    state: observation?.status ?? 'scheduled', freshness: observation?.freshness ?? 'unavailable',
    source: observation?.source, checkedAt: observation?.checkedAt, estimatedDeparture: observation?.estimatedDeparture,
    estimatedArrival: observation?.estimatedArrival, actualDeparture: observation?.actualDeparture,
    actualTouchdown: observation?.actualTouchdown, actualArrival: observation?.actualArrival,
    previousEstimatedArrival: observation?.previousEstimatedArrival,
  };
  const group = trip.seed.flightGroups.find((group) => canSee(group, trip.role, optional) && group.flightIds.includes(flight.id) && authorizedSources(group.flightIds, allowed));
  const connection = group && live.connections[group.id]?.find((edge) => edge.inboundId === flight.id && allowed.has(edge.outboundId));
  const officialUrl = airlineSites[flight.flightNumber.slice(0, 2)];
  const explicitContext = flight.contextFor?.includes(trip.role);
  // Older family plans shared destination milestones without sharing the full flight.
  const family = (trip.role === 'mom' || trip.role === 'sister') && explicitContext !== false;
  const arrivalOnly = family && flight.destination === destination;
  const departureOnly = family && flight.origin === destination;
  const originCity = airportCity(trip.seed, flight.origin, locale);
  const destinationCity = airportCity(trip.seed, flight.destination, locale);
  const start = utc(arrivalOnly ? flight.scheduledArrival : flight.scheduledDeparture);
  if (arrivalOnly) {
    delete status.estimatedDeparture;
    delete status.actualDeparture;
    if (status.state === 'departed') status.state = status.estimatedArrival ? 'estimated' : 'scheduled';
  }
  if (departureOnly) {
    delete status.estimatedArrival;
    delete status.actualArrival;
    delete status.actualTouchdown;
    delete status.previousEstimatedArrival;
    if (status.state === 'landed' || status.state === 'arrived') status.state = status.actualDeparture ? 'departed' : 'scheduled';
  }
  const endpoints = spokenRoute(originCity, destinationCity, locale);
  const contextOnly = explicitContext ?? (arrivalOnly || departureOnly);
  const contextTitle = contextOnly ? resolveContent(flight.contextTitle, locale, authoredFallbackLocale()) : undefined;
  return {
    id: trip.versions[flight.id].publicId, kind: arrivalOnly ? 'arrival' : departureOnly ? 'departure' : 'flight',
    title: contextTitle?.text ?? (arrivalOnly ? copy.arriveCity(destinationCity)
      : departureOnly ? copy.leaveCity(originCity) : endpoints),
    ...(contextOnly ? { contextOnly: true as const } : {}),
    ...(explicitContext === false ? { recipientFlight: true as const } : {}),
    ...(contextTitle && contextTitle.locale !== locale ? { textLanguages: { title: contextTitle.locale } } : {}),
    date: family && (arrivalOnly || departureOnly) ? localDate(start, trip.seed.trip.timeZone) : flight.departureLocalDate,
    start, end: arrivalOnly || departureOnly ? null : utc(flight.scheduledArrival), allDay: false, confidence: 'scheduled', status,
    flight: arrivalOnly || departureOnly ? undefined : {
      number: flight.flightNumber, airline: flight.airline,
      origin: flight.origin, destination: flight.destination, originCity, destinationCity, departureTimeZone: flight.departureTimeZone,
      arrivalTimeZone: flight.arrivalTimeZone, scheduledDeparture: utc(flight.scheduledDeparture), scheduledArrival: utc(flight.scheduledArrival),
      durationMinutes: flight.scheduledDurationMinutes, departureTerminal: terminal(flight.departureTerminal, flight.departureTerminalLabel),
      arrivalTerminal: terminal(flight.arrivalTerminal, flight.arrivalTerminalLabel),
      aircraft: flight.scheduledAircraft, officialUrl,
    },
    location: arrivalOnly ? flight.destination : departureOnly ? flight.origin : undefined,
    links: officialUrl ? [{ label: copy.officialStatus, url: officialUrl }] : undefined,
    connection: connection ? { minutes: connection.minutes, state: connection.state, totalMinutes: group?.totalMinutes } : undefined,
    calendar: calendar(trip.versions[flight.id], true, status.state === 'cancelled', observation?.changedAt),
  };
}

export async function projectTrip(trip: ResolvedTrip, live: Live, locale: Locale, now: Date): Promise<TripSnapshot> {
  const { seed, role } = trip;
  const copy = projectionCopy(locale);
  const info = seed.trip;
  const today = localDate(now, info.timeZone);
  const scoped = trip.stop && new Set(trip.stop.itemIds);
  const inScope = (item: { id: string }) => !scoped || scoped.has(item.id);
  const summary = !scoped && seed.events.find((event) => event.kind === 'trip' && event.allDay && event.visibility.includes(role));
  const destination = scoped ? undefined : info.destinationAirport ?? seed.flights
    .filter((flight) => localDate(flight.scheduledArrival, info.timeZone) === info.travelStartLocalDate)
    .sort((a, b) => Date.parse(b.scheduledArrival) - Date.parse(a.scheduledArrival))[0]?.destination;
  function collection(optional: boolean) {
    const events = seed.events.filter((event) => canSee(event, role, optional) && inScope(event));
    const flights = seed.flights.filter((flight) => canSee(flight, role, optional) && inScope(flight));
    const allowed = new Set([...events, ...flights].map((item) => item.id));
    const pickups = events.filter(event => event.kind === 'pickup' && !event.canceled && !event.contextFor?.includes(role));
    const items = [...events.map((event) => projectEvent(trip, event, live, allowed, locale)),
      ...flights.map((flight) => {
        const item = projectFlight(trip, flight, live, allowed, locale, optional, destination);
        const pickup = item.flight && !item.contextOnly && pickups.find(event => event.dependsOn?.includes(flight.id) && authorizedSources(event.dependsOn, allowed));
        if (pickup) item.relatedPickupId = trip.versions[pickup.id].publicId;
        return item;
      })];
    if (!optional && summary && role === 'friends') {
      for (const date of new Set([info.travelStartLocalDate, info.travelEndLocalDate])) {
        const version = trip.versions[summary.id];
        items.push({ id: `${version.publicId}-${date}`, kind: 'availability', title: copy.travelDay,
          date, start: date, end: nextDate(date), allDay: true, confidence: 'planned',
          description: copy.unavailableToMeet, calendar: calendar(version, true, false) });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start) || Number(!a.allDay) - Number(!b.allDay));
  }
  const items = collection(false);
  const optional = collection(true);
  const pickup = scoped && seed.events.find(event => event.kind === 'pickup' && event.confidence === 'estimate' && scoped.has(event.id) && canSee(event, role, false));
  const pickupStop = pickup && !optional.length && items.length === 2
    && seed.flights.some(flight => scoped.has(flight.id) && canSee(flight, role, false) && pickup.dependsOn?.includes(flight.id));
  const authorizedWeather = new Set(seed.flights.filter((flight) => canSee(flight, role, false) && inScope(flight)).flatMap((flight) => [flight.origin, flight.destination]));
  if (destination) authorizedWeather.add(destination);
  const weather = live.weather.flatMap((value) => authorizedWeather.has(value.airportCode) ? [{
    airportCode: value.airportCode, city: airportCity(seed, value.airportCode, locale), checkedAt: value.checkedAt,
    forecastUrl: value.forecastUrl, periods: value.periods.map(({ start, end, temperature, unit, precipitationProbability }) => ({ start, end, temperature, unit, precipitationProbability })),
  }] : []);
  const exposures = [...items, ...optional];
  const statuses = exposures.flatMap((item) => item.status?.source ? [item.status] : []);
  const lastChecked = [...statuses.map((status) => status.checkedAt), ...weather.map((forecast) => forecast.checkedAt)].filter(Boolean).sort().at(-1) ?? null;
  const state = statuses.some((status) => status.freshness === 'current' || status.freshness === 'final') || weather.length
    ? 'current' : statuses.some((status) => status.freshness === 'stale') ? 'stale'
      : items.some((item) => item.kind === 'flight' || item.kind === 'arrival' || item.kind === 'departure') ? 'unavailable' : 'scheduled';
  const friendsTitle = role === 'friends' && !scoped ? info.friendsTitle : undefined;
  const heading = trip.stop?.title ?? friendsTitle ?? (summary || undefined)?.title ?? (role === 'self' || role === 'traveler' ? info.title : {
    en: projectionMessages.en.tripItinerary,
  });
  const recipient = !scoped ? seed.audiences.find((audience) => audience.id === role) : undefined;
  const welcome = recipient?.greeting;
  const projectedTitle = scoped || friendsTitle || summary || role === 'self' || role === 'traveler'
    ? resolveContent(heading, locale, authoredFallbackLocale()) : { text: copy.tripItinerary, locale };
  if (!projectedTitle) throw new Error('The itinerary title is unavailable in this language.');
  const projectedGreeting = resolveContent(welcome, locale, authoredFallbackLocale());
  const dateKey = scoped ? 'planDates' : role !== 'traveler' && role !== 'self' ? 'visitDates' : undefined;
  const dateLabel = resolveContent(recipient?.travelDatesLabel, locale, authoredFallbackLocale()) ?? (dateKey
    ? { text: interactionCopy(locale)[dateKey], locale: interactionMessageLocale(locale, dateKey) }
    : { text: uiCopy(locale).travelDates, locale });
  const textLanguages = { title: projectedTitle.locale !== locale ? projectedTitle.locale : undefined,
    greeting: projectedGreeting?.locale !== locale ? projectedGreeting?.locale : undefined,
    travelDatesLabel: dateLabel.locale !== locale ? dateLabel.locale : undefined };
  const title = projectedTitle.text;
  const greeting = projectedGreeting?.text ?? '';
  const dates = exposures.map((item) => item.date).sort();
  const startDate = scoped ? dates[0] ?? today : info.travelStartLocalDate;
  const endDate = scoped ? dates.at(-1) ?? today : info.travelEndLocalDate;
  const homeDate = scoped ? endDate : info.expectedHomeReturnLocalDate;
  const nights = scoped ? 0 : info.portlandNights;
  const updatedAt = exposures.map((item) => item.calendar.updatedAt).sort().at(-1) ?? (scoped ? `${today}T00:00:00.000Z` : `${seed.sourceAsOf}T00:00:00.000Z`);
  const freeDates = scoped ? [] : info.freeDaysTogether.filter((day) => items.some((item) => item.kind === 'availability' && item.date === day && item.allDay && !item.calendar.canceled && !item.contextOnly));
  const revisions = exposures.map((item) => ({
    id: item.id, date: item.date, start: item.start, end: item.end, calendar: item.calendar,
    contextOnly: item.contextOnly, recipientFlight: item.recipientFlight, relatedPickupId: item.relatedPickupId,
    status: item.status && {
      state: item.status.state, freshness: item.status.freshness, source: item.status.source,
      estimatedDeparture: item.status.estimatedDeparture, estimatedArrival: item.status.estimatedArrival,
      actualDeparture: item.status.actualDeparture, actualArrival: item.status.actualArrival,
      actualTouchdown: item.status.actualTouchdown, previousEstimatedArrival: item.status.previousEstimatedArrival,
    },
    estimate: item.estimate && {
      state: item.estimate.state, source: item.estimate.source, start: item.estimate.start, end: item.estimate.end,
      arrivalEarliest: item.estimate.arrivalEarliest, arrivalLatest: item.estimate.arrivalLatest, drivingMinutes: item.estimate.drivingMinutes,
      stale: item.estimate.stale, risk: item.estimate.risk,
    },
    connection: item.connection,
  }));
  const revision = (await digest(JSON.stringify({
    heading, welcome, authoredDates: recipient?.travelDatesLabel, timeZone: info.timeZone, startDate, endDate, homeDate, nights, freeDates, revisions,
    weather: weather.map(({ airportCode, periods }) => ({ airportCode, periods })),
  }))).slice(0, 24);

  return {
    locale, greeting, title, travelDatesLabel: dateLabel.text, ...(Object.values(textLanguages).some(Boolean) ? { textLanguages } : {}), timeZone: info.timeZone, today, now: now.toISOString(), startDate, endDate,
    phase: today < startDate ? 'before' : today > homeDate ? 'after' : 'during',
    focus: pickupStop ? 'pickup' : scoped ? 'overview' : focus[role], revision, updatedAt, live: { lastChecked, state }, items, optional, optionalDate: optional[0]?.date ?? null,
    freeDates,
    weather, nights,
  };
}
