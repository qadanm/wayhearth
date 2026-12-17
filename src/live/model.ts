export interface LiveFlight {
  id: string;
  flightNumber: string;
  operatingFlightNumber?: string;
  origin: string;
  destination: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  departureTimeZone: string;
  departureLocalDate: string;
}

export interface LiveEvent {
  id: string;
  kind: string;
  start: string;
  end: string | null;
  confidence: string;
  confirmedAt?: string;
  canceled?: boolean;
  allDay?: boolean;
  location?: string;
  dependsOn?: readonly string[];
  estimateWindowMinutesAfterArrival?: readonly [number, number];
  estimateDriveMinutes?: number;
  fallbackDrivingMinutes?: number;
  trafficRoute?: 'PDX-SEA' | 'SEA-PDX';
}

export interface LiveTrip {
  trip: {
    id: string;
    timeZone: string;
    travelStartLocalDate: string;
    travelEndLocalDate: string;
    expectedHomeReturnLocalDate?: string;
    destinationAirport?: string;
  };
  flights: readonly LiveFlight[];
  events: readonly LiveEvent[];
  flightGroups: readonly { id: string; flightIds: readonly string[] }[];
}

export type FlightStatus = 'scheduled' | 'estimated' | 'delayed' | 'departed' | 'landed'
  | 'arrived' | 'cancelled' | 'diverted' | 'unknown';

export interface FlightObservation {
  status: FlightStatus;
  scheduledDeparture?: string;
  scheduledArrival?: string;
  estimatedDeparture?: string;
  estimatedArrival?: string;
  actualDeparture?: string;
  actualTouchdown?: string;
  actualArrival?: string;
}

export interface FlightView extends FlightObservation {
  freshness: 'unavailable' | 'current' | 'stale' | 'final';
  source?: 'FlightAware';
  checkedAt?: string;
  changedAt?: string;
  previousEstimatedArrival?: string;
}

export interface EstimateView {
  status: 'estimated' | 'uncertain';
  start?: string;
  end?: string;
  arrivalEarliest?: string;
  arrivalLatest?: string;
  source: 'plan' | 'flight' | 'traffic' | 'manual';
  dependencyIds: string[];
  checkedAt?: string;
  changedAt?: string;
  stale?: boolean;
  drivingMinutes?: number;
  risk?: 'late-transit';
}

export interface ConnectionView {
  inboundId: string;
  outboundId: string;
  minutes?: number;
  state: 'scheduled' | 'estimated' | 'tight' | 'uncertain';
}

export type WeatherAirport = 'PDX' | 'SEA' | 'LAX';

export interface WeatherPeriod {
  start: string;
  end: string;
  temperature: number;
  unit: 'F' | 'C';
  precipitationProbability?: number;
}

export interface WeatherView {
  airportCode: WeatherAirport;
  checkedAt: string;
  forecastUrl: string;
  periods: WeatherPeriod[];
}

export interface LiveSnapshot {
  flights: Record<string, FlightView>;
  estimates: Record<string, EstimateView>;
  connections: Record<string, ConnectionView[]>;
  weather: WeatherView[];
}

export interface LiveEnv {
  DB: D1Database;
  AEROAPI_KEY?: string;
  AEROAPI_DAILY_LIMIT?: string;
  AEROAPI_MONTHLY_LIMIT?: string;
  GOOGLE_ROUTES_API_KEY?: string;
  GOOGLE_ROUTES_CACHE_ALLOWED?: string;
  GOOGLE_ROUTES_DAILY_LIMIT?: string;
  GOOGLE_ROUTES_MONTHLY_LIMIT?: string;
  NWS_USER_AGENT?: string;
  NWS_DAILY_LIMIT?: string;
  NWS_MONTHLY_LIMIT?: string;
}

export type Provider = 'aeroapi' | 'routes' | 'nws';
export type ProviderErrorCode = 'unavailable' | 'credentials' | 'rate-limited' | 'invalid-response' | 'no-match' | 'ambiguous';

export interface TrafficObservation {
  minutes: number;
  departureAt: string;
}

export interface Stored<T> {
  payload: T;
  checkedAt: number;
  changedAt: number;
  previous?: T;
}

export const minute = 60_000;
export const hour = 60 * minute;
export const day = 24 * hour;

export function localDate(instant: number, timeZone: string): string {
  const values = new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(instant);
  return ['year', 'month', 'day'].map((name) => values.find((value) => value.type === name)?.value).join('-');
}

export function flightIdent(flight: LiveFlight): string {
  return (flight.operatingFlightNumber ?? flight.flightNumber).toUpperCase().replace(/\s/g, '');
}

export function flightKey(flight: LiveFlight): string {
  return `flight:${flightIdent(flight)}:${flight.origin}:${flight.destination}:${flight.departureLocalDate}`;
}

export function rangeEnd(now: number, trip: LiveTrip): boolean {
  return localDate(now, trip.trip.timeZone) > (trip.trip.expectedHomeReturnLocalDate ?? trip.trip.travelEndLocalDate);
}
