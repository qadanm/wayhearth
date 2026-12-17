import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { URL as NodeURL } from 'node:url';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { deriveConnections, deriveEstimates, readLiveSnapshot, runLiveChecks } from '../src/live/index.ts';
import { flightKey, hour, minute, type FlightView, type LiveFlight, type LiveTrip } from '../src/live/model.ts';
import { checkTraffic, checkWeather, matchAeroAPI, ProviderError } from '../src/live/providers.ts';

const base = {
  id: 'mock-transpacific',
  flightNumber: 'ZZ 901',
  origin: 'HND',
  destination: 'SFO',
  scheduledDeparture: '2030-02-10T19:00:00+09:00',
  scheduledArrival: '2030-02-10T11:00:00-08:00',
  departureTimeZone: 'Asia/Tokyo',
  departureLocalDate: '2030-02-10',
} satisfies LiveFlight;
const connector = {
  id: 'mock-connector',
  flightNumber: 'ZZ 802',
  origin: 'SFO',
  destination: 'SEA',
  scheduledDeparture: '2030-02-10T13:15:00-08:00',
  scheduledArrival: '2030-02-10T15:30:00-08:00',
  departureTimeZone: 'America/Los_Angeles',
  departureLocalDate: '2030-02-10',
} satisfies LiveFlight;

const trip: LiveTrip = {
  trip: { id: 'mock-trip', timeZone: 'America/Los_Angeles', travelStartLocalDate: '2030-02-10',
    travelEndLocalDate: '2030-02-12', expectedHomeReturnLocalDate: '2030-02-13' },
  flights: [base, connector],
  flightGroups: [{ id: 'mock-group', flightIds: [base.id, connector.id] }],
  events: [
    { id: 'host-leaves', kind: 'ground', confidence: 'planned', start: '2030-02-10T09:00:00-08:00',
      end: '2030-02-10T13:00:00-08:00', location: 'Portland to Seattle-Tacoma International Airport', fallbackDrivingMinutes: 240 },
    { id: 'car-pickup', kind: 'pickup', confidence: 'estimate', start: '2030-02-10T16:00:00-08:00', end: '2030-02-10T16:45:00-08:00',
      estimateWindowMinutesAfterArrival: [30, 75], dependsOn: [connector.id] },
    { id: 'onward-drive', kind: 'ground', confidence: 'estimate', start: '2030-02-10T16:45:00-08:00',
      end: '2030-02-10T20:45:00-08:00', fallbackDrivingMinutes: 240, dependsOn: ['car-pickup'] },
  ],
};

function aeroFixture(leg: LiveFlight, extra: Record<string, unknown> = {}) {
  return { ident_iata: leg.flightNumber.replace(/ /g, ''), origin: { code_iata: leg.origin },
    destination: { code_iata: leg.destination },
    scheduled_out: new Date(leg.scheduledDeparture).toISOString(),
    scheduled_in: new Date(leg.scheduledArrival).toISOString(), ...extra };
}

async function withD1(run: (db: D1Database) => Promise<void>): Promise<void> {
  const mf = new Miniflare(convertV4MiniflareOptions({
    modules: true, script: 'export default { fetch: () => new Response(null) }', d1Databases: ['DB'],
  }));
  try {
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    const migration = await readFile(new NodeURL('../migrations/0002_live_monitoring.sql', import.meta.url), 'utf8');
    await db.batch(migration.split(';').map((statement) => statement.trim()).filter(Boolean).map((statement) => db.prepare(statement)));
    await run(db);
  } finally {
    await mf.dispose();
  }
}

test('matches a date-line crossing using operating ident, local departure date and airport pair', () => {
  const match = aeroFixture(base, { estimated_in: '2030-02-10T19:40:00Z' });
  const nextDay = aeroFixture(base, { scheduled_out: '2030-02-11T10:00:00Z' });
  const differentAirport = aeroFixture(base, { origin: { code_iata: 'NRT' } });
  const scheduledArrival = Date.parse(base.scheduledArrival);
  assert.equal(scheduledArrival - Date.parse(base.scheduledDeparture), 9 * hour);
  const records = { flights: [differentAirport, nextDay, match] };
  const observed = matchAeroAPI(records, { ...base, flightNumber: 'MM402', operatingFlightNumber: 'ZZ901' }, scheduledArrival - hour);
  assert.equal(observed.status, 'delayed');
  assert.equal(observed.estimatedArrival, '2030-02-10T19:40:00.000Z');
  assert.throws(() => matchAeroAPI({ flights: [match, match] }, base, scheduledArrival),
    { name: 'Error', message: 'ambiguous' });
  assert.throws(() => matchAeroAPI({ ...records, links: { next: '/page-two' } }, base, scheduledArrival),
    { name: 'Error', message: 'ambiguous' });
  assert.throws(() => matchAeroAPI({ flights: [differentAirport] }, base, scheduledArrival),
    { name: 'Error', message: 'no-match' });
});

