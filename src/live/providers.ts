import {
  day, flightIdent, hour, localDate, minute, type FlightObservation, type LiveFlight,
  type ProviderErrorCode, type TrafficObservation, type WeatherAirport, type WeatherPeriod,
} from './model.ts';

export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly retryAt?: number;

  constructor(code: ProviderErrorCode, retryAt?: number) {
    super(code);
    this.code = code;
    this.retryAt = retryAt;
  }
}

type Fetch = typeof fetch;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function isoTime(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return;
  const instant = Date.parse(value);
  if (Number.isFinite(instant)) return new Date(instant).toISOString();
}

function retryAfter(value: string | null, now: number): number | undefined {
  if (!value) return;
  const target = /^\d+$/.test(value) ? now + Number(value) * 1000 : Date.parse(value);
  if (Number.isFinite(target) && target > now) return Math.min(target, now + 31 * day);
}

async function getJson(input: URL | string, init: RequestInit, request: Fetch, now: number): Promise<unknown> {
  let response: Response;
  try {
    response = await request(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(8_000) });
  } catch {
    throw new ProviderError('unavailable');
  }
  if (!response.ok) {
    const code = response.status === 429 ? 'rate-limited'
      : response.status === 401 || response.status === 403 ? 'credentials'
      : response.status === 404 ? 'no-match' : 'unavailable';
    throw new ProviderError(code, retryAfter(response.headers.get('retry-after'), now));
  }
  try {
    return await response.json();
  } catch {
    throw new ProviderError('invalid-response');
  }
}

function iata(value: unknown): unknown {
  return record(value).code_iata;
}

export function matchAeroAPI(data: unknown, target: LiveFlight, now: number): FlightObservation {
  const response = record(data);
  if (!Array.isArray(response.flights)) throw new ProviderError('invalid-response');
  if (record(response.links).next) throw new ProviderError('ambiguous');
  const baseline = Date.parse(target.scheduledDeparture);
  const ident = flightIdent(target);
  const matches = list(response.flights).map(record).filter((flight) => {
    if (![flight.ident_iata, flight.ident, flight.ident_icao].includes(ident)) return false;
    const destination = flight.diverted === true && iata(flight.original_destination)
      ? iata(flight.original_destination) : iata(flight.destination);
    const scheduled = isoTime(flight.scheduled_out);
    if (iata(flight.origin) !== target.origin || destination !== target.destination || !scheduled) return false;
    const departure = Date.parse(scheduled);
    return Math.abs(departure - baseline) <= 3 * hour
      && localDate(departure, target.departureTimeZone) === target.departureLocalDate;
  });
  const matchingExact = matches.filter((flight) => Date.parse(String(flight.scheduled_out)) === baseline);
  const candidates = matchingExact.length ? matchingExact : matches;
  if (!candidates.length) throw new ProviderError('no-match');
  if (candidates.length !== 1) throw new ProviderError('ambiguous');
  const flight = candidates[0];
  const scheduledDeparture = isoTime(flight.scheduled_out);
  const scheduledArrival = isoTime(flight.scheduled_in);
  const estimatedDeparture = isoTime(flight.estimated_out);
  const estimatedArrival = isoTime(flight.estimated_in);
  const actual = (raw: unknown) => {
    const value = isoTime(raw);
    return value && Date.parse(value) <= now + 5 * minute && Date.parse(value) >= baseline - 4 * hour ? value : undefined;
  };
  const actualDeparture = actual(flight.actual_out);
  const actualTouchdown = actual(flight.actual_on);
  const actualArrival = actual(flight.actual_in);
  const lateDeparture = estimatedDeparture && Date.parse(estimatedDeparture) - baseline >= 15 * minute;
  const lateArrival = estimatedArrival && Date.parse(estimatedArrival) - Date.parse(target.scheduledArrival) >= 15 * minute;
  const delayed = lateDeparture || lateArrival || (typeof flight.arrival_delay === 'number' && flight.arrival_delay >= 900)
    || (typeof flight.departure_delay === 'number' && flight.departure_delay >= 900);
  let status: FlightObservation['status'] = 'scheduled';
  if (estimatedDeparture !== scheduledDeparture || estimatedArrival !== scheduledArrival) {
    if (estimatedDeparture || estimatedArrival) status = 'estimated';
  }
  if (delayed) status = 'delayed';
  if (actualDeparture || actual(flight.actual_off)) status = 'departed';
  if (actualTouchdown) status = 'landed';
  if (actualArrival) status = 'arrived';
  if (flight.cancelled === true) status = 'cancelled';
  if (flight.diverted === true) status = 'diverted';
  return { status, scheduledDeparture, scheduledArrival, estimatedDeparture, estimatedArrival,
    actualDeparture, actualTouchdown, actualArrival };
}

