import type { HomeContent, MemberDefinition, ResolvedStay, StayDefinition, StayPlanDefinition, StoredAssignment, StoredStayPlan } from './model.ts';

interface LinkRow {
  digest: string;
  expires_at: string;
  legacy_trip: string | null;
  legacy_expires: string | null;
  legacy_required: 0 | 1;
  disabled_at: string | null;
  legacy_disabled: string | null;
  legacy_authorized: 0 | 1;
}

interface StayRow {
  stay_content: string;
  member_content: string;
  home_content: string | null;
  preference_key: string;
  archived_at: string | null;
  trips: string;
  plans: string;
}

type Resolution = { kind: 'missing' } | { kind: 'unavailable' } | { kind: 'stay'; value: ResolvedStay };

const memberProjection = `s.content AS stay_content,m.content AS member_content,h.content AS home_content,m.preference_key,s.archived_at,
  (SELECT json_group_array(json_object('tripId',t.trip_id,'role',t.role,'key',t.public_key,'priority',t.priority))
    FROM stay_trip_links t WHERE t.membership_id=m.id) AS trips,
  (SELECT json_group_array(json_object('plan',json(e.content),'publicId',e.public_id,'sequence',e.sequence,'createdAt',e.created_at,'updatedAt',e.updated_at))
    FROM stay_events e WHERE e.stay_id=s.id AND (e.membership_id IS NULL OR e.membership_id=m.id)) AS plans`;

const joins = `JOIN stays s ON s.id=m.stay_id
  LEFT JOIN home_profiles h ON h.id=s.home_profile_id`;

export async function resolveStay(db: D1Database, digest: string, now: Date): Promise<Resolution> {
  const row = await db.prepare(`
    SELECT l.digest,l.expires_at,l.disabled_at,l.legacy_digest IS NOT NULL AS legacy_required,
      a.trip_id AS legacy_trip,a.expires_at AS legacy_expires,a.disabled_at AS legacy_disabled,
      EXISTS (SELECT 1 FROM stay_trip_links t WHERE t.membership_id=m.id AND t.trip_id=a.trip_id AND t.role=a.role) AS legacy_authorized,
      ${memberProjection}
    FROM stay_links l
    JOIN stay_memberships m ON m.id=l.membership_id
    ${joins}
    LEFT JOIN audience_links a ON a.digest=l.legacy_digest AND a.stop_id IS NULL
    WHERE l.digest=?
  `).bind(digest).first<StayRow & LinkRow>();
  if (!row) return { kind: 'missing' };
  const instant = now.toISOString();
  if (row.disabled_at || row.expires_at <= instant ||
      (row.legacy_required && (!row.legacy_authorized || row.legacy_disabled || !row.legacy_expires || row.legacy_expires <= instant))) {
    return { kind: 'unavailable' };
  }
  return { kind: 'stay', value: decodeStay(row, row.legacy_trip ?? undefined) };
}

/** Trusted organizer lookup. Viewer routes must authorize through resolveStay. */
export async function readStayMember(db: D1Database, memberId: string): Promise<ResolvedStay | null> {
  const row = await db.prepare(`SELECT ${memberProjection} FROM stay_memberships m ${joins}
    WHERE m.id=?`).bind(memberId).first<StayRow>();
  return row ? decodeStay(row) : null;
}

function decodeStay(row: StayRow, legacyTrip?: string): ResolvedStay {
  const trips = (JSON.parse(row.trips) as (StoredAssignment & { priority: number })[])
    .sort((a, b) => a.priority - b.priority).map(({ tripId, role, key }) => ({ tripId, role, key }));
  const plans = (JSON.parse(row.plans) as ({ plan: StayPlanDefinition } & Omit<StoredStayPlan, keyof StayPlanDefinition>)[])
    .map(({ plan, publicId, sequence, createdAt, updatedAt }) => ({ ...plan, publicId, sequence, createdAt, updatedAt }));
  return {
    stay: JSON.parse(row.stay_content) as StayDefinition, member: JSON.parse(row.member_content) as MemberDefinition,
    profile: row.home_content ? JSON.parse(row.home_content) as HomeContent : null,
    preferenceKey: row.preference_key, archived: !!row.archived_at, legacyTrip, trips, plans,
  };
}
