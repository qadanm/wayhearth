import { deriveConnections, deriveEstimates, trafficKey, trafficType } from './estimates.ts';
import { checkFlight, checkTraffic, checkWeather, ProviderError, weatherLocations } from './providers.ts';
import {
  day, flightKey, hour, localDate, minute, rangeEnd, type FlightObservation, type FlightView,
  type LiveEnv, type LiveFlight, type LiveSnapshot, type LiveTrip, type Provider, type Stored,
  type TrafficObservation, type WeatherAirport, type WeatherPeriod,
} from './model.ts';

export type { ConnectionView, EstimateView, FlightView, LiveEnv, LiveSnapshot, LiveTrip, WeatherView } from './model.ts';
export { deriveConnections, deriveEstimates } from './estimates.ts';

interface ObservationRow {
  task_key: string;
  checked_at: number;
  changed_at: number;
  payload: string;
  previous: string | null;
}

async function observations(db: D1Database, keys: string[]): Promise<Map<string, Stored<unknown>>> {
  const result = new Map<string, Stored<unknown>>();
  const unique = [...new Set(keys)];
  if (!unique.length) return result;
  const reads: D1PreparedStatement[] = [];
  for (let start = 0; start < unique.length; start += 60) {
    const chunk = unique.slice(start, start + 60);
    reads.push(db.prepare(`
      SELECT t.task_key, t.checked_at, o.changed_at, o.payload,
        (SELECT payload FROM live_observations
          WHERE task_key = o.task_key AND changed_at < o.changed_at
          ORDER BY changed_at DESC LIMIT 1) AS previous
      FROM live_tasks t JOIN live_observations o ON o.task_key = t.task_key
        AND o.changed_at = (SELECT MAX(changed_at) FROM live_observations WHERE task_key = t.task_key)
      WHERE t.task_key IN (${chunk.map(() => '?').join(', ')})`).bind(...chunk));
  }
  for (const page of await db.batch<ObservationRow>(reads)) {
    for (const row of page.results) {
      result.set(row.task_key, {
        payload: JSON.parse(row.payload) as unknown, checkedAt: row.checked_at, changedAt: row.changed_at,
        previous: row.previous ? JSON.parse(row.previous) as unknown : undefined,
      });
    }
  }
  return result;
}

function flightCadence(flight: LiveFlight, now: number): number {
  const leads = Date.parse(flight.scheduledDeparture) - now;
  return leads < 6 * hour ? 15 * minute : hour;
}

function flightView(flight: LiveFlight, stored: Stored<FlightObservation> | undefined, now: number, ended: boolean): FlightView {
  if (!stored) return { status: 'scheduled', freshness: 'unavailable' };
  const stale = now - stored.checkedAt > 2 * flightCadence(flight, stored.checkedAt);
  const terminal = stored.payload.status === 'arrived'
    || (ended && ['cancelled', 'diverted'].includes(stored.payload.status));
  const previous = stored.previous?.estimatedArrival;
  return {
    ...stored.payload,
    freshness: terminal ? 'final' : stale ? 'stale' : 'current',
    source: 'FlightAware',
    checkedAt: new Date(stored.checkedAt).toISOString(),
    changedAt: new Date(stored.changedAt).toISOString(),
    previousEstimatedArrival: previous !== stored.payload.estimatedArrival ? previous : undefined,
  };
}

function weatherAirports(trip: LiveTrip): WeatherAirport[] {
  const observed = new Set(trip.flights.flatMap((leg) => [leg.origin, leg.destination]));
  const destination = trip.trip.destinationAirport;
  if (destination) observed.add(destination);
  return (Object.keys(weatherLocations) as WeatherAirport[]).filter((code) => observed.has(code));
}

function weatherPeriodApplies(period: WeatherPeriod, code: WeatherAirport, trip: LiveTrip): boolean {
  const start = Date.parse(period.start);
  const end = Date.parse(period.end);
  const startDay = localDate(start, trip.trip.timeZone);
  const endDay = localDate(end - 1, trip.trip.timeZone);
  if (code === (trip.trip.destinationAirport ?? 'PDX')
    && startDay <= trip.trip.travelEndLocalDate && endDay >= trip.trip.travelStartLocalDate) return true;
  return trip.flights.some((flight) => {
    const departure = Date.parse(flight.scheduledDeparture);
    const arrival = Date.parse(flight.scheduledArrival);
    return flight.origin === code && departure >= start && departure < end
      || flight.destination === code && arrival >= start && arrival < end;
  });
}