test('keeps touchdown, gate arrival, cancellation and diversion distinct', () => {
  const now = Date.parse('2030-02-10T21:00:00Z');
  const withTouchdown = matchAeroAPI({ flights: [aeroFixture(base, { actual_on: '2030-02-10T19:40:00Z' })] }, base, now);
  assert.equal(withTouchdown.status, 'landed');
  assert.equal(withTouchdown.actualArrival, undefined);
  const futureActual = matchAeroAPI({ flights: [aeroFixture(base, { actual_in: '2030-02-10T22:10:00Z' })] }, base, now);
  assert.equal(futureActual.actualArrival, undefined);
  const diverted = aeroFixture(base, { diverted: true, destination: { code_iata: 'SJC' }, original_destination: { code_iata: 'SFO' } });
  assert.equal(matchAeroAPI({ flights: [diverted] }, base, now).status, 'diverted');
  assert.equal(matchAeroAPI({ flights: [aeroFixture(base, { cancelled: true })] }, base, now).status, 'cancelled');
});

test('delays propagate through pickup and drive ranges while plans and manual milestones retain their times', () => {
  const flight: FlightView = { status: 'delayed', freshness: 'current', estimatedArrival: '2030-02-11T00:30:00Z' };
  const sources = { [connector.id]: flight };
  const now = Date.parse('2030-02-10T22:00:00Z');
  const estimates = deriveEstimates(trip, sources, new Map(), now);
  assert.equal(estimates['host-leaves'], undefined);
  assert.equal(estimates['car-pickup'].start, '2030-02-11T01:00:00.000Z');
  assert.equal(estimates['car-pickup'].end, '2030-02-11T01:45:00.000Z');
  assert.equal(estimates['onward-drive'].arrivalEarliest, '2030-02-11T05:00:00.000Z');
  assert.equal(estimates['onward-drive'].arrivalLatest, '2030-02-11T05:45:00.000Z');
  assert.equal(estimates['onward-drive'].drivingMinutes, 240);
  assert.deepEqual(estimates['onward-drive'].dependencyIds, ['car-pickup', connector.id]);
  const canceled = { [connector.id]: { ...flight, status: 'cancelled' as const } };
  const disrupted = deriveEstimates(trip, canceled, new Map(), now);
  assert.equal(disrupted['car-pickup'].status, 'uncertain');
  assert.equal(disrupted['onward-drive'].arrivalLatest, undefined);
  const manuallyConfirmed = {
    ...trip, events: trip.events.map((event) => event.id === 'car-pickup'
      ? { ...event, confidence: 'confirmed', start: '2030-02-11T01:30:00Z', end: null } : event),
  };
  const manual = deriveEstimates(manuallyConfirmed, canceled, new Map(), now);
  assert.equal(manual['car-pickup'], undefined);
  assert.equal(manual['onward-drive'].source, 'manual');
  assert.equal(manual['onward-drive'].arrivalLatest, '2030-02-11T05:30:00.000Z');
});

test('uses gate ETA to flag a tight connection and shifts late ground travel without a promised train', () => {
  const arrive: FlightView = { status: 'delayed', freshness: 'current', estimatedArrival: '2030-02-10T20:45:00Z' };
  const next: FlightView = { status: 'delayed', freshness: 'current', estimatedArrival: '2030-02-11T00:30:00Z' };
  const views = { [base.id]: arrive, [connector.id]: next };
  assert.equal(deriveConnections(trip, views)['mock-group'][0].minutes, 30);
  assert.equal(deriveConnections(trip, views)['mock-group'][0].state, 'tight');
  assert.equal(deriveConnections(trip, { [base.id]: { ...arrive, freshness: 'stale' } })['mock-group'][0].state, 'uncertain');
  const withTransit: LiveTrip = {
    ...trip, events: [...trip.events, { id: 'sea-late-ride', kind: 'ground', confidence: 'estimate',
      start: '2030-02-10T15:35:00-08:00', end: '2030-02-10T16:45:00-08:00' }],
  };
  const ground = deriveEstimates(withTransit, views, new Map(), Date.parse(base.scheduledDeparture))['sea-late-ride'];
  assert.equal(ground.start, '2030-02-11T00:35:00.000Z');
  assert.equal(ground.risk, 'late-transit');
});

