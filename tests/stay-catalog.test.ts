import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogIds, lookupActivity, projectActivities, recommendActivities, validateCatalog, validateCatalogObservation } from '../src/stay/catalog/index.ts';
import type { CatalogContext } from '../src/stay/catalog/index.ts';

function context(overrides: Partial<CatalogContext> = {}): CatalogContext {
  return {
    locale: 'en', today: '2027-01-07', startDate: '2026-12-24', endDate: '2027-01-18',
    guestAgeBand: '18–20', interests: ['cars', 'engineering', 'adventure', 'budget'],
    away: [{ start: '2026-12-28', end: '2027-01-06' }],
    blockedDates: ['2026-12-24', '2027-01-18'], ...overrides,
  };
}

test('catalog contains all 44 activities and public venue references', () => {
  assert.equal(catalogIds.size, 44);
  for (const id of catalogIds) {
    const item = lookupActivity(id)!;
    assert.ok(item.title.en && item.pitch.en && item.hours.en && item.checks.en);
    for (const label of [item.title, item.pitch, item.hours, item.checks, item.priceNote, item.area]) {
    }
    assert.ok(item.sources.length > 0, id);
    for (const source of item.sources) {
      const url = new URL(source);
      assert.equal(url.protocol, 'https:', id);
      assert.equal(url.username, '', id);
      assert.equal(url.password, '', id);
    }
  }
});

test('dated meet pricing counts both admissions and shared parking', () => {
  const inventory = projectActivities(context());
  const longBeach = inventory.find(({ id }) => id === 'long-beach-swap')!;
  const pomona = inventory.find(({ id }) => id === 'pomona-swap')!;
  assert.deepEqual(longBeach.dates, ['2027-01-10']);
  assert.deepEqual(pomona.dates, ['2027-01-17']);
  assert.equal(longBeach.price.totalForTwo, 30);
  assert.equal(pomona.price.totalForTwo, 51);
  assert.equal(longBeach.price.sharedParking, 0);
  assert.equal(pomona.price.sharedParking, 21);
  assert.deepEqual(recommendActivities(inventory, '2027-01-10').slice(0, 1).map(({ id }) => id), ['long-beach-swap']);
  assert.deepEqual(recommendActivities(inventory, '2027-01-17').slice(0, 1).map(({ id }) => id), ['pomona-swap']);
  assert.equal(projectActivities(context({ today: '2027-01-11' })).some(({ id }) => id === 'long-beach-swap'), false);
  assert.equal(recommendActivities(inventory, '2027-01-11').some(({ id }) => id === 'long-beach-swap'), false);
});

test('outings honor travel blackout, holiday closures, venue weekday and feasible daylight', () => {
  const inventory = projectActivities(context({ today: '2026-12-23' }));
  for (const item of inventory) {
    assert.ok(item.dates.every((date) => date !== '2026-12-24' && date !== '2027-01-18' &&
      (date < '2026-12-28' || date > '2027-01-06')), item.id);
  }
  const flightPath = inventory.find(({ id }) => id === 'flight-path')!;
  assert.ok(!flightPath.dates.includes('2026-12-25') && !flightPath.dates.includes('2027-01-15'));
  assert.ok(!flightPath.dates.includes('2027-01-11') && flightPath.dates.includes('2027-01-10'));
  const today = projectActivities(context({ nowMinute: 18 * 60 })).find(({ id }) => id === 'clutters')!;
  assert.ok(!today.dates.includes('2027-01-07') && today.dates.includes('2027-01-08'));
  assert.deepEqual(projectActivities(context({ region: 'none' })), []);
});

test('regional flight idea stays tentative, excludes Saturday and leaves remote outings browse-only', () => {
  const inventory = projectActivities(context({
    hostAvailability: [{ date: '2027-01-08', status: 'after-work' }, { date: '2027-01-15', status: 'available' }],
  }));
  const excursion = inventory.find(({ id }) => id === 'el-centro')!;
  assert.equal(excursion.status, 'tentative');
  assert.equal(excursion.price.admission, null);
  assert.equal(excursion.price.totalForTwo, null);
  assert.deepEqual(excursion.dates, ['2027-01-10', '2027-01-15', '2027-01-17']);
  assert.match(excursion.hours, /7:30–8:30/);
  assert.deepEqual(inventory.find(({ id }) => id === 'pioneers')?.dates, []);
  assert.equal(recommendActivities(inventory, '2027-01-10').some(({ id }) => id === 'el-centro'), false);
  const winterEnds = projectActivities(context({ today: '2027-03-13', startDate: '2027-03-13', endDate: '2027-03-15' }));
  assert.deepEqual(winterEnds.find(({ id }) => id === 'el-centro')?.dates, []);
});