export async function readLiveSnapshot(db: D1Database, trip: LiveTrip, date = new Date(), enabled?: readonly Provider[]): Promise<LiveSnapshot> {
  const now = date.getTime();
  const ended = rangeEnd(now, trip);
  const routes = enabled && !enabled.includes('routes') ? [] : trip.events.flatMap((event) => {
    const route = trafficType(event, trip);
    return route ? [trafficKey(route, event, trip)] : [];
  });
  const airports = ended || (enabled && !enabled.includes('nws')) ? [] : weatherAirports(trip);
  const current = await observations(db, [...(enabled && !enabled.includes('aeroapi') ? [] : trip.flights.map(flightKey)), ...routes, ...airports.map((code) => `weather:${code}`)]);
  const flights = Object.fromEntries(trip.flights.map((flight) => [
    flight.id, flightView(flight, current.get(flightKey(flight)) as Stored<FlightObservation> | undefined, now, ended),
  ]));
  const traffic = new Map(routes.flatMap((key) => {
    const record = current.get(key) as Stored<TrafficObservation> | undefined;
    return record ? [[key, record] as const] : [];
  }));
  return {
    flights,
    estimates: deriveEstimates(trip, flights, traffic, now),
    connections: deriveConnections(trip, flights),
    weather: airports.flatMap((airportCode) => {
      const observation = current.get(`weather:${airportCode}`) as Stored<WeatherPeriod[]> | undefined;
      if (!observation || now - observation.checkedAt >= 12 * hour) return [];
      const periods = observation.payload.filter((period) => Date.parse(period.end) > now
        && weatherPeriodApplies(period, airportCode, trip)).slice(0, 4);
      return periods.length ? [{
        airportCode, checkedAt: new Date(observation.checkedAt).toISOString(),
        forecastUrl: weatherLocations[airportCode].forecastUrl, periods,
      }] : [];
    }),
  };
}

export async function readAreaForecast(db: D1Database, code: WeatherAirport, now: Date): Promise<import('./model.ts').WeatherView | null> {
  const key = `weather:${code}`;
  const stored = (await observations(db, [key])).get(key) as Stored<WeatherPeriod[]> | undefined;
  const nowMs = now.getTime();
  if (!stored || stored.checkedAt > nowMs || nowMs - stored.checkedAt >= 12 * hour) return null;
  const periods = stored.payload.filter((period) => Date.parse(period.end) > nowMs);
  return periods.length ? {
    airportCode: code, checkedAt: new Date(stored.checkedAt).toISOString(), forecastUrl: weatherLocations[code].forecastUrl, periods,
  } : null;
}

interface Budget {
  daily: number;
  monthly: number;
}

interface Job {
  key: string;
  provider: Provider;
  cadence: number;
  priority: number;
  units: number;
  budget: Budget;
  poll: () => Promise<unknown>;
}

function budget(daily?: string, monthly?: string): Budget | undefined {
  if (!daily || !monthly || !/^[1-9]\d{0,5}$/.test(daily) || !/^[1-9]\d{0,5}$/.test(monthly)) return;
  return { daily: Number(daily), monthly: Number(monthly) };
}

function forecastInHorizon(code: WeatherAirport, trip: LiveTrip, now: number): boolean {
  const nextWeek = localDate(now + 6 * day, trip.trip.timeZone);
  const today = localDate(now, trip.trip.timeZone);
  const destination = trip.trip.destinationAirport ?? 'PDX';
  if (code === destination && nextWeek >= trip.trip.travelStartLocalDate && today <= trip.trip.travelEndLocalDate) return true;
  return trip.flights.some((flight) => {
    const departure = Date.parse(flight.scheduledDeparture);
    const arrival = Date.parse(flight.scheduledArrival);
    return flight.origin === code && departure >= now - 6 * hour && departure <= now + 6 * day
      || flight.destination === code && arrival >= now - 6 * hour && arrival <= now + 6 * day;
  });
}