test('Google route requests carry only public endpoints and header credentials', async () => {
  let called = false;
  const request: typeof fetch = async (input, init) => {
    called = true;
    assert.equal(String(input), 'https://routes.googleapis.com/directions/v2:computeRoutes');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('x-goog-api-key'), 'test-key');
    assert.equal(headers.get('x-goog-fieldmask'), 'routes.duration');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.routingPreference, 'TRAFFIC_AWARE');
    assert.deepEqual(Object.keys(body.origin.location.latLng).sort(), ['latitude', 'longitude']);
    return Response.json({ routes: [{ duration: '14521.9s' }] });
  };
  const now = Date.parse('2030-02-10T20:45:00Z');
  const result = await checkTraffic('SEA-PDX', now + minute, 'test-key', now, request);
  assert.equal(called, true);
  assert.equal(result.minutes, 243);
});

test('NWS resolves a safe grid URL, obeys the forecast horizon and transmits configured contact only to NWS', async () => {
  const now = Date.parse('2030-02-10T20:45:00Z');
  let calls = 0;
  const request: typeof fetch = async (input, init) => {
    assert.equal(new Headers(init?.headers).get('user-agent'), 'test-contact');
    assert.equal(new URL(String(input)).origin, 'https://api.weather.gov');
    calls++;
    if (calls === 1) return Response.json({ properties: { forecast: 'https://api.weather.gov/gridpoints/SEW/42,91/forecast' } });
    return Response.json({ properties: { periods: [
      { startTime: '2030-02-10T19:00:00Z', endTime: '2030-02-11T07:00:00Z', temperature: 42, temperatureUnit: 'F',
        probabilityOfPrecipitation: { value: 30 } },
      { startTime: '2030-02-21T19:00:00Z', endTime: '2030-02-22T07:00:00Z', temperature: 48, temperatureUnit: 'F' },
    ] } });
  };
  const periods = await checkWeather('SEA', 'test-contact', now, request);
  assert.equal(calls, 2);
  assert.equal(periods.length, 1);
  assert.equal(periods[0].precipitationProbability, 30);
  await assert.rejects(checkWeather('SEA', 'test-contact', now,
    async () => Response.json({ properties: { forecast: 'https://example.com/gridpoints/SEW/42,91/forecast' } })),
    (error) => error instanceof ProviderError && error.code === 'invalid-response');
});

test('D1 Scheduler deduplicates overlapping runs, enforces daily and monthly caps, and stops after the trip', async () => {
  await withD1(async (DB) => {
    const now = new Date('2030-02-10T07:00:00Z');
    let calls = 0;
    const request: typeof fetch = async (input, init) => {
      calls++;
      const url = new URL(String(input));
      assert.equal(url.searchParams.get('max_pages'), '1');
      assert.equal(url.searchParams.has('api_key'), false);
      assert.equal(new Headers(init?.headers).get('x-apikey'), 'test-secret');
      return Response.json({ flights: [aeroFixture(base, { estimated_in: '2030-02-10T19:40:00Z' })] });
    };
    await runLiveChecks({ DB, AEROAPI_KEY: 'test-secret' }, [trip], now, request);
    assert.equal(calls, 0);
    const env = { DB, AEROAPI_KEY: 'test-secret', AEROAPI_DAILY_LIMIT: '1', AEROAPI_MONTHLY_LIMIT: '1' };
    await Promise.all([runLiveChecks(env, [trip, trip], now, request), runLiveChecks(env, [trip], now, request)]);
    assert.equal(calls, 1);
    const snapshot = await readLiveSnapshot(DB, trip, now);
    assert.equal(snapshot.flights[base.id].estimatedArrival, '2030-02-10T19:40:00.000Z');
    assert.equal(snapshot.flights[connector.id].freshness, 'unavailable');
    await runLiveChecks(env, [trip], new Date(now.getTime() + hour), request);
    assert.equal(calls, 1);
    const laterTrip = { ...trip, trip: { ...trip.trip, travelEndLocalDate: '2030-02-15' },
      flights: [{ ...base, departureLocalDate: '2030-02-11', scheduledDeparture: '2030-02-11T19:00:00+09:00',
        scheduledArrival: '2030-02-11T11:00:00-08:00' }] };
    await runLiveChecks(env, [laterTrip], new Date(now.getTime() + 24 * hour), request);
    assert.equal(calls, 1);
    await runLiveChecks({ ...env, AEROAPI_DAILY_LIMIT: '100', AEROAPI_MONTHLY_LIMIT: '100' },
      [trip], new Date('2030-02-20T21:00:00Z'), request);
    assert.equal(calls, 1);
  });
});

