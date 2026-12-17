import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarBusy } from '../server/availability.ts';

const item = (uid: string, fields: string[]) => ['BEGIN:VEVENT', 'UID:' + uid, ...fields, 'END:VEVENT'].join('\r\n');
const series = item('one', [
  'DTSTART;TZID=America/Los_Angeles:20280307T183000', 'DTEND;TZID=America/Los_Angeles:20280307T210000',
  'SUMMARY:Organizer only', 'LOCATION:Organizer only', 'ATTENDEE:mailto:organizer@example.test',
  'RRULE:FREQ=WEEKLY;COUNT=5', 'EXDATE;TZID=America/Los_Angeles:20280314T183000',
]);
const cancellation = item('one', ['RECURRENCE-ID;TZID=America/Los_Angeles:20280321T183000', 'STATUS:CANCELLED']);
const moved = item('one', ['RECURRENCE-ID;TZID=America/Los_Angeles:20280328T183000', 'DTSTART:20280329T170000Z', 'DTEND:20280329T180000Z']);
const overlap = item('overlap', ['DTSTART:20280329T174500Z', 'DTEND:20280329T181500Z']);
const through = item('through', ['DTSTART:20280331T225500Z', 'DTEND:20280402T012000Z']);
const free = item('free', ['DTSTART:20280303T174500Z', 'DTEND:20280303T181500Z', 'TRANSP:TRANSPARENT']);
const tentative = item('tentative', ['DTSTART:20280306T174500Z', 'DTEND:20280306T181500Z', 'STATUS:TENTATIVE']);
const allDay = item('day', ['DTSTART;VALUE=DATE:20280301', 'DTEND;VALUE=DATE:20280302']);
const input = ['BEGIN:VCALENDAR', 'VERSION:2.0', series, cancellation, moved, overlap, free, tentative, through, allDay, 'END:VCALENDAR'].join('\r\n');

test('calendar import expands local recurrence, honors exceptions, clips dates and outputs only busy windows', () => {
  assert.deepEqual(calendarBusy(input, '2028-03-01', '2028-03-31', 'America/Los_Angeles'), [
    { start: '2028-03-08T02:30:00Z', end: '2028-03-08T05:00:00Z' },
    { start: '2028-03-29T17:00:00Z', end: '2028-03-29T18:15:00Z' },
    { start: '2028-03-31T22:55:00Z', end: '2028-04-01T07:00:00Z' },
  ]);
  assert.throws(() => calendarBusy(input, '2028-02-30', '2028-03-31', 'UTC'));
  assert.throws(() => calendarBusy(input, '2028-01-01', '2028-12-31', 'UTC'));
});
