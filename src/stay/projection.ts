import { activeEntry, effectiveGuide, guideAvailable } from './guide.ts';
import { resolveContent } from '../i18n/content.ts';
import { authoredFallbackLocale } from '../i18n/runtime.ts';
import { localDate, utc, zonedDateTime } from '../dates.ts';
import { readAreaForecast, readLiveSnapshot } from '../live/index.ts';
import type { Provider, WeatherView } from '../live/model.ts';
import type { Locale, Localized, TripSnapshot } from '../model.ts';
import { projectTrip } from '../projection.ts';
import { applyMilestones, digest, readAssignedTrip } from '../store.ts';
import { stayCopy } from './copy.ts';
import { lookupActivity, projectActivities, recommendActivities } from './catalog/index.ts';
import type { ActivityObservation } from './catalog/types.ts';
import type { PublicStayPlan, ResolvedStay, StayPhase, StaySnapshot, StoredStayPlan } from './model.ts';
import { projectToday } from './today.ts';

function authored(value: Localized | undefined, locale: Locale) {
  return resolveContent(value, locale, authoredFallbackLocale())?.text;
}

function required(value: Localized, locale: Locale) {
  const label = authored(value, locale);
  if (!label) throw new Error('Required guest guide text is unavailable in this language.');
  return label;
}

interface StayTrip { key: string; snapshot: TripSnapshot; localReturn: string }

export async function projectAssignedTrip(db: D1Database, assignment: ResolvedStay['trips'][number], locale: Locale, now: Date, providers?: readonly Provider[]): Promise<StayTrip | null> {
  const resolved = await readAssignedTrip(db, assignment.tripId, assignment.role);
  if (!resolved) return null;
  const live = await readLiveSnapshot(db, applyMilestones(resolved), now, providers);
  const snapshot = await projectTrip(resolved, live, locale, now);
  return { key: assignment.key, snapshot, localReturn: resolved.seed.trip.expectedHomeReturnLocalDate };
}

export async function readStayTrips(db: D1Database, stay: ResolvedStay, locale: Locale, now: Date, providers?: readonly Provider[]) {
  const output: StayTrip[] = [];
  // Separate D1 calls share Workers' concurrent connection bound.
  for (const assignment of stay.trips) {
    const trip = await projectAssignedTrip(db, assignment, locale, now, providers);
    if (trip) output.push(trip);
  }
  return output;
}

export async function readActivityObservations(db: D1Database): Promise<ActivityObservation[]> {
  const { results } = await db.prepare(`SELECT content FROM activity_observations ORDER BY checked_on`).all<{ content: string }>();
  return results.map(({ content }) => JSON.parse(content) as ActivityObservation);
}

function stayPhase(details: ResolvedStay, trips: StayTrip[], today: string): StayPhase {
  const { stay, archived } = details;
  if (archived || today > stay.endDate) return 'after';
  if (today < stay.startDate) return 'before';
  if (today === stay.startDate) return 'arrival';
  if (trips.some(({ snapshot }) => today >= snapshot.startDate && today <= snapshot.endDate)) return 'away';
  if (trips.some(({ snapshot, localReturn }) => today > snapshot.endDate && today <= localReturn)) return 'return';
  if (today === stay.endDate) return 'departure';
  return 'local';
}

export async function readStayForecast(db: D1Database, details: ResolvedStay, trips: StayTrip[], now: Date): Promise<WeatherView | null> {
  const { forecastArea, timeZone } = details.stay;
  const phase = stayPhase(details, trips, localDate(now, timeZone));
  return forecastArea && (phase === 'local' || phase === 'return') ? readAreaForecast(db, forecastArea, now) : null;
}