async function plannedJobs(env: LiveEnv, trips: readonly LiveTrip[], now: number, request: typeof fetch, enabled?: readonly Provider[]): Promise<Job[]> {
  const flightBudget = budget(env.AEROAPI_DAILY_LIMIT, env.AEROAPI_MONTHLY_LIMIT);
  const trafficBudget = budget(env.GOOGLE_ROUTES_DAILY_LIMIT, env.GOOGLE_ROUTES_MONTHLY_LIMIT);
  const weatherBudget = budget(env.NWS_DAILY_LIMIT, env.NWS_MONTHLY_LIMIT);
  const flightKeySecret = (!enabled || enabled.includes('aeroapi')) && env.AEROAPI_KEY?.trim();
  const routeKey = (!enabled || enabled.includes('routes')) && env.GOOGLE_ROUTES_CACHE_ALLOWED === '1' && env.GOOGLE_ROUTES_API_KEY?.trim();
  const userAgent = (!enabled || enabled.includes('nws')) && env.NWS_USER_AGENT?.trim();
  if (!(flightBudget && flightKeySecret) && !(trafficBudget && routeKey) && !(weatherBudget && userAgent)) return [];

  const jobs = new Map<string, Job>();
  for (const trip of trips) {
    if (rangeEnd(now, trip)) continue;
    const snapshot = await readLiveSnapshot(env.DB, trip, new Date(now), enabled);
    if (flightBudget && flightKeySecret) {
      for (const flight of trip.flights) {
        const departure = Date.parse(flight.scheduledDeparture);
        const arrival = Date.parse(flight.scheduledArrival);
        const status = snapshot.flights[flight.id];
        const laterArrival = status.estimatedArrival ? Date.parse(status.estimatedArrival) : arrival;
        const finish = Math.min(arrival + 24 * hour, Math.max(arrival, laterArrival) + 4 * hour);
        if (departure > now + 46 * hour || now > finish || status.status === 'arrived') continue;
        const key = flightKey(flight);
        jobs.set(key, {
          key, provider: 'aeroapi', cadence: flightCadence(flight, now), priority: Math.abs(departure - now),
          units: 1, budget: flightBudget, poll: () => checkFlight(flight, flightKeySecret, now, request),
        });
      }
    }
    if (trafficBudget && routeKey) {
      for (const event of trip.events) {
        const route = trafficType(event, trip);
        if (!route || snapshot.estimates[event.id]?.status === 'uncertain') continue;
        const departure = Date.parse(snapshot.estimates[event.id]?.start ?? event.start);
        if (departure < now - 30 * minute || departure > now + 2 * hour) continue;
        const key = trafficKey(route, event, trip);
        jobs.set(key, { key, provider: 'routes', cadence: 30 * minute, priority: Math.abs(departure - now) + hour,
          units: 1, budget: trafficBudget, poll: () => checkTraffic(route, departure, routeKey, now, request) });
      }
    }
    if (weatherBudget && userAgent) {
      for (const airport of weatherAirports(trip)) {
        if (!forecastInHorizon(airport, trip, now)) continue;
        const key = `weather:${airport}`;
        jobs.set(key, { key, provider: 'nws', cadence: 6 * hour, priority: 48 * hour, units: 2,
          budget: weatherBudget, poll: () => checkWeather(airport, userAgent, now, request) });
      }
    }
  }
  return [...jobs.values()].sort((a, b) => a.priority - b.priority);
}

async function reserve(db: D1Database, job: Job, now: number): Promise<string | undefined> {
  const lease = crypto.randomUUID();
  const utc = new Date(now).toISOString();
  const dailyStart = Date.parse(utc.slice(0, 10));
  const monthlyStart = Date.parse(`${utc.slice(0, 7)}-01`);
  const [,, attempt] = await db.batch([
    db.prepare('INSERT OR IGNORE INTO live_tasks (task_key, provider) VALUES (?, ?)').bind(job.key, job.provider),
    db.prepare(`
      UPDATE live_tasks SET lease_id = ?, lease_until = ?
      WHERE task_key = ? AND due_at <= ? AND lease_until <= ?
        AND COALESCE((SELECT circuit_until FROM live_provider_state WHERE provider = ?), 0) <= ?
        AND COALESCE((SELECT SUM(units) FROM live_attempts WHERE provider = ? AND started_at >= ?), 0) + ? <= ?
        AND COALESCE((SELECT SUM(units) FROM live_attempts WHERE provider = ? AND started_at >= ?), 0) + ? <= ?
      `).bind(lease, now + 3 * minute, job.key, now, now, job.provider, now,
      job.provider, dailyStart, job.units, job.budget.daily, job.provider, monthlyStart, job.units, job.budget.monthly),
    db.prepare(`
      INSERT INTO live_attempts (lease_id, provider, started_at, units)
      SELECT ?, ?, ?, ? FROM live_tasks WHERE task_key = ? AND lease_id = ?
      `).bind(lease, job.provider, now, job.units, job.key, lease),
  ]);
  if (attempt.meta.changes === 1) return lease;
}

