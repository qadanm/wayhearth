import type { Locale, Localized } from '../../model.ts';

export type ActivityCategory = 'cars' | 'adventure' | 'quirky' | 'food' | 'games' | 'nearby';
export type ActivityEffort = 'quick' | 'half_day' | 'full_day';
export type ActivityStatus = 'published_date' | 'regular_hours' | 'needs_check' | 'tentative';
export type PriceStatus = 'published' | 'donation' | 'unknown' | 'estimate';
export type HostAvailability = 'available' | 'after-work' | 'unavailable';

export interface PriceObservation {
  admission: number | null;
  sharedParking: number | null;
  extrasPerPerson: number | null;
  status: PriceStatus;
  ageDiscount?: { min: number; max: number; admission: number };
}

export interface ActivityRecord {
  id: string;
  title: Localized;
  pitch: Localized;
  area: Localized;
  location: string;
  tags: string[];
  category: ActivityCategory;
  effort: ActivityEffort;
  travel: Localized;
  onSite: [number, number];
  transitBuffer: number;
  solo: boolean;
  daylight: boolean;
  indoor: boolean;
  accessible?: boolean;
  evening: boolean;
  priority: 'top' | 'recommended' | 'stretch';
  region: 'southern_california' | 'imperial_valley_add_on' | 'installation';
  minimumAge: number;
  status: ActivityStatus;
  checkedOn: string;
  price: PriceObservation;
  priceNote: Localized;
  hours: Localized;
  checks: Localized;
  sources: string[];
  weekdays?: number[];
  publishedDates?: string[];
  closedDates?: string[];
  closedRanges?: { start: string; end: string }[];
  seasonalDates?: { start: string; end: string };
  localMinutes?: [number, number];
  weekdayMinutes?: Partial<Record<number, readonly [number, number]>>;
  dateMinutes?: Partial<Record<string, readonly [number, number]>>;
  reopenedDates?: string[];
  priceCheckedOn?: string;
  hoursCheckedOn?: string;
}

export interface ActivityObservation {
  id: string;
  checkedOn: string;
  sources: string[];
  price?: PriceObservation;
  priceNote?: Localized;
  hours?: Localized;
  checks?: Localized;
  minimumAge?: number;
  publishedDates?: string[];
  closedDates?: string[];
  reopenedDates?: string[];
  weekdayMinutes?: Partial<Record<number, readonly [number, number]>>;
  dateMinutes?: Partial<Record<string, readonly [number, number]>>;
}

export interface CatalogContext {
  locale: Locale;
  today: string;
  startDate: string;
  endDate: string;
  interests?: string[];
  featuredIds?: string[];
  preferredDates?: Record<string, string[]>;
  away?: { start: string; end: string }[];
  blockedDates?: string[];
  lowEffortDates?: string[];
  guestAgeBand?: string;
  region?: 'southern_california' | 'none';
  hostAvailability?: { date: string; status: HostAvailability }[];
  observations?: ActivityObservation[];
  nowMinute?: number;
  preferredParty?: 'everyone' | 'solo' | 'together';
  timeBudgetMinutes?: number;
  maxAdmission?: number;
  rejectedIds?: string[];
}

export interface ActivityView {
  id: string;
  title: string;
  pitch: string;
  area: string;
  location: string;
  category: ActivityCategory;
  tags: string[];
  price: Omit<PriceObservation, 'ageDiscount'> & { totalForTwo: number | null; incomplete: boolean };
  priceNote: string;
  hours: string;
  checks: string;
  duration: [number, number];
  totalDuration: [number, number];
  effort: ActivityEffort;
  travel: string;
  solo: boolean;
  daylight: boolean;
  indoor: boolean;
  accessible: boolean | null;
  evening: boolean;
  todayHours: { start: number; end: number } | null;
  status: ActivityStatus;
  checkedOn: string;
  priceCheckedOn: string;
  hoursCheckedOn: string;
  fresh: boolean;
  sources: string[];
  mapUrl: string;
  dates: string[];
  primaryDate: string | null;
  afterWorkDates: string[];
  hostCheckDates: string[];
}