test('D1 preserves last success and prior change across unchanged data, and honors provider Retry-After', async () => {
  await withD1(async (DB) => {
    const start = Date.parse('2030-02-10T07:00:00Z');
    const shortTrip = { ...trip, flights: [base] };
    const env = { DB, AEROAPI_KEY: 'test-secret', AEROAPI_DAILY_LIMIT: '20', AEROAPI_MONTHLY_LIMIT: '40' };
    let calls = 0;
    const request: typeof fetch = async () => {
      calls++;
      if (calls === 4) return new Response(null, { status: 429, headers: { 'retry-after': '7200' } });
      const estimate = calls === 1 ? '2030-02-10T19:15:00Z' : '2030-02-10T19:40:00Z';
      return Response.json({ flights: [aeroFixture(base, { estimated_in: estimate })] });
    };
    for (const offset of [0, 15, 30, 45, 75]) await runLiveChecks(env, [shortTrip], new Date(start + offset * minute), request);
    assert.equal(calls, 4);
    const status = (await readLiveSnapshot(DB, shortTrip, new Date(start + 75 * minute))).flights[base.id];
    assert.equal(status.freshness, 'stale');
    assert.equal(status.checkedAt, '2030-02-10T07:30:00.000Z');
    assert.equal(status.changedAt, '2030-02-10T07:15:00.000Z');
    assert.equal(status.previousEstimatedArrival, '2030-02-10T19:15:00.000Z');
    const task = await DB.prepare('SELECT latest_error, due_at FROM live_tasks WHERE task_key = ?').bind(flightKey(base))
      .first<{ latest_error: string; due_at: number }>();
    assert.equal(task?.latest_error, 'rate-limited');
    assert.equal(task?.due_at, start + 165 * minute);
    await runLiveChecks(env, [shortTrip], new Date(start + 165 * minute), request);
    assert.equal(calls, 5);
  });
});

test('D1 backs off transient 5xx failures while retaining the scheduled baseline', async () => {
  await withD1(async (DB) => {
    const start = Date.parse('2030-02-10T07:00:00Z');
    const shortTrip = { ...trip, flights: [base] };
    const env = { DB, AEROAPI_KEY: 'test-secret', AEROAPI_DAILY_LIMIT: '15', AEROAPI_MONTHLY_LIMIT: '40' };
    let calls = 0;
    const request: typeof fetch = async () => {
      calls++;
      return calls < 3 ? new Response(null, { status: 503 }) : Response.json({ flights: [aeroFixture(base)] });
    };
    await runLiveChecks(env, [shortTrip], new Date(start), request);
    await runLiveChecks(env, [shortTrip], new Date(start + 15 * minute), request);
    assert.equal(calls, 1);
    const pending = (await readLiveSnapshot(DB, shortTrip, new Date(start + 15 * minute))).flights[base.id];
    assert.deepEqual(pending, { status: 'scheduled', freshness: 'unavailable' });
    await runLiveChecks(env, [shortTrip], new Date(start + 45 * minute), request);
    await runLiveChecks(env, [shortTrip], new Date(start + 90 * minute), request);
    assert.equal(calls, 2);
    await runLiveChecks(env, [shortTrip], new Date(start + 120 * minute), request);
    assert.equal(calls, 3);
    const recovered = (await readLiveSnapshot(DB, shortTrip, new Date(start + 120 * minute))).flights[base.id];
    assert.equal(recovered.freshness, 'current');
    assert.equal(recovered.status, 'scheduled');
  });
});
