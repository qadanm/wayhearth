import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { decodeTripStop, readAssignedTrip, loadTripStop } from '../src/store.ts';
import type { TripStop, TripStopRow } from '../src/store.ts';
import { isVisitDate, localClockInstant, replyRevision } from '../src/trip-collaboration.ts';
import type { ReplyChoice } from '../src/trip-collaboration.ts';
import { readLiveSnapshot } from '../src/live/index.ts';
import type { Provider } from '../src/live/model.ts';
import { projectTrip } from '../src/projection.ts';
import { validateSeed } from '../src/seed.ts';
import { localDate, zonedDateTime } from '../src/dates.ts';
import { authoredPublicCopy } from '../src/i18n/validation.ts';
import type { AuthoredLocales } from '../src/i18n/validation.ts';
import { audiences } from '../src/model.ts';
import type { Audience, Localized, Seed, SeedEvent, SeedFlight } from '../src/model.ts';
import { recordRevision, translationField } from './owner-records.ts';
import type { Fields } from './owner-records.ts';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const freshId = /^plan-[a-f0-9-]{36}$/;
const dayMs = 86_400_000;
const stopRevision = `title || '|' || item_ids || CASE include_trip WHEN 1 THEN '|1' ELSE '' END`;
const plannedBlock = (event: SeedEvent) => event.kind === 'trip' || event.kind === 'ground' || event.kind === 'pickup' || event.kind === 'remote_work';

function titleFrom(input: Fields, field: string, locales: AuthoredLocales, previous?: Localized) {
  const values = Object.fromEntries(locales.enabledLocales.map(locale => [locale, input[translationField(field, locale)] ?? '']));
  return authoredPublicCopy(z.string().trim().min(1).max(100), locales).parse({ ...previous, ...values });
}

export async function tripStops(db: D1Database, id: string): Promise<TripStop[]> {
  const { results } = await db.prepare('SELECT id,title,item_ids,include_trip FROM trip_stops WHERE trip_id=? ORDER BY modified_at DESC,id')
    .bind(id).all<TripStopRow>();
  return results.map(decodeTripStop);
}

export async function saveTripStop(db: D1Database, seed: Seed, input: Fields, locales: AuthoredLocales, now: Date) {
  const stop = input.stop ? await loadTripStop(db, seed.trip.id, input.stop) : null;
  if ((input.stop && !stop) || input.version !== await recordRevision(seed)) return null;
  const candidates = new Set([...seed.events, ...seed.flights].map(item => item.id));
  const raw: unknown = input.items ? JSON.parse(input.items)
    : Object.keys(input).filter(key => key.startsWith('entry.')).map(key => key.slice('entry.'.length));
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 80 ||
      raw.some(id => typeof id !== 'string' || !candidates.has(id))) throw new Error('Invalid stop members.');
  const ids: string[] = [...new Set(raw as string[])].sort();
  const includeTripPlan = input.includeTripPlan === undefined ? Boolean(stop?.includeTripPlan) : input.includeTripPlan === 'yes';
  if (includeTripPlan) {
    const pickup = seed.events.find(item => item.kind === 'pickup' && item.confidence === 'estimate' && ids.includes(item.id));
    if (ids.length !== 2 || !pickup || !seed.flights.some(flight => ids.includes(flight.id) && pickup.dependsOn?.includes(flight.id))) {
      throw new Error('A linked itinerary needs an estimated pickup and its inbound flight.');
    }
  }
  const title = JSON.stringify(titleFrom(input, 'stopTitle', locales, stop?.title));
  const id = stop?.id ?? randomUUID();
  const oldStamp = input.stopVersion ?? '';
  const members = JSON.stringify(ids);
  const changed = stop
    ? await db.prepare(`UPDATE trip_stops SET title=?,item_ids=?,include_trip=?,modified_at=? WHERE id=? AND trip_id=?
          AND ${stopRevision}=? AND EXISTS(SELECT 1 FROM trips WHERE id=? AND canonical=?) RETURNING id`)
      .bind(title, members, Number(includeTripPlan), now.toISOString(), id, seed.trip.id, oldStamp, seed.trip.id, JSON.stringify(seed)).first()
    : await db.prepare(`INSERT INTO trip_stops(id,trip_id,title,item_ids,include_trip,modified_at)
        SELECT ?,?,?,?,?,? FROM trips WHERE id=? AND canonical=? AND (SELECT COUNT(*) FROM trip_stops WHERE trip_id=?)<60 RETURNING id`)
      .bind(id, seed.trip.id, title, members, Number(includeTripPlan), now.toISOString(), seed.trip.id, JSON.stringify(seed), seed.trip.id).first();
  return changed ? id : null;
}

