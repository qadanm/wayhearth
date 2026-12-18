import { localDate, nextDate } from './dates.ts';
import { digest } from './store.ts';
import type { ResolvedTrip } from './store.ts';
import type { PublicItem, Seed, TripSnapshot } from './model.ts';

export const replyChoices = ['going', 'maybe', 'declined'] as const;
export type ReplyChoice = typeof replyChoices[number];
export const replyLeaf = 'api/reply';
const cookieName = 'wh_trip_participant';
const identity = /^[0-9a-f]{48}$/;
const maximumReplyBody = 2400;
const dateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function isVisitDate(day: string, trip: Seed['trip']) {
  return day >= trip.hostVisitStart && day <= trip.expectedHomeReturnLocalDate;
}

export function localClockValue(instant: string, timeZone: string) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(instant)).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

export function localClockInstant(value: string, timeZone: string): string | null {
  if (!dateTime.test(value)) return null;
  const wallTime = Date.parse(value + ':00Z');
  if (!Number.isFinite(wallTime)) return null;
  const hours = 3_600_000;
  const possibilities = new Set([-36, 0, 36].map(offset => {
    const sample = wallTime + offset * hours;
    const local = Date.parse(localClockValue(new Date(sample).toISOString(), timeZone) + ':00Z');
    return new Date(wallTime - (local - sample)).toISOString();
  }).filter(instant => localClockValue(instant, timeZone) === value));
  return possibilities.size === 1 ? [...possibilities][0] : null;
}

function eligible(item: PublicItem, now: Date, timeZone: string) {
  if (item.contextOnly || !['trip', 'pickup', 'ground'].includes(item.kind) || item.calendar.canceled || item.confidence === 'proposed' ||
      item.confidence === 'estimate' || item.estimate?.state === 'uncertain') return false;
  return item.allDay ? localDate(now, timeZone) < (item.end ?? nextDate(item.start)) : Date.parse(item.end ?? item.start) > +now;
}

export async function replyRevision(item: PublicItem) {
  return digest(JSON.stringify([item.id, item.start, item.end, item.allDay, item.calendar.canceled]));
}

export function replyDevice(request: Request, bearer: string, create: boolean) {
  let secret = request.headers.get('Cookie')?.split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (secret && identity.test(secret)) return { secret };
  if (!create) return;
  secret = [...crypto.getRandomValues(new Uint8Array(24))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const cookie = `${cookieName}=${secret}; Path=/${bearer}; HttpOnly; SameSite=Strict; Max-Age=31536000${new URL(request.url).protocol === 'https:' ? '; Secure' : ''}`;
  return { secret, cookie };
}

async function credentials(bearer: string, secret: string) {
  const link = await digest(bearer);
  return { link, participant: await digest(`participant:${link}:${secret}`), proof: await digest(`reply:${link}:${secret}`) };
}

export interface ReplyControl {
  revision: string;
  choice?: ReplyChoice;
  name?: string;
  needsReply?: boolean;
  time?: string;
}
export interface TripReplyView {
  proof: string;
  items: Record<string, ReplyControl>;
}

export async function readTripReplyView(db: D1Database, snapshot: TripSnapshot, bearer: string, secret: string, now: Date): Promise<TripReplyView> {
  const { link, participant, proof } = await credentials(bearer, secret);
  const { results } = await db.prepare('SELECT public_id,revision,choice,display_name FROM trip_replies WHERE link_digest=? AND participant=?')
    .bind(link, participant).all<{ public_id: string; revision: string; choice: ReplyChoice; display_name?: string }>();
  const prior = new Map(results.map(row => [row.public_id, row]));
  const entries = await Promise.all(snapshot.items.filter(item => eligible(item, now, snapshot.timeZone)).map(async item => {
    const revision = await replyRevision(item);
    const response = prior.get(item.id);
    return [item.id, {
      revision, choice: response?.revision === revision ? response.choice : undefined,
      name: response?.display_name ?? undefined,
      needsReply: Boolean(response && response.revision !== revision),
      time: item.allDay ? undefined : localClockValue(item.start, snapshot.timeZone),
    }] as const;
  }));
  return { proof, items: Object.fromEntries(entries) };
}

async function parseReply(request: Request) {
  if (request.headers.get('Content-Type')?.split(';', 1)[0] !== 'application/json' || !request.body ||
      Number(request.headers.get('Content-Length')) > maximumReplyBody) return null;
  const stream = request.body.getReader();
  let size = 0;
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let content = '';
  try {
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximumReplyBody) { void stream.cancel().catch(() => {}); return null; }
      content += decoder.decode(value, { stream: true });
    }
    const input: unknown = JSON.parse(content + decoder.decode());
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    return input as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    stream.releaseLock();
  }
}

