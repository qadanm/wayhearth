import { randomBytes, randomUUID } from 'node:crypto';
import { localDate, nextDate, zonedDateTime } from '../src/dates.ts';
import type { AuthoredLocales } from '../src/i18n/validation.ts';
import type { Seed } from '../src/model.ts';
import { lookupActivity, projectActivities, validateCatalogObservation } from '../src/stay/catalog/index.ts';
import type { HomeProfile, StayDefinition, StayImport, StayPlanDefinition } from '../src/stay/model.ts';
import { validateStayPlan } from '../src/stay/seed.ts';
import { digest } from '../src/store.ts';
import type { Sql } from './database.ts';
import { shareOrigin, shareToken } from './plan-ops.ts';

export async function importHome(sql: Sql, profile: HomeProfile, now = new Date()) {
  const { id, ...content } = profile;
  await sql.rows(`INSERT INTO home_profiles(id,content,updated_at) VALUES (?,?,?)
    ON CONFLICT(id) DO UPDATE SET content=excluded.content,updated_at=excluded.updated_at WHERE content<>excluded.content`,
  [id, JSON.stringify(content), now.toISOString()]);
}

export async function importStay(sql: Sql, { stay, member, trips }: StayImport, now = new Date()) {
  for (const { tripId, role } of trips) {
    const result = await sql.rows<{ canonical: string }>('SELECT canonical FROM trips WHERE id=?', [tripId]);
    if (!result[0]) throw new Error('An assigned canonical trip is missing. Import that trip first.');
    const seed = JSON.parse(result[0].canonical) as Seed;
    if (!seed.audiences.some((item) => item.id === role) || seed.trip.hostVisitStart > stay.endDate || seed.trip.expectedHomeReturnLocalDate < stay.startDate) {
      throw new Error('An assigned trip has no matching audience or falls outside this stay.');
    }
  }
  await sql.rows(`INSERT INTO stay_import(stay_id,home_profile_id,stay_content,updated_at,member_id,preference_key,member_content,trip_rows)
    VALUES (?,NULLIF(?,''),?,?,?,?,?,?)`, [stay.id, stay.homeProfileId ?? '', JSON.stringify(stay), now.toISOString(), member.id, randomUUID(),
    JSON.stringify(member), JSON.stringify(trips.map((trip) => ({ ...trip, key: randomUUID() }))),
  ]);
}

export async function issueStayLink(sql: Sql, member: string, origin: string, expires: Date, now = new Date()) {
  if (!Number.isFinite(+expires) || expires <= now) throw new Error('Provide an explicit expiry in the future.');
  const base = shareOrigin(origin);
  const token = randomBytes(24).toString('base64url');
  await sql.rows(`INSERT INTO stay_links(digest,membership_id,created_at,expires_at) VALUES (?,?,?,?)`,
  [await digest(token), member, now.toISOString(), expires.toISOString()]);
  return `${base}/${token}`;
}

export async function assignStayLink(sql: Sql, member: string, link: string, now = new Date()) {
  const hash = await digest(shareToken(link));
  const activeAssignment = `FROM audience_links a JOIN stay_trip_links t ON t.trip_id=a.trip_id AND t.role=a.role
    WHERE t.membership_id=? AND a.digest=? AND a.stop_id IS NULL AND a.disabled_at IS NULL AND a.expires_at>?`;
  const assignmentParams = [member, hash, now.toISOString()];
  const mismatch = 'Provide an active itinerary link for a trip and audience assigned to this guest.';
  const existing = await sql.rows<{ membership_id: string; disabled_at: string | null; legacy_digest: string | null }>(
    'SELECT membership_id,disabled_at,legacy_digest FROM stay_links WHERE digest=?', [hash]);
  if (existing[0]) {
    if (existing[0].membership_id !== member || existing[0].disabled_at || !existing[0].legacy_digest) {
      throw new Error('That share link has already been assigned. Use a new link to switch guests.');
    }
    const live = await sql.rows(`SELECT 1 ${activeAssignment}`, assignmentParams);
    if (!live.length) throw new Error(mismatch);
    return;
  }
  const inserted = await sql.rows(`INSERT INTO stay_links(digest,membership_id,legacy_digest,created_at,expires_at)
    SELECT a.digest,t.membership_id,a.digest,a.created_at,a.expires_at ${activeAssignment} RETURNING membership_id`, assignmentParams);
  if (!inserted.length) throw new Error(mismatch);
}

export async function setStayArchive(sql: Sql, stayId: string, archived: boolean, now = new Date()) {
  const records = await sql.rows('UPDATE stays SET archived_at=NULLIF(?,\'\') WHERE id=? RETURNING id', [archived ? now.toISOString() : '', stayId]);
  if (!records.length) throw new Error('The stay does not exist.');
}

export async function purgeArchivedStay(sql: Sql, stayId: string, confirmation: string, now = new Date()) {
  if (confirmation !== stayId) throw new Error('Confirm the archived stay ID exactly before deleting it.');
  const instant = now.toISOString();
  const records = await sql.rows(`DELETE FROM stays WHERE id=? AND archived_at IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM stay_memberships m JOIN stay_links l ON l.membership_id=m.id
    LEFT JOIN audience_links a ON a.digest=l.legacy_digest WHERE m.stay_id=stays.id
    AND l.expires_at>? AND l.disabled_at IS NULL
    AND (l.legacy_digest IS NULL OR (a.expires_at>? AND a.disabled_at IS NULL))
  ) RETURNING id`, [stayId, instant, instant]);
  if (!records.length) throw new Error('The stay must be archived with every link expired or revoked before deletion.');
}