export const stopVersion = (stop: TripStop) => JSON.stringify(stop.title) + '|' + JSON.stringify(stop.itemIds) + (stop.includeTripPlan ? '|1' : '');

export async function organizerToday(db: D1Database, now: Date) {
  const [plans, requests] = await Promise.all([
    db.prepare(`SELECT canonical FROM trips WHERE monitoring_end>=? ORDER BY monitoring_start LIMIT 100`)
      .bind(now.toISOString()).all<{ canonical: string }>(),
    db.prepare(`SELECT link.trip_id AS tripId,COUNT(*) AS total FROM trip_time_proposals AS proposal
      JOIN audience_links AS link ON link.digest=proposal.link_digest
      WHERE proposal.closed_at IS NULL AND link.disabled_at IS NULL AND link.expires_at>?
      GROUP BY link.trip_id ORDER BY MAX(proposal.created_at) DESC LIMIT 5`).bind(now.toISOString()).all<{ tripId: string; total: number }>(),
  ]);
  const upcoming = plans.results.flatMap(({ canonical }) => {
    const seed = JSON.parse(canonical) as Seed;
    const items = seed.events.filter(event => !event.canceled && !event.allDay && !event.optionalFor?.length &&
      event.confidence !== 'proposed' && Date.parse(event.end ?? event.start) >= +now)
      .map(event => ({ tripId: seed.trip.id, trip: seed.trip.title, title: event.title, start: event.start, zone: seed.trip.timeZone }));
    return items;
  }).sort((left,right) => Date.parse(left.start) - Date.parse(right.start));
  return { next: upcoming[0], requests: requests.results };
}

export interface ReceivedReply {
  publicId: string; revision: string; choice: ReplyChoice; name: string | null; stop: string; role: Audience;
}
export interface ReceivedProposal {
  id: string; publicId: string; revision: string; start: string; name: string | null; stop: string; role: Audience;
}
type ReplyRow = ReceivedReply;
type ProposalRow = ReceivedProposal;
const inboxJoin = `JOIN audience_links as link ON link.digest=r.link_digest
  JOIN trip_stops AS stop ON stop.id=link.stop_id AND stop.trip_id=link.trip_id
  JOIN item_versions AS item ON item.public_id=r.public_id AND item.trip_id=link.trip_id
  JOIN trips AS trip ON trip.id=link.trip_id
  JOIN json_each(trip.canonical, '$.events') AS event ON json_extract(event.value,'$.id')=item.item_id
  WHERE link.trip_id=? AND link.disabled_at IS NULL AND link.expires_at>?
    AND EXISTS (SELECT 1 FROM json_each(stop.item_ids) WHERE value=item.item_id)
    AND EXISTS (SELECT 1 FROM json_each(event.value,'$.visibility') WHERE value=link.role)
    AND NOT EXISTS (SELECT 1 FROM json_each(event.value,'$.optionalFor') WHERE value=link.role)
    AND COALESCE(json_extract(event.value,'$.canceled'),0)=0`;

export async function tripInbox(db: D1Database, id: string, now: Date) {
  const [replies, proposals] = await Promise.all([
    db.prepare(`SELECT r.public_id AS publicId,r.revision,r.choice,r.display_name AS name,link.stop_id AS stop,link.role
      FROM trip_replies r ${inboxJoin} ORDER BY r.updated_at DESC LIMIT 100`).bind(id, now.toISOString()).all<ReplyRow>(),
    db.prepare(`SELECT r.id,r.public_id AS publicId,r.revision,r.proposed_start AS start,r.display_name AS name,link.stop_id AS stop,link.role
      FROM trip_time_proposals r ${inboxJoin} AND r.closed_at IS NULL ORDER BY r.created_at DESC LIMIT 100`).bind(id, now.toISOString()).all<ProposalRow>(),
  ]);
  return { replies: replies.results, proposals: proposals.results };
}

export async function dismissProposal(db: D1Database, id: string, proposal: string, now: Date) {
  if (!uuid.test(proposal)) return false;
  return Boolean(await db.prepare(`UPDATE trip_time_proposals SET closed_at=? WHERE id=? AND closed_at IS NULL AND link_digest IN
    (SELECT digest FROM audience_links WHERE trip_id=? AND stop_id IS NOT NULL) RETURNING id`).bind(now.toISOString(), proposal, id).first());
}

export async function scopedOwnerSnapshot(db: D1Database, id: string, role: Audience, stopId: string, locale: string, now: Date, providers: readonly Provider[]) {
  const [trip, stop] = await Promise.all([readAssignedTrip(db, id, role), loadTripStop(db, id, stopId)]);
  if (!trip || !stop) return null;
  trip.stop = stop;
  const live = await readLiveSnapshot(db, trip.seed, now, providers);
  return projectTrip(trip, live, locale, now);
}