const activeGrant = `EXISTS (SELECT 1 FROM audience_links AS link
  JOIN trips AS trip ON trip.id=link.trip_id JOIN trip_stops AS stop ON stop.id=link.stop_id AND stop.trip_id=trip.id
  WHERE link.digest=? AND link.disabled_at IS NULL AND link.expires_at>? AND trip.canonical=? AND stop.item_ids=?)`;

type ReplyResult = { status: number; body: { state: 'saved' | 'invalid' | 'changed' | 'unavailable' } };

export async function submitTripReply(request: Request, db: D1Database, bearer: string, trip: ResolvedTrip, snapshot: TripSnapshot, now: Date): Promise<ReplyResult> {
  const origin = request.headers.get('Origin');
  const originMatches = !origin || origin === 'null' || origin === new URL(request.url).origin;
  const fetchSite = request.headers.get('Sec-Fetch-Site');
  const device = replyDevice(request, bearer, false);
  if (!trip.stop || !device || !originMatches || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none')) {
    return { status: 403, body: { state: 'unavailable' } };
  }
  const input = await parseReply(request);
  const { link, participant, proof } = await credentials(bearer, device.secret);
  if (!input || input.proof !== proof) return { status: 403, body: { state: 'unavailable' } };
  const item = snapshot.items.find(candidate => candidate.id === input.item && eligible(candidate, now, snapshot.timeZone));
  if (!item) return { status: 404, body: { state: 'unavailable' } };
  const revision = await replyRevision(item);
  if (input.revision !== revision) return { status: 409, body: { state: 'changed' } };
  const name = typeof input.name === 'string' ? input.name.trim().normalize('NFC') : '';
  if (name.length > 60 || /[\p{Cc}\p{Cf}]/u.test(name)) return { status: 400, body: { state: 'invalid' } };
  const at = now.toISOString();
  const guard = [link, at, JSON.stringify(trip.seed), JSON.stringify(trip.stop.itemIds)];
  if (input.action === 'respond' && replyChoices.includes(input.choice as ReplyChoice)) {
    const result = await db.prepare(`INSERT INTO trip_replies(link_digest,participant,public_id,revision,choice,display_name,updated_at)
      SELECT ?,?,?,?,?,?,? WHERE ${activeGrant}
        AND ((SELECT COUNT(*) FROM trip_replies WHERE link_digest=?)<2400
          OR EXISTS (SELECT 1 FROM trip_replies WHERE link_digest=? AND participant=? AND public_id=?))
      ON CONFLICT(link_digest,participant,public_id) DO UPDATE SET revision=excluded.revision,choice=excluded.choice,
        display_name=COALESCE(excluded.display_name,trip_replies.display_name),updated_at=excluded.updated_at RETURNING 1`)
      .bind(link, participant, item.id, revision, input.choice, name || null, at, ...guard, link, link, participant, item.id).first();
    return result ? { status: 200, body: { state: 'saved' } } : { status: 409, body: { state: 'changed' } };
  }
  if (input.action === 'suggest' && !item.allDay && typeof input.start === 'string') {
    const start = localClockInstant(input.start, snapshot.timeZone);
    if (!start || start <= at || Date.parse(start) === Date.parse(item.start) || !isVisitDate(input.start.slice(0, 10), trip.seed.trip)) {
      return { status: 400, body: { state: 'invalid' } };
    }
    const result = await db.prepare(`INSERT INTO trip_time_proposals(id,link_digest,participant,public_id,revision,proposed_start,display_name,created_at)
      SELECT ?,?,?,?,?,?,COALESCE(?,(SELECT display_name FROM trip_replies WHERE link_digest=? AND participant=? AND public_id=?)),? WHERE ${activeGrant}
       AND ((SELECT COUNT(*) FROM trip_time_proposals WHERE link_digest=?)<240
         OR EXISTS (SELECT 1 FROM trip_time_proposals WHERE link_digest=? AND participant=? AND public_id=? AND revision=? AND proposed_start=?))
      ON CONFLICT(link_digest,participant,public_id,revision,proposed_start) DO UPDATE SET id=trip_time_proposals.id RETURNING 1`)
      .bind(crypto.randomUUID(), link, participant, item.id, revision, start, name || null, link, participant, item.id, at, ...guard,
        link, link, participant, item.id, revision, start).first();
    return result ? { status: 200, body: { state: 'saved' } } : { status: 409, body: { state: 'changed' } };
  }
  return { status: 400, body: { state: 'invalid' } };
}