async function finish(db: D1Database, job: Job, lease: string, now: number, payload: unknown): Promise<void> {
  const serialized = JSON.stringify(payload);
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO live_observations (task_key, changed_at, payload)
      SELECT ?, ?, ? FROM live_tasks WHERE task_key = ? AND lease_id = ?
      AND COALESCE((SELECT payload FROM live_observations WHERE task_key = ?
        ORDER BY changed_at DESC LIMIT 1), '') <> ?`).bind(job.key, now, serialized, job.key, lease, job.key, serialized),
    db.prepare(`INSERT INTO live_provider_state (provider, changed_at)
      SELECT provider, ? FROM live_tasks WHERE task_key = ? AND lease_id = ?
      ON CONFLICT (provider) DO UPDATE SET consecutive_failures = 0, circuit_until = 0,
        latest_error = NULL, changed_at = excluded.changed_at
      WHERE live_provider_state.changed_at <= excluded.changed_at AND live_provider_state.circuit_until <= excluded.changed_at`)
      .bind(now, job.key, lease),
    db.prepare(`UPDATE live_tasks SET checked_at = ?, due_at = ?, lease_id = NULL, lease_until = 0,
      failures = 0, latest_error = NULL WHERE task_key = ? AND lease_id = ?`)
      .bind(now, now + job.cadence, job.key, lease),
  ]);
}

async function fail(db: D1Database, job: Job, lease: string, now: number, error: ProviderError): Promise<void> {
  const task = await db.prepare('SELECT failures FROM live_tasks WHERE task_key = ? AND lease_id = ?')
    .bind(job.key, lease).first<{ failures: number }>();
  if (!task) return;
  const attempt = 1 + task.failures;
  const delay = Math.min(6 * hour, job.cadence * 2 ** Math.min(attempt, 8));
  const fingerprint = [...job.key].reduce((hash, character) => ((hash * 31) + character.charCodeAt(0)) >>> 0, 0);
  const jitter = (fingerprint % 13) * 9_000;
  const circuit = error.code === 'credentials' ? now + 6 * hour
    : error.code === 'rate-limited' ? Math.max(now + hour, error.retryAt ?? 0) : error.retryAt ?? 0;
  const updates = [];
  if (error.code !== 'no-match' && error.code !== 'ambiguous') {
    updates.push(db.prepare(`
      INSERT INTO live_provider_state (provider, consecutive_failures, circuit_until, latest_error, changed_at)
      SELECT provider, 1, ?, ?, ? FROM live_tasks WHERE task_key = ? AND lease_id = ?
      ON CONFLICT (provider) DO UPDATE SET consecutive_failures = live_provider_state.consecutive_failures + 1,
        circuit_until = MAX(live_provider_state.circuit_until, excluded.circuit_until,
          CASE WHEN live_provider_state.consecutive_failures >= 2 THEN excluded.changed_at + 1800000 ELSE 0 END),
        latest_error = excluded.latest_error, changed_at = excluded.changed_at
      WHERE live_provider_state.changed_at <= excluded.changed_at`).bind(circuit, error.code, now, job.key, lease));
  }
  updates.push(db.prepare(`UPDATE live_tasks SET due_at = ?, lease_id = NULL, lease_until = 0, failures = ?, latest_error = ?
    WHERE task_key = ? AND lease_id = ?`).bind(Math.max(now + delay + jitter, error.retryAt ?? 0), attempt, error.code, job.key, lease));
  await db.batch(updates);
}

export async function runLiveChecks(env: LiveEnv, trips: readonly LiveTrip[], date = new Date(), request: typeof fetch = fetch, enabled?: readonly Provider[]): Promise<void> {
  const now = date.getTime();
  const jobs = await plannedJobs(env, trips, now, request, enabled);
  let requests = 0;
  for (const job of jobs) {
    if (requests + job.units > 8) continue;
    const lease = await reserve(env.DB, job, now);
    if (!lease) continue;
    requests += job.units;
    let payload: unknown;
    try {
      payload = await job.poll();
    } catch (error) {
      await fail(env.DB, job, lease, now, error instanceof ProviderError ? error : new ProviderError('unavailable'));
      continue;
    }
    await finish(env.DB, job, lease, now, payload);
  }
}
