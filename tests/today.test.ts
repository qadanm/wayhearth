import assert from 'node:assert/strict';
import { test } from 'node:test';
import { projectActivities, validateCatalogObservation } from '../src/stay/catalog/index.ts';
import type { ActivityView } from '../src/stay/catalog/types.ts';
import type { PublicStayPlan } from '../src/stay/model.ts';
import { projectToday } from '../src/stay/today.ts';

const today = '2026-12-17';
const night = new Date(`${today}T18:00:00Z`);
const inventory = projectActivities({ locale: 'en', today, startDate: today, endDate: '2026-12-20' });
const outdoors = inventory.find(({ id }) => id === 'clutters')!;
const indoors = inventory.find(({ id }) => id === 'jurassic-tech')!;
const shortVisit: ActivityView = { ...indoors, totalDuration: [50, 70], duration: [30, 50], todayHours: { start: 540, end: 1020 } };
const base = { phase: 'local', today, now: night, timeZone: 'America/Los_Angeles', inventory: [outdoors, shortVisit], confirmed: [] } as const;

function planned(id: string, start: string, end: string | null, planStatus: PublicStayPlan['planStatus'] = 'confirmed'): PublicStayPlan {
  return {
    id, start, end, date: start.slice(0, 10), allDay: !start.includes('T'), kind: 'milestone', title: id,
    confidence: 'confirmed', planStatus,
    calendar: { createdAt: night.toISOString(), updatedAt: night.toISOString(), sequence: 0, transparent: false, canceled: false },
  };
}

test('Today surfaces the next timed commitment and excludes elapsed, cancelled and completed plans', () => {
  const elapsed = planned('past', `${today}T16:00:00.000Z`, `${today}T17:00:00.000Z`);
  const next = planned('next', `${today}T19:45:00.000Z`, null);
  const guide = projectToday({ ...base, inventory: [shortVisit], confirmed: [elapsed,
    planned('cancelled', `${today}T18:15:00.000Z`, null, 'cancelled'),
    planned('completed', `${today}T18:20:00.000Z`, null, 'completed'), next],
  });
  assert.equal(guide.commitment?.item.id, next.id);
  assert.equal(guide.commitment?.started, false);
  assert.equal(guide.ideas[0]?.activity.id, shortVisit.id);
  assert.deepEqual(projectToday({ ...base, inventory: [shortVisit], confirmed: [{ ...next, activityId: shortVisit.id }] }).ideas, []);

  const tooSoon = planned('soon', `${today}T19:00:00.000Z`, null);
  assert.deepEqual(projectToday({ ...base, confirmed: [tooSoon] }).ideas, []);
  const inProgress = projectToday({ ...base, confirmed: [next], now: new Date(`${today}T20:00:00Z`) });
  assert.equal(inProgress.commitment?.started, true);
  assert.deepEqual(inProgress.ideas, []);
  const multiDay = planned('multi-day', '2026-12-16', '2026-12-18');
  assert.equal(projectToday({ ...base, confirmed: [multiDay] }).commitment?.item.id, multiDay.id);
  assert.deepEqual(projectToday({ ...base, confirmed: [multiDay] }).ideas, []);
});

test('Today qualifies stale hours, checks availability and only uses fresh overlapping weather', () => {
  const outdoorVisit: ActivityView = { ...outdoors, category: 'adventure', solo: true, todayHours: shortVisit.todayHours,
    price: { ...outdoors.price, admission: 0, status: 'published' } };
  const insideVisit: ActivityView = { ...shortVisit, solo: false };
  const input = { ...base, inventory: [outdoorVisit, insideVisit], availability: 'available' as const };
  const weather = { airportCode: 'LAX' as const, checkedAt: `${today}T17:00:00Z`, forecastUrl: 'https://www.weather.gov/',
    periods: [{ start: `${today}T16:00:00Z`, end: `${today}T21:00:00Z`, temperature: 60, unit: 'F' as const, precipitationProbability: 55 }] };
  assert.equal(projectToday({ ...input, weather }).ideas[0]?.activity.id, insideVisit.id);
  assert.ok(projectToday({ ...input, weather }).forecast);
  const stale = projectToday({ ...input, weather: { ...weather, checkedAt: `${today}T06:00:00Z` } });
  assert.equal(stale.ideas[0]?.activity.id, outdoorVisit.id);
  assert.equal(stale.forecast, null);
  const tomorrowRain = { ...weather, periods: [{ ...weather.periods[0], start: '2026-12-18T16:00:00Z', end: '2026-12-18T21:00:00Z' }] };
  assert.equal(projectToday({ ...input, weather: tomorrowRain }).forecast, null);
  assert.deepEqual(projectToday({ ...input, weather, availability: 'unavailable' }).ideas.map(({ activity }) => activity.id), [outdoorVisit.id]);
  assert.deepEqual(projectToday({ ...input, weather, availability: 'after-work' }).ideas.map(({ activity }) => activity.id), [outdoorVisit.id]);
  assert.deepEqual(projectToday({ ...input, maxAdmission: 0 }).ideas.map(({ activity }) => activity.id), [outdoorVisit.id]);
  assert.equal(projectToday({ ...input, inventory: [{ ...insideVisit, hoursCheckedOn: '2026-10-01' }] }).ideas[0]?.evidence, 'check');
});

test('A later idea has a specific date and never becomes a calendar commitment', () => {
  const future = { ...outdoors, solo: true, dates: ['2026-12-18', '2026-12-19'] };
  const guide = projectToday({ ...base, inventory: [future] });
  assert.equal(guide.laterDate, '2026-12-18');
  assert.equal(guide.ideas[0]?.evidence, 'check');
  assert.equal(guide.commitment, null);
  assert.deepEqual(projectToday({ ...base, phase: 'departure', inventory: [future] }).ideas, []);
  const requiresHost = { ...future, solo: false, afterWorkDates: ['2026-12-18', '2026-12-19'] };
  assert.deepEqual(projectToday({ ...base, inventory: [requiresHost] }).ideas, []);
  assert.equal(projectToday({ ...base, phase: 'return' }).laterDate, '2026-12-18');
  assert.equal(projectToday({ ...base, phase: 'return', returnReported: true }).laterDate, null);
});

test('Catalog applies date exceptions before weekday hours and text-only observations cannot reverify old clocks', () => {
  const context = { locale: 'en', today: '2026-12-19', startDate: '2026-12-19', endDate: '2026-12-19' } as const;
  const baseline = projectActivities(context).find(({ id }) => id === 'jurassic-tech');
  assert.deepEqual(baseline?.todayHours, { start: 720, end: 1080 });
  const observation = {
    id: 'jurassic-tech', checkedOn: context.today, sources: ['https://www.mjt.org/vistinfo/hours.html'],
    hours: { en: 'Check special hours.' },
  };
  const textOnly = projectActivities({ ...context, observations: [validateCatalogObservation(observation)] }).find(({ id }) => id === observation.id);
  assert.equal(textOnly?.todayHours, null);
  const dateMinutes = { '2026-12-19': [600, 840] };
  const structured = projectActivities({ ...context, observations: [validateCatalogObservation({ ...observation, dateMinutes })] }).find(({ id }) => id === observation.id);
  assert.deepEqual(structured?.todayHours, { start: 600, end: 840 });
  assert.throws(() => validateCatalogObservation({ ...observation, dateMinutes: { '2026-12-19': [840, 600] } }), /Opening time/);
});
