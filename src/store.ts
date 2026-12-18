import type { Audience, Localized, ManualMilestone, Revision, Seed } from './model.ts';

export interface ItemVersion extends Revision { publicId: string }
export interface TripStop { id: string; title: Localized; itemIds: string[]; includeTripPlan?: boolean }
export interface ResolvedTrip {
  stop?: TripStop;
  seed: Seed;
  role: Audience;
  versions: Record<string, ItemVersion>;
  milestones: Record<string, ManualMilestone>;
}

interface TripRow { canonical: string; role: Audience; versions: string; milestones: string; stop_id?: string; stop_title?: string; stop_items?: string; stop_include_trip?: number }
const latestMilestones = `(SELECT json_group_object(m.item_id, json_object('instant', m.actual_at, 'recordedAt', m.recorded_at))
  FROM manual_milestone_history m WHERE m.trip_id=t.id AND m.version=(SELECT MAX(version) FROM manual_milestone_history
    WHERE trip_id=t.id AND item_id=m.item_id)) AS milestones`;
const projectedColumns = `t.canonical,
  (SELECT json_group_object(item_id, json_object('publicId', public_id, 'createdAt', created_at,
    'updatedAt', modified_at, 'sequence', sequence)) FROM item_versions WHERE trip_id=t.id) AS versions,
  ${latestMilestones}`;

export async function digest(value: string) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function decode(row: TripRow | null): ResolvedTrip | null {
  if (!row || (row.stop_id && (!row.stop_title || !row.stop_items))) return null;
  const stop = row.stop_id ? decodeTripStop({ id: row.stop_id, title: row.stop_title!, item_ids: row.stop_items!, include_trip: row.stop_include_trip ?? 0 }) : undefined;
  return { seed: JSON.parse(row.canonical), role: row.role, versions: JSON.parse(row.versions), milestones: JSON.parse(row.milestones), ...(stop ? { stop } : {}) };
}

export async function resolveTrip(db: D1Database, token: string, now: Date): Promise<ResolvedTrip | null> {
  const row = await db.prepare(`SELECT ${projectedColumns}, a.role, a.stop_id, s.title AS stop_title, s.item_ids AS stop_items, s.include_trip AS stop_include_trip
    FROM audience_links a JOIN trips t ON t.id=a.trip_id
    LEFT JOIN trip_stops s ON s.id=a.stop_id AND s.trip_id=a.trip_id
    WHERE a.digest=? AND a.disabled_at IS NULL AND a.expires_at>?
  `).bind(await digest(token), now.toISOString()).first<TripRow>();
  return decode(row);
}

export interface TripStopRow { id: string; title: string; item_ids: string; include_trip: number }

export function decodeTripStop(row: TripStopRow): TripStop {
  return { id: row.id, title: JSON.parse(row.title), itemIds: JSON.parse(row.item_ids), ...(row.include_trip === 1 ? { includeTripPlan: true } : {}) };
}

export async function loadTripStop(db: D1Database, tripId: string, stopId: string): Promise<TripStop | null> {
  const row = await db.prepare('SELECT id,title,item_ids,include_trip FROM trip_stops WHERE trip_id=? AND id=?')
    .bind(tripId, stopId).first<TripStopRow>();
  return row ? decodeTripStop(row) : null;
}

// This reads a trusted trip/role pair from a resolved stay membership, never request parameters.
export async function readAssignedTrip(db: D1Database, tripId: string, role: Audience): Promise<ResolvedTrip | null> {
  const row = await db.prepare(`SELECT ${projectedColumns}, ? AS role FROM trips t WHERE id=?`).bind(role, tripId).first<TripRow>();
  return decode(row);
}

export async function activeTrips(db: D1Database, now: Date): Promise<Seed[]> {
  const result = await db.prepare(`SELECT t.canonical, ${latestMilestones}
    FROM trips t WHERE monitoring_start<=? AND monitoring_end>=? ORDER BY monitoring_end LIMIT 10`)
    .bind(now.toISOString(), now.toISOString()).all<{ canonical: string; milestones: string }>();
  return result.results.map((row) => applyMilestones({ seed: JSON.parse(row.canonical), milestones: JSON.parse(row.milestones) }));
}

export function applyMilestones({ seed, milestones }: Pick<ResolvedTrip, 'seed' | 'milestones'>): Seed {
  return { ...seed, events: seed.events.map((event) => {
    const milestone = milestones[event.id];
    return milestone?.instant && !event.canceled ? { ...event, confidence: 'confirmed', start: milestone.instant, end: null, confirmedAt: milestone.recordedAt } : event;
  }) };
}