test('unknown or conditional costs stay honest and age discounts require a known eligible band', () => {
  const youth = projectActivities(context());
  const match = (id: string) => youth.find((item) => item.id === id);
  assert.equal(match('honda-collection')?.price.admission, null);
  assert.equal(match('petersen')?.price.admission, 23);
  assert.equal(match('hangar18')?.price.admission, null);
  assert.equal(match('south-oc-cars')?.price.admission, null);
  assert.equal(match('jurassic-tech')?.price.totalForTwo, 27);
  assert.equal(match('k1-torrance')?.price.totalForTwo, 79);
  assert.equal(projectActivities(context({ guestAgeBand: 'adult' })).find(({ id }) => id === 'jurassic-tech')?.price.totalForTwo, 30);
  const free = projectActivities(context({ maxAdmission: 0 }));
  assert.ok(free.some(({ id }) => id === 'madrona'));
  assert.ok(free.every(({ price }) => price.admission === 0 && price.status === 'published'));
  assert.ok(projectActivities(context({ guestAgeBand: '13–17' })).some(({ id }) => id === 'porsche-sim'));
  const futureRestriction = validateCatalogObservation({ id: 'round1', checkedOn: '2027-01-07',
    sources: ['https://www.round1usa.com/house-rules'], minimumAge: 21 });
  assert.ok(!projectActivities(context({ observations: [futureRestriction] })).some(({ id }) => id === 'round1'));
  assert.ok(projectActivities(context({ observations: [futureRestriction], guestAgeBand: '21+' })).some(({ id }) => id === 'round1'));
});

test('solo, together, low-effort and interest ranking compose without assuming a host schedule', () => {
  const hostAvailability: CatalogContext['hostAvailability'] = [
    { date: '2027-01-07', status: 'unavailable' }, { date: '2027-01-08', status: 'after-work' },
  ];
  const together = projectActivities(context({ preferredParty: 'together', hostAvailability }));
  assert.ok(together.every(({ dates }) => !dates.includes('2027-01-07')));
  assert.ok(together.filter(({ dates }) => dates.includes('2027-01-08')).every(({ evening }) => evening));
  assert.ok(together.find(({ id }) => id === 'neon-arcade')?.afterWorkDates.includes('2027-01-08'));
  const active = projectActivities(context({ interests: ['nature', 'art', 'walk'], preferredParty: 'solo', lowEffortDates: ['2027-01-07'], rejectedIds: ['clutters'] }));
  assert.ok(active.every(({ solo }) => solo));
  assert.ok(active.every(({ id }) => id !== 'clutters'));
  assert.ok(active.filter(({ dates }) => dates.includes('2027-01-07')).every(({ totalDuration }) => totalDuration[0] <= 120));
  const diverse = recommendActivities(projectActivities(context()), '2027-01-10');
  assert.equal(new Set(diverse.map(({ category }) => category)).size, diverse.length);
});

test('step-free filters have explicit venue evidence and leave unverified venues unknown', () => {
  const inventory = projectActivities(context());
  assert.deepEqual(inventory.filter(({ accessible }) => accessible).map(({ id }) => id).sort(), ['cabrillo', 'petersen']);
  assert.ok(inventory.filter(({ accessible }) => accessible).every(({ sources }) =>
    sources.some((source) => source.includes('accessibility') || source.includes('petersen.org/pages/tickets'))));
  assert.equal(inventory.find(({ id }) => id === 'old-zoo')?.accessible, null);
});

test('private source update validates sources, filters closures and retains distinct age and cost data', () => {
  const source = 'https://www.longbeachhiposwapmeet.com/about';
  const close = validateCatalogObservation({ id: 'long-beach-swap', checkedOn: '2027-01-08', sources: [source], closedDates: ['2027-01-10'] });
  assert.ok(!projectActivities(context({ today: '2027-01-08', observations: [close] })).some(({ id }) => id === 'long-beach-swap'));
  const reopen = validateCatalogObservation({ id: 'long-beach-swap', checkedOn: '2027-01-09', sources: [source], reopenedDates: ['2027-01-10'] });
  const item = projectActivities(context({ today: '2027-01-09', observations: [close, reopen] })).find(({ id }) => id === 'long-beach-swap')!;
  assert.equal(item.price.totalForTwo, 30);
  assert.equal(item.checkedOn, '2027-01-09');
  assert.equal(item.priceCheckedOn, '2026-12-16');
  assert.equal(item.hoursCheckedOn, '2026-12-16');
  const update = { id: 'long-beach-swap', checkedOn: '2027-01-08', sources: [source] };
  assert.throws(() => validateCatalog([{ ...update, sources: ['https://www.longbeachhiposwapmeet.com@evil.example'] }]), /approved public/);
  assert.throws(() => validateCatalog([{ ...update, sources: [source + '?secret=sensitive'] }]), /approved public/);
  assert.throws(() => validateCatalog([{ ...update, hours: { en: 'Call ahead\u202e' } }]), /plain public copy/);
  assert.throws(() => validateCatalog([{ ...update, publishedDates: ['2027-01-10'], closedDates: ['2027-01-10'] }]), /both published and closed/);
  assert.throws(() => validateCatalog([{ ...update, price: { status: 'published', admission: null, extrasPerPerson: null, sharedParking: null } }]), /matching price status/);
});