export async function currentOwnerInbox(db: D1Database, seed: Seed, locale: string, now: Date, providers: readonly Provider[]) {
  const inbox = await tripInbox(db, seed.trip.id, now);
  const stopPlans = new Map<string, ReturnType<typeof scopedOwnerSnapshot>>();
  async function current(row: ReceivedProposal | ReceivedReply) {
    const key = row.role + ':' + row.stop;
    let pending = stopPlans.get(key);
    if (!pending) {
      pending = scopedOwnerSnapshot(db, seed.trip.id, row.role, row.stop, locale, now, providers);
      stopPlans.set(key, pending);
    }
    const plan = await pending;
    const item = plan?.items.find(item => item.id === row.publicId);
    return item && await replyRevision(item) === row.revision ? item : undefined;
  }
  const replies = await Promise.all(inbox.replies.map(async row => ({ ...row, item: await current(row) })));
  const proposals = await Promise.all(inbox.proposals.map(async row => ({ ...row, item: await current(row) })));
  return { replies, proposals };
}

export interface TripEdit {
  seed: Seed;
  event: SeedEvent;
  previous?: SeedEvent;
  conflict?: SeedEvent | SeedFlight;
  firstOpen?: string;
  stop?: TripStop;
  proposal?: string;
}

export function canEditTime(event: SeedEvent) {
  return plannedBlock(event) && event.kind !== 'remote_work' && !event.allDay && !event.canceled && event.confidence !== 'estimate'
    && !event.dependsOn?.length && !event.estimateWindowMinutesAfterArrival && !event.trafficRoute;
}

export async function tripEdit(db: D1Database, seed: Seed, input: Fields, locales: AuthoredLocales, now: Date, locale: string, providers: readonly Provider[]): Promise<TripEdit> {
  const start = localClockInstant(input.start ?? '', seed.trip.timeZone);
  const withinTrip = (value: string) => isVisitDate(localDate(value, seed.trip.timeZone), seed.trip);
  if (!start || start <= now.toISOString() || !withinTrip(start)) throw new Error('Invalid time');
  const creating = input.mode === 'new';
  const previous = seed.events.find(event => event.id === input.item);
  if (!freshId.test(input.item ?? '') && creating) throw new Error('Invalid ID');
  if (creating ? previous !== undefined : !previous || !canEditTime(previous)) throw new Error('Event is unavailable');
  const event: SeedEvent = previous ? { ...previous, start, end: previous.end
    ? new Date(+new Date(start) + (+new Date(previous.end) - +new Date(previous.start))).toISOString()
    : null } : {
    id: input.item!, kind: 'trip', title: titleFrom(input, 'planTitle', locales), start,
    end: input.end ? localClockInstant(input.end, seed.trip.timeZone) : null, confidence: 'planned', calendarSemantics: 'opaque',
    visibility: audiences.filter(role => input['audience.' + role] === 'on'),
  };
  if (event.kind === 'trip' && !input.proposal && locales.enabledLocales.some(locale => Object.hasOwn(input, translationField('planDetails', locale)))) {
    const details = { ...previous?.description, ...Object.fromEntries(locales.enabledLocales.map(locale => {
      const field = translationField('planDetails', locale);
      return [locale, input[field]?.trim() ?? previous?.description?.[locale] ?? ''];
    })) };
    event.description = Object.values(details).some(Boolean) ? details : undefined;
  }
  if ((!previous && input.end && !event.end) || (event.end && (Date.parse(event.end) <= Date.parse(event.start) || !withinTrip(event.end)))) throw new Error('Invalid end');
  const proposal = input.proposal;
  if (proposal) {
    if (!previous) throw new Error('Missing source event');
    const inbox = await currentOwnerInbox(db, seed, locale, now, providers);
    const source = inbox.proposals.find(row => row.id === proposal && row.item);
    const version = await db.prepare('SELECT public_id FROM item_versions WHERE trip_id=? AND item_id=?')
      .bind(seed.trip.id, previous.id).first<string>('public_id');
    if (source?.publicId !== version) throw new Error('Proposal changed');
  }
  const stop = creating && input.stop ? await loadTripStop(db, seed.trip.id, input.stop) : undefined;
  if (creating && input.stop && (!stop || stop.includeTripPlan || stop.itemIds.length >= 80)) throw new Error('Stop unavailable');
  const entries = seed.events.filter(other => other.id !== event.id && !other.allDay && !other.canceled && plannedBlock(other) &&
    other.confidence !== 'proposed' && !other.optionalFor?.length)
    .map(entry => ({ entry: entry as SeedEvent | SeedFlight, start: Date.parse(entry.start), end: Date.parse(entry.end ?? entry.start) }));
  for (const flight of seed.flights) {
    if (!flight.optionalFor?.length) entries.push({ entry: flight, start: Date.parse(flight.scheduledDeparture), end: Date.parse(flight.scheduledArrival) });
  }
  const duration = event.end ? Date.parse(event.end) - Date.parse(event.start) : 30 * 60_000;
  const overlaps = (time: number) => entries.find(other => time < other.end && other.start < time + duration);
  const conflict = overlaps(+new Date(start));
  let time = +new Date(start);
  for (let step = 0; conflict && step < entries.length + 1; step++) {
    const next = overlaps(time);
    if (!next) break;
    time = next.end;
  }
  const firstOpen = conflict && !overlaps(time) && withinTrip(new Date(time).toISOString()) && withinTrip(new Date(time + duration).toISOString())
    ? new Date(time).toISOString() : undefined;
  const withOffset = (instant: string) => {
    const local = zonedDateTime(instant, seed.trip.timeZone);
    const minutes = Math.round((Date.parse(local + 'Z') - Date.parse(instant)) / 60_000);
    const absolute = Math.abs(minutes);
    return local + (minutes ? `${minutes < 0 ? '-' : '+'}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}` : 'Z');
  };
  event.start = withOffset(event.start);
  if (event.end) event.end = withOffset(event.end);
  const plan = validateSeed({ ...seed, events: previous
    ? seed.events.map(other => other.id === previous.id ? event : other)
    : [...seed.events, event] }, locales);
  return { seed: plan, event, previous, conflict: conflict?.entry, firstOpen, stop: stop ?? undefined, proposal };
}

