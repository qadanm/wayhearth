import { randomBytes, randomUUID } from 'node:crypto';
import type { Audience, Seed } from '../src/model.ts';
import { utc } from '../src/dates.ts';
import { digest } from '../src/store.ts';
import type { Sql } from './database.ts';

const day = 86_400_000;

export async function importPlan(sql: Sql, seed: Seed, now = new Date()) {
  const items = [...seed.events, ...seed.flights].map(({ id, ...content }) => ({ id, publicId: randomUUID(), content }));
  const earliest = Math.min(Date.parse(seed.trip.hostVisitStart), ...seed.flights.map((flight) => Date.parse(flight.scheduledDeparture)));
  const monitorEnd = Date.parse(seed.trip.expectedHomeReturnLocalDate) + 2 * day;
  await sql.rows(`INSERT INTO plan_import(id,canonical,monitoring_start,monitoring_end,modified_at,item_rows) VALUES (?,?,?,?,?,?)`, [
    seed.trip.id, JSON.stringify(seed), new Date(earliest - 7 * day).toISOString(), new Date(monitorEnd).toISOString(), now.toISOString(), JSON.stringify(items),
  ]);
}

export function shareOrigin(origin: string) {
  const originUrl = new URL(origin);
  const local = originUrl.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(originUrl.hostname);
  if ((!local && originUrl.protocol !== 'https:') || originUrl.username || originUrl.password || originUrl.pathname !== '/' || originUrl.search || originUrl.hash) {
    throw new Error('Provide a bare HTTPS origin, or HTTP on localhost.');
  }
  return originUrl.origin;
}

export async function issueLinks(sql: Sql, trip: string, roles: Audience[], origin: string, expires: Date, now = new Date(), label?: string, stop?: string) {
  if (!Number.isFinite(+expires) || expires <= now) throw new Error('Link expiry must be in the future.');
  const base = shareOrigin(origin);
  const generated = await Promise.all(roles.map(async (role) => {
    const token = randomBytes(24).toString('base64url');
    return { role, token, digest: await digest(token) };
  }));
  const inserted = await sql.rows(`INSERT INTO audience_links(digest,trip_id,role,label,created_at,expires_at,stop_id)
    SELECT json_extract(value,'$.digest'),?,json_extract(value,'$.role'),NULLIF(?,''),?,?,NULLIF(?,'') FROM json_each(?)
    WHERE ? = '' OR EXISTS (SELECT 1 FROM trip_stops WHERE id=? AND trip_id=?)
    RETURNING digest`,
  [trip, label ?? '', now.toISOString(), expires.toISOString(), stop ?? '', JSON.stringify(generated.map(({ role, digest }) => ({ role, digest }))), stop ?? '', stop ?? '', trip]);
  if (inserted.length !== generated.length) throw new Error('The selected stop is unavailable.');
  return Object.fromEntries(generated.map(({ role, token }) => [role, `${base}/${token}`]));
}

export function shareToken(pasted: string) {
  const token = pasted.trim().match(/^(?:https?:\/\/[^/]+\/)?([A-Za-z0-9_-]{32})(?:\/[^\s]*)?$/)?.[1];
  if (!token) throw new Error('Provide a single share token or share URL from a protected file or stdin.');
  return token;
}

export async function revokeLink(sql: Sql, pasted: string, now = new Date()) {
  const params = [now.toISOString(), await digest(shareToken(pasted))];
  const legacy = await sql.rows('UPDATE audience_links SET disabled_at=? WHERE digest=? AND disabled_at IS NULL RETURNING 1', params);
  const stay = await sql.rows('UPDATE stay_links SET disabled_at=? WHERE digest=? AND disabled_at IS NULL RETURNING 1', params);
  return [...legacy, ...stay];
}

export async function recordMilestone(sql: Sql, tripId: string, itemId: string, instant: string | null, now = new Date()) {
  const plan = await sql.rows<{ canonical: string }>('SELECT canonical FROM trips WHERE id=?', [tripId]);
  const event = plan[0] && (JSON.parse(plan[0].canonical) as Seed).events.find((event) => event.id === itemId);
  if (!event || event.allDay || event.canceled || !['milestone', 'pickup', 'ground'].includes(event.kind)) {
    throw new Error('Confirmations require a current timed pickup, milestone or ground event.');
  }
  if (instant && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/.test(instant) || !Number.isFinite(Date.parse(instant)) || Date.parse(instant) > +now)) {
    throw new Error('Recorded actual times must include seconds and an offset and cannot be in the future.');
  }
  const value = instant ? utc(instant) : '';
  await sql.rows(`INSERT INTO manual_milestone_history(trip_id,item_id,actual_at,recorded_at)
    SELECT ?,?,NULLIF(?,''),? WHERE (SELECT actual_at FROM manual_milestone_history WHERE trip_id=? AND item_id=? ORDER BY version DESC LIMIT 1) IS NOT NULLIF(?,'')`,
  [tripId, itemId, value, now.toISOString(), tripId, itemId, value]);
}