export async function importCatalogObservations(sql: Sql, input: unknown, now = new Date()) {
  const entries = Array.isArray(input) ? input : [input];
  if (!entries.length || entries.length > 80) throw new Error('Provide one to 80 checked activity records.');
  const normalized = entries.map((entry) => validateCatalogObservation(entry));
  if (normalized.some(({ checkedOn }) => checkedOn > localDate(now, 'America/Los_Angeles'))) throw new Error('A source check date cannot be in the future.');
  await sql.rows(`INSERT INTO activity_observations(activity_id,checked_on,content,recorded_at)
    SELECT json_extract(value,'$.id'),json_extract(value,'$.checkedOn'),value,? FROM json_each(?) WHERE 1
    ON CONFLICT(activity_id,checked_on) DO UPDATE SET content=json_patch(content,excluded.content),recorded_at=excluded.recorded_at`,
  [now.toISOString(), JSON.stringify(normalized)]);
  return normalized.length;
}

export async function confirmStayPlan(sql: Sql, input: unknown, stayId: string, now = new Date(), locales?: AuthoredLocales): Promise<StayPlanDefinition> {
  const [row] = await sql.rows<{ content: string; archived_at: string | null }>('SELECT content,archived_at FROM stays WHERE id=?', [stayId]);
  if (!row) throw new Error('Import the stay before changing an outing.');
  const stay = JSON.parse(row.content) as StayDefinition;
  const plan = validateStayPlan(input, stay, locales);
  const activity = lookupActivity(plan.activityId);
  if (!activity) throw new Error('Use an activity in the catalog.');
  const allDay = !plan.start.includes('T');
  const startDay = allDay ? plan.start : localDate(plan.start, stay.timeZone);
  const endDay = plan.end ? localDate(Date.parse(plan.end) - 1, allDay ? 'UTC' : stay.timeZone) : startDay;
  const start = allDay ? `${startDay}T00:00:00` : zonedDateTime(plan.start, stay.timeZone);
  const end = allDay ? `${plan.end ?? nextDate(startDay)}T00:00:00` : zonedDateTime(plan.end ?? (Date.parse(plan.start) + 1000), stay.timeZone);
  const [existing] = await sql.rows<{ content: string }>('SELECT content FROM stay_events WHERE stay_id=? AND id=?', [stayId, plan.id]);
  const old = existing ? JSON.parse(existing.content) as StayPlanDefinition : null;
  if (old && (old.memberId !== plan.memberId || old.activityId !== plan.activityId)) throw new Error('Use a new event ID when changing the activity or guest scope.');
  if (plan.status === 'cancelled' && !old) throw new Error('Cancellation needs an existing confirmed event.');
  if (plan.status === 'completed' && (!old || startDay > localDate(now, stay.timeZone))) throw new Error('Completion needs an existing event whose date has arrived.');
  if (plan.status === 'confirmed') {
    if (row.archived_at) throw new Error('Restore the stay before confirming plans.');
    if (startDay < localDate(now, stay.timeZone)) throw new Error('Past outings cannot be newly confirmed.');
    const [member] = plan.memberId ? await sql.rows<{ content: string }>('SELECT content FROM stay_memberships WHERE id=? AND stay_id=?', [plan.memberId, stayId]) : [];
    if (plan.memberId && !member) throw new Error('The selected guest belongs to a different stay.');
    const ageBand: string | undefined = member ? JSON.parse(member.content).ageBand : undefined;
    const assigned = await sql.rows<{ start_date: string; end_date: string }>(`SELECT DISTINCT
      json_extract(t.canonical,'$.trip.travelStartLocalDate') AS start_date,
      json_extract(t.canonical,'$.trip.travelEndLocalDate') AS end_date
      FROM stay_memberships m JOIN stay_trip_links a ON a.membership_id=m.id JOIN trips t ON t.id=a.trip_id
      WHERE m.stay_id=? AND (NULLIF(?,'') IS NULL OR m.id=?)`, [stayId, plan.memberId ?? '', plan.memberId ?? '']);
    if (assigned.some((trip) => startDay <= trip.end_date && endDay >= trip.start_date)) throw new Error('The outing overlaps an assigned trip.');
    const observations = (await sql.rows<{ content: string }>('SELECT content FROM activity_observations WHERE activity_id=? ORDER BY checked_on', [plan.activityId])).map(({ content }) => JSON.parse(content));
    const eligible = projectActivities({ locale: 'en', today: startDay, startDate: stay.startDate, endDate: stay.endDate, observations, guestAgeBand: ageBand, region: stay.cityRegion })
      .find(({ id, dates }) => id === plan.activityId && dates.includes(startDay));
    if (!eligible) throw new Error('The curated catalog does not support this activity on the selected date. Update the verified observation before confirming.');
  }
  await sql.rows(`INSERT INTO stay_events(stay_id,id,membership_id,public_id,content,window_start,window_end,created_at,updated_at)
    VALUES (?,?,NULLIF(?,''),?,?,?,?,?,?) ON CONFLICT(stay_id,id) DO UPDATE SET content=excluded.content,
      window_start=excluded.window_start,window_end=excluded.window_end,updated_at=excluded.updated_at,sequence=sequence+1
    WHERE content<>excluded.content`, [stayId, plan.id, plan.memberId ?? '', randomUUID(), JSON.stringify(plan), start, end, now.toISOString(), now.toISOString()]);
  return plan;
}