export async function checkFlight(target: LiveFlight, key: string, now: number, request: Fetch = fetch): Promise<FlightObservation> {
  const ident = flightIdent(target);
  if (!/^[A-Z0-9]{2,8}$/.test(ident)) throw new ProviderError('invalid-response');
  const url = new URL(`https://aeroapi.flightaware.com/aeroapi/flights/${ident}`);
  const baseline = Date.parse(target.scheduledDeparture);
  url.searchParams.set('start', new Date(baseline - 3 * hour).toISOString());
  url.searchParams.set('end', new Date(Math.min(now + 47.5 * hour, baseline + 3 * hour)).toISOString());
  url.searchParams.set('max_pages', '1');
  return matchAeroAPI(await getJson(url, { headers: { 'x-apikey': key, Accept: 'application/json' } }, request, now), target, now);
}

const routeEndpoints = {
  PDX: { latitude: 45.5231, longitude: -122.6765 },
  SEA: { latitude: 47.4437, longitude: -122.3017 },
};

export async function checkTraffic(route: 'PDX-SEA' | 'SEA-PDX', departure: number, key: string, now: number, request: Fetch = fetch): Promise<TrafficObservation> {
  const [origin, destination] = route === 'PDX-SEA' ? ['PDX', 'SEA'] as const : ['SEA', 'PDX'] as const;
  // Allow enough clock skew for the provider's future departure constraint.
  const departAt = new Date(Math.max(departure, now + minute)).toISOString();
  const headers = {
    'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'routes.duration',
  };
  const body = JSON.stringify({
    origin: { location: { latLng: routeEndpoints[origin] } },
    destination: { location: { latLng: routeEndpoints[destination] } },
    travelMode: 'DRIVE', routingPreference: 'TRAFFIC_AWARE', departureTime: departAt,
  });
  const data = record(await getJson('https://routes.googleapis.com/directions/v2:computeRoutes',
    { method: 'POST', headers, body }, request, now));
  const duration = record(list(data.routes)[0]).duration;
  if (typeof duration !== 'string' || !/^\d+(\.\d+)?s$/.test(duration)) throw new ProviderError('invalid-response');
  const minutes = Math.ceil(Number(duration.slice(0, -1)) / 60);
  if (!(minutes > 0 && minutes <= 24 * 60)) throw new ProviderError('invalid-response');
  return { minutes, departureAt: departAt };
}

export const weatherLocations: Record<WeatherAirport, { coords: string; forecastUrl: string }> = {
  PDX: { coords: '45.5887,-122.5975', forecastUrl: 'https://forecast.weather.gov/MapClick.php?lat=45.5887&lon=-122.5975' },
  SEA: { coords: '47.4502,-122.3088', forecastUrl: 'https://forecast.weather.gov/MapClick.php?lat=47.4502&lon=-122.3088' },
  LAX: { coords: '33.9425,-118.4081', forecastUrl: 'https://forecast.weather.gov/MapClick.php?lat=33.9425&lon=-118.4081' },
};

export async function checkWeather(code: WeatherAirport, userAgent: string, now: number, request: Fetch = fetch): Promise<WeatherPeriod[]> {
  const init = { headers: { Accept: 'application/geo+json', 'User-Agent': userAgent } };
  const point = await getJson(`https://api.weather.gov/points/${weatherLocations[code].coords}`, init, request, now);
  const endpoint = record(record(point).properties).forecast;
  if (typeof endpoint !== 'string' || !/^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]{3}\/\d+,\d+\/forecast$/.test(endpoint)) {
    throw new ProviderError('invalid-response');
  }
  const data = await getJson(endpoint, init, request, now);
  const periods = list(record(record(data).properties).periods).flatMap((raw): WeatherPeriod[] => {
    const period = record(raw);
    const start = isoTime(period.startTime);
    const end = isoTime(period.endTime);
    const temperature = period.temperature;
    const unit = period.temperatureUnit;
    const probability = record(period.probabilityOfPrecipitation).value;
    if (!(start && end) || Date.parse(end) <= now || Date.parse(start) >= now + 7 * day
      || end <= start || typeof temperature !== 'number' || !Number.isFinite(temperature) || (unit !== 'F' && unit !== 'C')) return [];
    return [{
      start, end, temperature, unit,
      precipitationProbability: typeof probability === 'number' && probability >= 0 && probability <= 100 ? probability : undefined,
    }];
  }).slice(0, 15);
  if (!periods.length) throw new ProviderError('no-match');
  return periods;
}
