export const locales = ['en'] as const;
export const audiences = ['mom', 'sister', 'friends', 'traveler', 'self'] as const;
export const eventKinds = ['trip', 'reminder', 'availability', 'pickup', 'pto', 'milestone', 'ground', 'remote_work'] as const;
export const confidences = ['planned', 'proposed', 'estimate', 'confirmed'] as const;

export type ReferenceLocale = typeof locales[number];
export type Locale = string;
export type Audience = typeof audiences[number];
export type EventKind = typeof eventKinds[number];
export type Confidence = typeof confidences[number];
export type Localized = Record<Locale, string>;

interface Scope {
  visibility: Audience[];
  optionalFor?: Audience[];
}

export interface SeedFlight extends Scope {
  contextFor?: Audience[];
  contextTitle?: Localized;
  id: string;
  flightNumber: string;
  operatingFlightNumber?: string;
  airline: string;
  origin: string;
  destination: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  departureTimeZone: string;
  arrivalTimeZone: string;
  departureLocalDate: string;
  scheduledDurationMinutes: number;
  scheduledAircraft?: string;
  arrivalTerminal?: string;
  departureTerminal?: string;
  arrivalTerminalLabel?: Localized;
  departureTerminalLabel?: Localized;
}

export interface SeedEvent extends Scope {
  contextFor?: Audience[];
  id: string;
  kind: EventKind;
  title: Localized;
  description?: Localized;
  start: string;
  end: string | null;
  allDay?: boolean;
  endDateExclusive?: boolean;
  confidence: Confidence;
  location?: string;
  locationLabel?: Localized;
  calendarSemantics: 'transparent' | 'opaque';
  dependsOn?: string[];
  estimateWindowMinutesAfterArrival?: [number, number];
  estimateDriveMinutes?: number;
  fallbackDrivingMinutes?: number;
  trafficRoute?: 'PDX-SEA' | 'SEA-PDX';
  subjectToAuthorization?: boolean;
  approvedHours?: number;
  canceled?: boolean;
  links?: { label: Localized; url: string }[];
}

export interface SeedFlightGroup extends Scope {
  id: string;
  flightIds: string[];
  layoverMinutes: number;
  totalMinutes: number;
}

export interface Seed {
  schemaVersion: 1;
  sourceAsOf: string;
  trip: {
    id: string;
    title: Localized;
    friendsTitle?: Localized;
    timeZone: string;
    travelStartLocalDate: string;
    travelEndLocalDate: string;
    hostVisitStart: string;
    expectedHomeReturnLocalDate: string;
    destinationAirport?: string;
    portlandNights: number;
    portlandCalendarDays: number;
    freeDaysTogether: string[];
    defaultLocale: Locale;
    supportedLocales: Locale[];
  };
  audiences: { id: Audience; greeting: Localized; travelDatesLabel?: Localized }[];
  airports: Record<string, { city: string; cityLabel?: Localized; timeZone: string }>;
  flightGroups: SeedFlightGroup[];
  flights: SeedFlight[];
  events: SeedEvent[];
}

export interface Revision {
  createdAt: string;
  updatedAt: string;
  sequence: number;
}

export interface ManualMilestone {
  instant: string;
  recordedAt: string;
}

export type FlightState = 'scheduled' | 'estimated' | 'delayed' | 'departed' | 'landed' | 'arrived' | 'cancelled' | 'diverted' | 'unknown';
export type Freshness = 'unavailable' | 'current' | 'stale' | 'final';

export interface PublicFlight {
  number: string;
  airline: string;
  origin: string;
  destination: string;
  originCity: string;
  destinationCity: string;
  departureTimeZone: string;
  arrivalTimeZone: string;
  scheduledDeparture: string;
  scheduledArrival: string;
  durationMinutes: number;
  departureTerminal?: string;
  arrivalTerminal?: string;
  aircraft?: string;
  officialUrl?: string;
}

export interface PublicStatus {
  state: FlightState | 'confirmed';
  freshness: Freshness;
  source?: string;
  checkedAt?: string;
  estimatedDeparture?: string;
  estimatedArrival?: string;
  actualDeparture?: string;
  actualTouchdown?: string;
  actualArrival?: string;
  previousEstimatedArrival?: string;
  text?: string;
}

export interface PublicEstimate {
  state: 'estimated' | 'uncertain';
  source: 'plan' | 'flight' | 'traffic' | 'manual';
  start?: string;
  end?: string;
  arrivalEarliest?: string;
  arrivalLatest?: string;
  drivingMinutes?: number;
  stale?: boolean;
  risk?: 'late-transit';
  text: string;
}

export interface PublicItem {
  id: string;
  kind: EventKind | 'flight' | 'arrival' | 'departure';
  title: string;
  description?: string;
  location?: string;
  textLanguages?: { title?: Locale; description?: Locale };
  date: string;
  start: string;
  end: string | null;
  allDay: boolean;
  contextOnly?: true;
  recipientFlight?: true;
  relatedPickupId?: string;
  confidence: Confidence | 'scheduled';
  status?: PublicStatus;
  flight?: PublicFlight;
  estimate?: PublicEstimate;
  connection?: { minutes?: number; state: 'scheduled' | 'estimated' | 'tight' | 'uncertain'; totalMinutes?: number };
  links?: { label: string; url: string }[];
  note?: string;
  calendar: Revision & { transparent: boolean; canceled: boolean };
}

export interface PublicWeather {
  airportCode: string;
  city: string;
  checkedAt: string;
  forecastUrl: string;
  periods: { start: string; end: string; temperature: number; unit: 'F' | 'C'; precipitationProbability?: number }[];
}

export interface TripSnapshot {
  locale: Locale;
  greeting: string;
  title: string;
  travelDatesLabel?: string;
  textLanguages?: { title?: Locale; greeting?: Locale; travelDatesLabel?: Locale };
  timeZone: string;
  today: string;
  now: string;
  startDate: string;
  endDate: string;
  phase: 'before' | 'during' | 'after';
  focus: 'availability' | 'family' | 'traveler' | 'pickup' | 'overview';
  revision: string;
  updatedAt: string;
  live: { lastChecked: string | null; state: 'scheduled' | 'current' | 'stale' | 'unavailable' };
  items: PublicItem[];
  optional: PublicItem[];
  optionalDate: string | null;
  freeDates: string[];
  weather: PublicWeather[];
  nights: number;
  brandName?: string;
  fileBase?: string;
}

export interface TripLinks {
  page: string;
  stayPage?: string;
  fullPlan?: string;
  pickupPage?: string;
  snapshot: string;
  calendar: string;
  calendarDownload: string;
  optionalCalendar: string | null;
  optionalCalendarDownload: string | null;
  pdf: string;
  png: string;
}
