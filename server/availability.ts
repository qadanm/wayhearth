import ICAL from 'ical.js';
import { nextDate } from '../src/dates.ts';
import { localClockInstant } from '../src/trip-collaboration.ts';
import type { HostBusyBlock } from '../src/stay/model.ts';

const day = /^\d{4}-\d{2}-\d{2}$/;
const iso = (instant: number) => new Date(instant).toISOString().replace('.000Z', 'Z');

export function calendarBusy(source: string, from: string, through: string, timeZone: string): HostBusyBlock[] {
  if (![from, through].every(value => day.test(value) && Number.isFinite(Date.parse(value)) &&
    iso(Date.parse(value)).slice(0, 10) === value) || !timeZone || from > through ||
    Date.parse(through) - Date.parse(from) >= 180 * 86_400_000) throw new Error('Choose a range of up to 180 calendar days.');
  const before = Date.parse(localClockInstant(from + 'T00:00', timeZone) ?? '');
  const after = Date.parse(localClockInstant(nextDate(through) + 'T00:00', timeZone) ?? '');
  if (!Number.isFinite(before) || !Number.isFinite(after)) throw new Error('The date boundary is not unique in this time zone.');
  const calendar = new ICAL.Component(ICAL.parse(source));
  if (calendar.name !== 'vcalendar') throw new Error('Expected one iCalendar export.');

  function epoch(time: ICAL.Time, tzid?: string): number {
    if (time.zone.tzid !== 'floating') return time.toUnixTime() * 1000;
    const clock = time.toString().slice(0, 16);
    const instant = localClockInstant(clock, tzid || timeZone);
    if (!instant) throw new Error('A calendar time is ambiguous. Export it with explicit time zone information.');
    return Date.parse(instant) + time.second * 1000;
  }

  const groups = new Map<string, ICAL.Component[]>();
  for (const component of calendar.getAllSubcomponents('vevent')) {
    const uid = component.getFirstPropertyValue('uid');
    if (typeof uid !== 'string' || !uid) throw new Error('A calendar event is missing its identifier.');
    const group = groups.get(uid) ?? [];
    group.push(component);
    groups.set(uid, group);
  }
  const intervals: { start: number; end: number }[] = [];
  const timedBusy = (item: ICAL.Component) => !['CANCELLED', 'TENTATIVE'].includes(String(item.getFirstPropertyValue('status')).toUpperCase()) &&
    item.getFirstPropertyValue('transp') !== 'TRANSPARENT' &&
    String(item.getFirstPropertyValue('x-microsoft-cdo-busystatus')).toUpperCase() !== 'FREE';
  const eventZone = (item: ICAL.Component, edge: 'dtstart' | 'dtend') =>
    item.getFirstProperty(edge)?.getParameter('tzid')?.toString();
  function add(item: ICAL.Component, start: ICAL.Time, end: ICAL.Time, base?: ICAL.Component) {
    if (!timedBusy(item) || !start || !end || start.isDate || end.isDate) return;
    const tzid = eventZone(item, 'dtstart') ?? (base && eventZone(base, 'dtstart'));
    const begin = Math.max(before, epoch(start, tzid));
    const finish = Math.min(after, epoch(end, eventZone(item, 'dtend') ?? (base && eventZone(base, 'dtend')) ?? tzid));
    if (begin < finish) intervals.push({ start: begin, end: finish });
  }

  let steps = 0;
  for (const group of groups.values()) {
    const masters = group.filter(item => !item.hasProperty('recurrence-id'));
    if (masters.length > 1) throw new Error('Use a calendar export with only one current version of each event.');
    const exceptions = group.filter(item => item.hasProperty('recurrence-id'));
    for (const item of exceptions) {
      if (!timedBusy(item)) continue;
      const change = new ICAL.Event(item);
      if (change.startDate) add(item, change.startDate, change.endDate);
    }
    const component = masters[0];
    if (!component || !timedBusy(component)) continue;
    const event = new ICAL.Event(component, { exceptions: [] });
    if (!event.startDate || event.startDate.isDate) continue;
    if (!event.isRecurring()) {
      add(component, event.startDate, event.endDate);
      continue;
    }
    const recurrence = event.iterator();
    const tzid = eventZone(component, 'dtstart');
    const changed = new Set<number>();
    let lookAhead = 0;
    for (const item of exceptions) {
      const change = new ICAL.Event(item, { exceptions: [] });
      const original = epoch(change.recurrenceId, item.getFirstProperty('recurrence-id')?.getParameter('tzid')?.toString() ?? tzid);
      changed.add(original);
      if (!change.modifiesFuture()) continue;
      if (!timedBusy(item) || !change.startDate) throw new Error('Export a cancelled series with an updated recurrence end.');
      lookAhead = Math.max(lookAhead, original - epoch(change.startDate, eventZone(item, 'dtstart') ?? tzid));
      event.relateException(change);
    }
    for (let occurrence = recurrence.next(); occurrence; occurrence = recurrence.next()) {
      if (++steps > 25_000) throw new Error('Calendar recurrence exceeds the supported expansion limit.');
      const when = epoch(occurrence, tzid);
      if (when >= after + lookAhead) break;
      if (changed.has(when)) continue;
      const detail = event.getOccurrenceDetails(occurrence);
      if (detail.item === event || detail.item.modifiesFuture()) add(detail.item.component, detail.startDate, detail.endDate, component);
    }
  }

  const merged: typeof intervals = [];
  for (const block of intervals.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && last.end >= block.start) last.end = Math.max(last.end, block.end);
    else merged.push(block);
  }
  if (merged.length > 240) throw new Error('Too many busy windows. Use a shorter date range.');
  return merged.map(({ start, end }) => ({ start: iso(start), end: iso(end) }));
}
