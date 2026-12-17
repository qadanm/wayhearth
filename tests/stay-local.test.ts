import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error The model is shipped directly as dependency-free browser JavaScript.

import { activityMatches, calendarDate, draftIssue, hasPublishedDate, readLocal } from '../public/ui/stay-local.js';

import { stayMessages } from '../public/ui/stay-messages.js';

const candidate = { id: 'public-museum', title: 'Public museum', tags: ['engineering'], amount: 12, minutes: 60, effort: 'quick', solo: true,
  indoor: true, dates: ['2028-02-10', '2028-02-11', '2028-02-12', '2028-02-13', '2028-02-14'] };
const model = {
  today: '2028-02-10', start: '2028-02-09', end: '2028-02-14', away: [{ start: '2028-02-13', end: '2028-02-14' }],
  availability: [{ date: '2028-02-10', status: 'unavailable' }, { date: '2028-02-11', status: 'after-work' }],
  confirmed: [], activities: new Map([[candidate.id, candidate]]),
};

test('local state keeps only allowlisted filter, candidate-choice and draft fields', () => {
  const state = readLocal({ shareToken: 'should-not-persist', filters: { budget: '15', search: 'private', mood: 'engineering', company: 'other' },
    choices: { 'public-museum': { saved: true, status: 'skipped', location: 'private' }, '../hidden': { saved: true } },
    drafts: [
      { activityId: 'public-museum', date: '2028-02-12', party: 1, note: 'private' },
      { activityId: 'other', date: '2028-02-12', party: 2 },
      { activityId: 'other', date: '2028-02-31', party: 2 },
    ],
  });
  assert.deepEqual(state.filters, { budget: '15', mood: 'engineering' });
  assert.deepEqual(Object.entries(state.choices), [['public-museum', { saved: true, status: 'skipped' }]]);
  assert.deepEqual(state.drafts, [{ activityId: 'public-museum', date: '2028-02-12', party: 1 }]);
  assert.doesNotMatch(JSON.stringify(state), /private|should-not-persist/);
});

test('budget, date, and host filters preserve uncertainty and exclude unavailable days', () => {
  const price = (budget: string, amount: number | null) => activityMatches({ ...candidate, amount }, readLocal({ filters: { budget } }), model);
  assert.equal(price('free', null), false);
  assert.equal(price('free', 0), true);
  assert.equal(price('15', 15), false);
  assert.equal(price('30', 29), true);
  assert.equal(activityMatches(candidate, readLocal({ filters: { date: 'today', company: 'together' } }), model), false);
  assert.equal(activityMatches(candidate, readLocal({ filters: { date: 'upcoming', company: 'together' } }), model), true);
  assert.equal(activityMatches(candidate, readLocal({ filters: { date: 'weekend', company: 'solo', setting: 'indoor' } }), model), true);
  assert.equal(hasPublishedDate(model, '2028-02-13', candidate), false);
  assert.equal(hasPublishedDate(model, '2028-02-12', candidate), true);
  assert.equal(calendarDate('2028-02-29'), true);
  assert.equal(calendarDate('2027-02-29'), false);
});

test('local drafts enforce date, group availability, and alternate outing conflicts', () => {
  const draft = { activityId: 'public-museum', date: '2028-02-12', party: 2 };
  assert.equal(draftIssue(draft, model, []), '');
  assert.equal(draftIssue({ ...draft, date: '2028-02-10' }, model, []), 'hostUnavailable');
  assert.equal(draftIssue({ ...draft, date: '2028-02-11' }, model, []), 'afterWork');
  assert.equal(draftIssue({ ...draft, date: '2028-02-13' }, model, []), 'invalidDay');
  assert.equal(draftIssue(draft, model, [{ ...draft, activityId: 'other' }]), 'conflict');
  assert.equal(draftIssue(draft, model, [draft], draft), '');
  assert.equal(draftIssue(draft, { ...model, confirmed: [{ activityId: 'public-museum', date: draft.date }] }, []), 'isConfirmed');
  assert.equal(draftIssue(draft, { ...model, confirmed: [{ activityId: 'other', date: draft.date }] }, []), 'confirmedDay');
});


test('the local planner supplies text for every feedback state', () => {
  const english = stayMessages.en;
  for (const [key, value] of Object.entries(english)) {
    assert.ok(typeof value === 'function' || (typeof value === 'string' && value.trim()), key);
  }
});

test('timed drafts use the published busy windows and keep old untimed drafts valid', () => {
  const activity = { ...candidate, totalMinutes: 75 };
  const busyModel = { ...model, activities: new Map([[activity.id, activity]]),
    busy: [{ date: '2028-02-12', start: 1080, end: 1200 }, { date: '2028-02-13', start: 15, end: 60 }],
  };
  const draft = { activityId: activity.id, date: '2028-02-12', party: 2 };
  assert.equal(draftIssue(draft, busyModel, []), '');
  assert.equal(draftIssue({ ...draft, time: '16:45' }, busyModel, []), '');
  assert.equal(draftIssue({ ...draft, time: '17:00' }, busyModel, []), 'timeConflict');
  assert.equal(draftIssue({ ...draft, time: '20:00' }, busyModel, []), '');
  assert.equal(draftIssue({ ...draft, time: '23:45' }, busyModel, []), 'timeConflict');
  assert.equal(draftIssue({ ...draft, time: '17:00', party: 1 }, busyModel, []), '');
  assert.equal(readLocal({ drafts: [{ ...draft, time: '17:00' }] }).drafts[0].time, '17:00');
  assert.equal(readLocal({ drafts: [{ ...draft, time: '24:01' }] }).drafts[0].time, undefined);
});
