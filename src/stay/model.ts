import type { Audience, Locale, Localized, PublicItem, Revision, TripLinks, TripSnapshot } from '../model.ts';
import type { ActivityView } from './catalog/index.ts';
import type { TodayGuide } from './today.ts';

export const stayTabs = ['today', 'plan', 'explore', 'home'] as const;
export const homeKeys = ['arrivalAndAccess', 'wifi', 'sleepAndAmenities', 'bathroomLaundry', 'foodAndKitchen', 'transportAndParking', 'dayToDay', 'hostContact', 'emergencyAndExit', 'checkout'] as const;
export const stayStates = ['tentative', 'confirmed', 'unknown'] as const;
export const availabilityStates = ['available', 'after-work', 'unavailable'] as const;
export type StayTab = typeof stayTabs[number];
export type HomeKey = typeof homeKeys[number];
export type StayEnd = typeof stayStates[number];
export type AvailabilityStatus = typeof availabilityStates[number];
export type StayPhase = 'before' | 'arrival' | 'local' | 'away' | 'return' | 'departure' | 'after';
export interface HomeSection {
  key: HomeKey;
  title: Localized;
  body: Localized;
  links?: { label: Localized; url: string }[];
  steps?: { text: Localized; photo?: string }[];
}
export interface HomeContent {
  sections: HomeSection[];
  hostContact?: { label: Localized; url: string };
}
export interface HomeProfile extends HomeContent { id: string }
export interface StayAvailability {
  date: string;
  status: AvailabilityStatus;
  note?: Localized;
}
export interface HostBusyBlock {
  start: string;
  end: string;
  label?: Localized;
}
export interface GuestEntry {
  label: Localized;
  code: string;
  from: string;
  until: string;
}
export interface GuestWifi {
  network: string;
  password: string;
  label: Localized;
  instructions: Localized;
}
export interface StayWindow {
  date: string;
  kind: 'arrival' | 'suggestion' | 'tentative_departure';
  activityIds: string[];
  note?: Localized;
}
export interface StayAssignment { tripId: string; role: Audience }
export interface StoredAssignment extends StayAssignment { key: string }
export interface StayDefinition {
  id: string;
  title: Localized;
  area: Localized;
  cityRegion: 'southern_california' | 'none';
  forecastArea?: 'LAX';
  countryCode?: string;
  transitGuide?: 'la-metro' | 'none';
  timeZone: string;
  startDate: string;
  endDate: string;
  endStatus: StayEnd;
  homeProfileId?: string;
  home?: HomeContent;
  availability: StayAvailability[];
  busy?: HostBusyBlock[];
}
export interface MemberDefinition {
  id: string;
  displayName: Localized;
  ageBand?: '18–20' | '21+' | 'unknown';
  maxAdmission?: number;
  interests: string[];
  featuredIds: string[];
  excludedActivityIds: string[];
  windows: StayWindow[];
  excursion?: { activityId: string; status: 'tentative'; dates: string[] };
  home?: HomeContent;
  entry?: GuestEntry;
  wifi?: GuestWifi;
}
export interface StayImport {
  schemaVersion: 1;
  stay: StayDefinition;
  member: MemberDefinition;
  trips: StayAssignment[];
}
export interface StayPlanDefinition {
  id: string;
  stayId: string;
  memberId?: string;
  activityId: string;
  occurrenceId?: string;
  start: string;
  end: string | null;
  status: 'confirmed' | 'cancelled' | 'completed';
  note?: Localized;
}
export interface StoredStayPlan extends StayPlanDefinition, Revision { publicId: string }
export interface ResolvedStay {
  stay: StayDefinition;
  member: MemberDefinition;
  profile: HomeContent | null;
  preferenceKey: string;
  archived: boolean;
  legacyTrip?: string;
  trips: StoredAssignment[];
  plans: StoredStayPlan[];
}
export type PublicStayPlan = PublicItem & { activityId?: string; occurrenceId?: string; planStatus: StayPlanDefinition['status'] };
export interface GuestHomeSection {
  key: HomeKey;
  title: string;
  body: string;
  textLanguages?: { title?: Locale; body?: Locale };
  links?: { label: string; url: string }[];
  steps?: { text: string; locale: Locale; photo: boolean }[];
}
export interface StaySnapshot {
  locale: Locale;
  title: string;
  displayName: string;
  area: string;
  textLanguages?: { title?: Locale; area?: Locale };
  today: string;
  now: string;
  timeZone: string;
  phase: StayPhase;
  startDate: string;
  endDate: string;
  endStatus: StayEnd;
  preferenceKey: string;
  home: { sections: GuestHomeSection[]; hostContact?: { label: string; url: string }; available: boolean; wifi?: { label: string }; entry?: { from: string; open: boolean } };
  hostBusy: { start: string; end: string; label?: string }[];
  services: { usEmergency: boolean; laMetro: boolean };
  trips: { key: string; snapshot: TripSnapshot }[];
  featuredTrip: string | null;
  activities: ActivityView[];
  recommendations: ActivityView[];
  todayGuide: TodayGuide;
  confirmed: PublicStayPlan[];
  windows: { date: string; kind: StayWindow['kind']; activityIds: string[]; note?: string }[];
  availability: { date: string; status: AvailabilityStatus; note?: string }[];
  excursion: { activityId: string; status: 'tentative'; dates: string[] } | null;
  revision: string;
}
export interface StayLinks {
  today: string;
  plan: string;
  explore: string;
  home: string;
  trip: TripLinks | null;
  trips: (TripLinks & { key: string })[];
  calendar: string;
  calendarDownload: string;
}
