import { overlapsTime } from '../../public/ui/stay-windows.js';
import { zonedDateTime } from '../dates.ts';
import type { WeatherView } from '../live/model.ts';
import type { ActivityView } from './catalog/types.ts';
import type { HostBusyBlock, PublicStayPlan, StayAvailability, StayPhase } from './model.ts';

const day = 86_400_000;
const minute = 60_000;
const checkAge = 45 * day;
const forecastAge = 12 * 60 * minute;

export type TodayIdea = {
  activity: ActivityView;
  evidence: 'organizer' | 'regular' | 'check';
  needsHost?: boolean;
};

export interface TodayGuide {
  commitment: { item: PublicStayPlan; started: boolean } | null;
  ideas: TodayIdea[];
  laterDate: string | null;
  forecast: { url: string; checkedAt: string } | null;
}

function minuteOfDay(value: string, zone: string) {
  const [, clock] = zonedDateTime(value, zone).split('T');
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

function scheduled(confirmed: readonly PublicStayPlan[], today: string, now: string) {
  const todayPlans = confirmed.filter((item) => {
    if (item.planStatus !== 'confirmed') return false;
    if (item.allDay) return item.start <= today && (item.end ? item.end > today : item.start === today);
    if (item.start <= now && item.end) return item.end > now;
    return item.date === today;
  });
  const current = todayPlans.find((item) => item.allDay || item.start <= now);
  return current ? { item: current, started: !current.allDay }
    : todayPlans[0] ? { item: todayPlans[0], started: false } : null;
}

function evidence(item: ActivityView, today: string, future: boolean): TodayIdea['evidence'] {
  const age = Date.parse(today) - Date.parse(item.hoursCheckedOn);
  if (age < 0 || age > checkAge) return 'check';
  if (item.status === 'published_date') return 'organizer';
  return !future && item.status === 'regular_hours' && item.todayHours ? 'regular' : 'check';
}

function likelyRain(weather: WeatherView | null, now: number, cutoff: number) {
  if (!weather) return false;
  const age = now - Date.parse(weather.checkedAt);
  return age >= 0 && age < forecastAge && weather.periods.some((period) =>
    Date.parse(period.start) < cutoff && Date.parse(period.end) > now && (period.precipitationProbability ?? 0) >= 50);
}

function withinBudget(activity: ActivityView, limit: number | undefined, today: string) {
  if (limit === undefined) return true;
  const age = Date.parse(today) - Date.parse(activity.priceCheckedOn);
  return age >= 0 && age <= checkAge && activity.price.status === 'published' && activity.price.admission !== null
    && activity.price.admission + (activity.price.extrasPerPerson ?? 0) <= limit;
}

export function projectToday(input: {
  phase: StayPhase;
  today: string;
  now: Date;
  timeZone: string;
  inventory: readonly ActivityView[];
  confirmed: readonly PublicStayPlan[];
  availability?: StayAvailability['status'];
  hostBusy?: readonly Pick<HostBusyBlock, 'start' | 'end'>[];
  weather?: WeatherView | null;
  maxAdmission?: number;
  returnReported?: boolean;
}): TodayGuide {
  const guide: TodayGuide = { commitment: null, ideas: [], laterDate: null, forecast: null };
  if (input.phase !== 'local' && input.phase !== 'return') return guide;
  const now = input.now.toISOString();
  const nowMinute = minuteOfDay(now, input.timeZone);
  const commitment = scheduled(input.confirmed, input.today, now);
  guide.commitment = commitment;
  if (commitment?.started || commitment?.item.allDay) return guide;

  const deadline = commitment ? minuteOfDay(commitment.item.start, input.timeZone) : 24 * 60;
  const stayPlans = input.confirmed.filter((item) => item.date === input.today && item.planStatus !== 'cancelled');
  const remaining = input.phase === 'return' && !input.returnReported ? [] : input.inventory;
  const weather = input.weather ?? null;
  const rain = likelyRain(weather, input.now.getTime(), input.now.getTime() + Math.min(180, deadline - nowMinute) * minute);
  const ranked = remaining.flatMap((activity, index) => {
    if (activity.status === 'tentative' || !withinBudget(activity, input.maxAdmission, input.today)) return [];
    if ((input.availability === 'unavailable' || input.availability === 'after-work') && !activity.solo) return [];
    if (stayPlans.some((item) => item.activityId === activity.id)) return [];

    const certainty = evidence(activity, input.today, false);
    // Existing catalog timings already include estimated round-trip travel. Leave 15 minutes before a commitment.
    const travel = (activity.totalDuration[0] - activity.duration[0]) / 2;
    const start = Math.max(nowMinute + travel, activity.todayHours?.start ?? 0);
    const end = start + (commitment ? activity.duration[1] : activity.duration[0]);
    const close = activity.todayHours?.end ?? (activity.daylight ? 1000 : 24 * 60);
    const leaveAt = +input.now + (start - travel - nowMinute) * minute;
    const backAt = +input.now + (end + travel - nowMinute) * minute;
    if (!activity.solo && input.hostBusy?.some(block => overlapsTime(leaveAt, backAt, Date.parse(block.start), Date.parse(block.end)))) return [];
    const fits = end <= close && end + travel <= deadline - (commitment ? 15 : 0);
    if (!activity.dates.includes(input.today) || !fits || (commitment && certainty === 'check')) return [];

    const verification = { organizer: 25, regular: 16, check: 0 }[certainty];
    const timing = start - nowMinute > 90 ? -12 : 0;
    const local = activity.totalDuration[1] <= 120 ? 16 : activity.totalDuration[0] <= 120 ? 8 : 0;
    const solo = input.availability !== 'available' && activity.solo ? 10 : 0;
    const forecast = rain && activity.indoor ? 28 : 0;
    const score = verification + timing + local + solo + forecast - index;
    return [{ idea: { activity, evidence: certainty, needsHost: !activity.solo && input.availability !== 'available' }, score }];
  }).sort((first, second) => second.score - first.score);

  const categories = new Set<ActivityView['category']>();
  const ideas = ranked.map(({ idea }) => idea);
  const distinct = ideas.filter(({ activity }) => {
    if (categories.has(activity.category)) return false;
    categories.add(activity.category);
    return true;
  });
  guide.ideas = [...distinct, ...ideas.filter((idea) => !distinct.includes(idea))].slice(0, 8);
  if (weather && rain && guide.ideas[0]?.activity.indoor) guide.forecast = { url: weather.forecastUrl, checkedAt: weather.checkedAt };
  if (guide.ideas.length || commitment) return guide;

  // A future idea gives the next date to check. It doesn't imply a reservation or known opening at a particular time.
  const later = input.inventory.flatMap((activity) => {
    if (activity.status === 'tentative' || !withinBudget(activity, input.maxAdmission, input.today)) return [];
    const date = activity.dates.find((date) => date > input.today
      && (activity.solo || (!activity.hostCheckDates.includes(date) && !activity.afterWorkDates.includes(date)))
      && !input.confirmed.some((item) => item.date === date && item.activityId === activity.id && item.planStatus !== 'cancelled'));
    return date ? [{ activity, date }] : [];
  }).sort((first, second) => first.date.localeCompare(second.date))[0];
  if (later) {
    guide.laterDate = later.date;
    guide.ideas = [{ activity: later.activity, evidence: evidence(later.activity, input.today, true) }];
  }
  return guide;
}