export async function applyTripEdit(db: D1Database, previous: Seed, edit: TripEdit, now: Date) {
  const original = JSON.stringify(previous);
  const canonical = JSON.stringify(edit.seed);
  if (original === canonical) return true;
  const items = [...edit.seed.events, ...edit.seed.flights].map(({ id, ...content }) => ({ id, publicId: randomUUID(), content }));
  const first = Math.min(Date.parse(edit.seed.trip.hostVisitStart), ...edit.seed.flights.map(flight => Date.parse(flight.scheduledDeparture)));
  const last = Date.parse(edit.seed.trip.expectedHomeReturnLocalDate) + 2 * dayMs;
  const stamp = now.toISOString();
  const proposalGuard = edit.proposal ? `AND EXISTS(SELECT 1 FROM trip_time_proposals r JOIN audience_links a ON a.digest=r.link_digest
    WHERE r.id=? AND a.trip_id=trips.id AND a.disabled_at IS NULL AND a.expires_at>? AND r.closed_at IS NULL)` : '';
  const stopGuard = edit.stop ? `AND EXISTS(SELECT 1 FROM trip_stops WHERE id=? AND trip_id=trips.id AND ${stopRevision}=?)` : '';
  const statements = [db.prepare(`INSERT INTO plan_import(id,canonical,monitoring_start,monitoring_end,modified_at,item_rows)
    SELECT id,?,?,?,?,? FROM trips WHERE id=? AND canonical=? ${proposalGuard} ${stopGuard}`)
    .bind(canonical, new Date(first - 7 * dayMs).toISOString(), new Date(last).toISOString(), stamp, JSON.stringify(items),
      previous.trip.id, original, ...(edit.proposal ? [edit.proposal, stamp] : []),
      ...(edit.stop ? [edit.stop.id, stopVersion(edit.stop)] : []))];
  if (edit.proposal) statements.push(db.prepare(`UPDATE trip_time_proposals SET closed_at=? WHERE id=? AND closed_at IS NULL
    AND EXISTS(SELECT 1 FROM trips WHERE id=? AND canonical=? AND modified_at=?)`).bind(stamp, edit.proposal, previous.trip.id, canonical, stamp));
  if (edit.stop) statements.push(db.prepare(`UPDATE trip_stops SET item_ids=?,modified_at=? WHERE id=?
    AND EXISTS(SELECT 1 FROM trips WHERE id=? AND canonical=? AND modified_at=?)`)
    .bind(JSON.stringify([...edit.stop.itemIds, edit.event.id].sort()), stamp, edit.stop.id, previous.trip.id, canonical, stamp));
  statements.push(db.prepare('SELECT canonical FROM trips WHERE id=?').bind(previous.trip.id));
  const results = await db.batch<{ canonical: string }>(statements);
  return results.at(-1)?.results[0]?.canonical === canonical;
}