export function projectConfirmedPlans(details: ResolvedStay, locale: Locale): PublicStayPlan[] {
  return details.plans.flatMap((plan: StoredStayPlan) => {
    const activity = lookupActivity(plan.activityId);
    if (!activity) return [];
    const allDay = !plan.start.includes('T');
    const canceled = plan.status === 'cancelled';
    const completed = plan.status === 'completed' ? stayCopy(locale).completedByHost : undefined;
    const description = [authored(plan.note, locale), completed].filter(Boolean).join(' ') || undefined;
    return [{
      id: plan.publicId, activityId: plan.activityId, occurrenceId: plan.occurrenceId, kind: 'milestone', planStatus: plan.status,
      title: authored(activity.title, locale) ?? stayCopy(locale).confirmed, description, location: authored(activity.area, locale), date: allDay ? plan.start : localDate(plan.start, details.stay.timeZone),
      start: allDay ? plan.start : utc(plan.start), end: plan.end && (allDay ? plan.end : utc(plan.end)), allDay, confidence: 'confirmed',
      status: canceled ? { state: 'cancelled', freshness: 'final' } : undefined,
      calendar: { createdAt: plan.createdAt, updatedAt: plan.updatedAt, sequence: plan.sequence, transparent: false, canceled },
    } satisfies PublicStayPlan];
  }).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

function homeContent(details: ResolvedStay, locale: Locale, now: Date): StaySnapshot['home'] {
  if (!guideAvailable(details, now)) return { sections: [], available: false };
  const { sections, contact } = effectiveGuide(details);
  const entry = details.member.entry;
  const entryState = entry && Date.parse(entry.until) > +now ? { from: entry.from, open: Boolean(activeEntry(details, now)) } : undefined;
  return { available: true, entry: entryState, wifi: details.member.wifi ? { label: required(details.member.wifi.label, locale) } : undefined, sections: [...sections.values()].map((section) => {
    const title = resolveContent(section.title, locale, authoredFallbackLocale());
    const body = resolveContent(section.body, locale, authoredFallbackLocale());
    if (!title || !body) throw new Error('Required guest guide text is unavailable in this language.');
    const textLanguages = { title: title.locale !== locale ? title.locale : undefined, body: body.locale !== locale ? body.locale : undefined };
    return { key: section.key, title: title.text, body: body.text,
      ...(textLanguages.title || textLanguages.body ? { textLanguages } : {}),
      steps: section.steps?.map(({ text, photo }) => {
        const step = resolveContent(text, locale, authoredFallbackLocale());
        if (!step) throw new Error('Guide step is unavailable in this language.');
        return { text: step.text, locale: step.locale, photo: Boolean(photo) };
      }),
      links: section.links?.map(({ label, url }) => ({ label: required(label, locale), url })) };
  }), hostContact: contact ? { label: required(contact.label, locale), url: contact.url } : undefined };
}

export async function projectStay(details: ResolvedStay, trips: StayTrip[], observations: ActivityObservation[], locale: Locale, now: Date, withActivities = true, weather: WeatherView | null = null): Promise<StaySnapshot> {
  const { stay, member, preferenceKey } = details;
  const today = localDate(now, stay.timeZone);
  const phase = stayPhase(details, trips, today);
  const ordered = trips.toSorted((a, b) => a.snapshot.startDate.localeCompare(b.snapshot.startDate));
  const featured = ordered.find(({ snapshot, localReturn }) => today >= snapshot.startDate && today <= localReturn)
    ?? ordered.find(({ snapshot }) => snapshot.startDate >= today) ?? ordered.at(-1);
  const confirmed = projectConfirmedPlans(details, locale);
  const blockedDates = [stay.startDate, stay.endDate,
    ...confirmed.filter((item) => item.allDay && item.planStatus !== 'cancelled').map((item) => item.date)];
  const preferredDates: Record<string, string[]> = Object.create(null);
  for (const { date, activityIds } of member.windows) {
    for (const id of activityIds) (preferredDates[id] ??= []).push(date);
  }
  const lowEffortDates = ordered.flatMap(({ snapshot, localReturn }) => [
    new Date(Date.parse(snapshot.startDate) - 86_400_000).toISOString().slice(0, 10), localReturn,
  ]);
  const [, localTime] = zonedDateTime(now, stay.timeZone).split('T');
  const [hours, minutes] = localTime.split(':').map(Number);
  const activities = !withActivities || phase === 'after' || phase === 'away' ? [] : projectActivities({
    locale, today, startDate: stay.startDate, endDate: stay.endDate, interests: member.interests, featuredIds: member.featuredIds,
    preferredDates, away: ordered.map(({ snapshot }) => ({ start: snapshot.startDate, end: snapshot.endDate })), blockedDates, lowEffortDates,
    guestAgeBand: member.ageBand, region: stay.cityRegion, hostAvailability: stay.availability,
    observations, rejectedIds: member.excludedActivityIds, nowMinute: hours * 60 + minutes,
  });
  const activeDates = new Map(activities.map(({ id, dates }) => [id, dates]));
  const recommendations = recommendActivities(activities, today, 3);
  const returnFlight = phase === 'return' ? featured?.snapshot.items.filter(({ flight }) => flight && localDate(flight.scheduledArrival, stay.timeZone) === today)
    .toSorted((a, b) => b.flight!.scheduledArrival.localeCompare(a.flight!.scheduledArrival))[0] : undefined;
  const hostBusy = phase === 'after' ? [] : (stay.busy ?? []).filter(block => Date.parse(block.end) > +now)
    .toSorted((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .map(block => ({ start: utc(block.start), end: utc(block.end), label: authored(block.label, locale) }));
  const hostBusyNow = hostBusy.some(block => Date.parse(block.start) <= +now);
  const todayGuide = projectToday({
    phase, today, now, timeZone: stay.timeZone, inventory: activities, confirmed,
    hostBusy, availability: hostBusyNow ? 'unavailable' : stay.availability.find(({ date }) => date === today)?.status, weather, maxAdmission: member.maxAdmission,
    returnReported: Boolean(returnFlight?.status?.actualArrival && Date.parse(returnFlight.status.actualArrival) <= now.getTime()),
  });
  const windows = (phase === 'after' ? [] : member.windows).filter(({ date }) => date >= today).map(({ date, kind, note, activityIds }) => ({
    date, kind, note: authored(note, locale), activityIds: activityIds.filter((id) => activeDates.get(id)?.includes(date)),
  })).filter(({ kind, activityIds, note }) => kind !== 'suggestion' || activityIds.length || note);
  const excursion = phase === 'after' || !member.excursion ? null : {
    activityId: member.excursion.activityId, status: member.excursion.status,
    dates: (activeDates.get(member.excursion.activityId) ?? []).filter((date) => !member.excursion?.dates.length || member.excursion.dates.includes(date)),
  };
  const title = resolveContent(stay.title, locale, authoredFallbackLocale());
  const area = resolveContent(stay.area, locale, authoredFallbackLocale());
  if (!title || !area) throw new Error('The guest guide heading is unavailable in this language.');
  const textLanguages = { title: title.locale !== locale ? title.locale : undefined, area: area.locale !== locale ? area.locale : undefined };
  const home = homeContent(details, locale, now);
  const availability = phase === 'after' ? [] : stay.availability.filter(({ date }) => date >= today).map(({ date, status, note }) => ({ date, status, note: authored(note, locale) }));
  // Use canonical location configuration for service links in every guest language.
  const referenceArea = stay.area.en ?? '';
  const laMetro = stay.transitGuide ? stay.transitGuide === 'la-metro' : stay.forecastArea === 'LAX' || /\b(?:Los Angeles|Hawthorne)\b/i.test(referenceArea);
  const usEmergency = stay.countryCode ? stay.countryCode === 'US' : laMetro || stay.cityRegion === 'southern_california' ||
    stay.timeZone.startsWith('America/') && /\b(?:United States|USA|California|Oregon|Washington)\b/i.test(referenceArea);
  const services = { usEmergency, laMetro };
  const revisionInputs = {
    heading: { title: stay.title, displayName: member.displayName, area: stay.area, dates: [stay.startDate, stay.endDate], endStatus: stay.endStatus, timeZone: stay.timeZone },
    today, phase, services, hostBusy, entry: home.entry, wifi: home.wifi, availability: phase !== 'after' ? stay.availability : [],
    home: home.available ? [details.profile, stay.home, member.home] : [],
    confirmed: details.plans.map(({ publicId, status, sequence, updatedAt }) => [publicId, status, sequence, updatedAt]),
    trips: trips.map(({ snapshot }) => snapshot.revision), windows: windows.map(({ date, kind, activityIds }) => [date, kind, activityIds]),
    excursion, activities: activities.map(({ id, checkedOn, dates, price }) => [id, checkedOn, dates, price]),
    todayGuide: [todayGuide.commitment?.item.id, todayGuide.commitment?.started, todayGuide.laterDate,
      todayGuide.ideas.map(({ activity, evidence, needsHost }) => [activity.id, evidence, needsHost]), todayGuide.forecast?.checkedAt],
  };
  const revision = (await digest(JSON.stringify(revisionInputs))).slice(0, 24);
  return {
    locale, title: title.text, displayName: required(member.displayName, locale), area: area.text,
    ...(textLanguages.title || textLanguages.area ? { textLanguages } : {}), today, now: now.toISOString(), timeZone: stay.timeZone,
    phase, startDate: stay.startDate, endDate: stay.endDate, endStatus: stay.endStatus, preferenceKey, home, hostBusy, services,
    trips: trips.map(({ key, snapshot }) => ({ key, snapshot })), featuredTrip: featured?.key ?? null,
    activities, recommendations, todayGuide, windows, confirmed, availability, excursion, revision,
  };
}

export function stayCalendar(details: ResolvedStay, trips: StayTrip[], locale: Locale, now: Date): TripSnapshot {
  const primary = trips.find((trip) => trip.key === details.trips.find(({ tripId }) => tripId === details.legacyTrip)?.key) ?? trips[0];
  const confirmed = projectConfirmedPlans(details, locale);
  const items = [...new Map([...trips.flatMap(({ snapshot }) => snapshot.items), ...confirmed].map((item) => [item.id, item])).values()]
    .sort((a, b) => a.start.localeCompare(b.start));
  const today = localDate(now, details.stay.timeZone);
  const phase = stayPhase(details, trips, today);
  const title = required(details.stay.title, locale);
  const updatedAt = items.map((item) => item.calendar.updatedAt).sort().at(-1) ?? `${details.stay.startDate}T00:00:00Z`;
  const earliest = details.stay.startDate;
  const latest = details.stay.endDate;
  return {
    locale, greeting: title, title, timeZone: details.stay.timeZone, today, now: now.toISOString(), startDate: earliest, endDate: latest,
    phase: phase === 'before' || phase === 'after' ? phase : 'during', focus: 'traveler', revision: `stay-${updatedAt}`, updatedAt,
    live: primary?.snapshot.live ?? { state: 'scheduled', lastChecked: null }, items, optional: primary?.snapshot.optional ?? [],
    optionalDate: primary?.snapshot.optionalDate ?? null, freeDates: [], weather: primary?.snapshot.weather ?? [],
    nights: Math.max(0, Math.round((Date.parse(latest) - Date.parse(earliest)) / 86_400_000)),
  };
}
