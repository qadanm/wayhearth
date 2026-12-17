import { clockMinute, overlapsTime } from './stay-windows.js';

const slug = /^[a-z0-9][a-z0-9-]{0,95}$/;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const filters = {
  mood: null, budget: ['any', 'free', '15', '30', 'splurge'], duration: ['any', 'quick', 'half', 'full'],
  company: ['any', 'solo', 'together'], setting: ['any', 'indoor', 'outdoor', 'after-work'],
  access: ['any', 'step-free'], date: ['any', 'today', 'upcoming', 'weekend'], scope: ['all', 'saved', 'done', 'skipped'],
};

export function calendarDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === value;
}

export function readLocal(input) {
  const state = { filters: {}, choices: Object.create(null), drafts: [] };
  if (!input || typeof input !== 'object') return state;
  for (const [key, values] of Object.entries(filters)) {
    const value = input.filters?.[key];
    if (typeof value === 'string' && (values ? values.includes(value) : slug.test(value))) state.filters[key] = value;
  }
  for (const [id, flags] of Object.entries(input.choices ?? {}).slice(0, 300)) {
    if (!slug.test(id)) continue;
    if (flags && (flags.saved === true || ['done', 'skipped'].includes(flags.status))) {
      state.choices[id] = { saved: flags.saved === true, status: ['done', 'skipped'].includes(flags.status) ? flags.status : null };
    }
  }
  for (const draft of Array.isArray(input.drafts) ? input.drafts.slice(0, 367) : []) {
    if (!draft || typeof draft.activityId !== 'string' || !slug.test(draft.activityId) || !calendarDate(draft.date)) continue;
    if (state.drafts.some((entry) => entry.date === draft.date)) continue;
    state.drafts.push({ activityId: draft.activityId, date: draft.date, party: draft.party === 1 ? 1 : 2, ...(clockMinute(draft.time) !== null ? { time: draft.time } : {}) });
  }
  return state;
}

export function weekend(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

export function hasPublishedDate(model, date, activity) {
  return calendarDate(date) && date >= model.today && date >= model.start && date <= model.end
    && !model.away.some((block) => date >= block.start && date <= block.end)
    && activity?.dates?.includes(date) === true;
}

export function activityMatches(activity, state, model) {
  const { mood, budget, duration, company, setting, access, date, scope } = state.filters;
  const choice = state.choices[activity.id];
  if (scope === 'saved' && (!choice?.saved || choice.status)) return false;
  if (scope === 'done' && choice?.status !== 'done') return false;
  if (scope === 'skipped' && choice?.status !== 'skipped') return false;
  if ((!scope || scope === 'all') && choice?.status) return false;
  if (mood && mood !== 'any' && !activity.tags?.includes(mood)) return false;
  const price = activity.amount;
  if (budget && budget !== 'any' && (typeof price !== 'number' || !Number.isFinite(price))) return false;
  if (budget === 'free' && price !== 0) return false;
  if ((budget === '15' || budget === '30') && price >= Number(budget)) return false;
  if (budget === 'splurge' && price < 30) return false;
  const estimated = typeof activity.minutes === 'number' && Number.isFinite(activity.minutes) ? activity.minutes : undefined;
  const effort = { half_day: 'half', full_day: 'full' }[activity.effort] ?? activity.effort;
  const commitment = effort ?? (estimated === undefined ? '' : estimated <= 90 ? 'quick' : estimated <= 240 ? 'half' : 'full');
  if (duration && duration !== 'any' && commitment !== duration) return false;
  if (company === 'solo' && activity.solo !== true) return false;
  if (setting === 'indoor' && activity.indoor !== true) return false;
  if (setting === 'outdoor' && activity.indoor !== false) return false;
  if (setting === 'after-work' && activity.afterWork !== true) return false;
  if (access === 'step-free' && activity.accessible !== true) return false;
  const candidateDates = (activity.dates ?? []).filter((day) => hasPublishedDate(model, day, activity)
    && (company !== 'together' || hostAvailability(model, day) !== 'unavailable')
    && (company !== 'together' || hostAvailability(model, day) !== 'after-work' || fitsAfterWork(activity, day)));
  if (company === 'together' && !candidateDates.length && activity.dates?.length) return false;
  if (date === 'today') return candidateDates.includes(model.today);
  if (date === 'weekend') return candidateDates.some((day) => day > model.today && weekend(day));
  if (date === 'upcoming') return candidateDates.some((day) => day > model.today);
  return true;
}

function fitsAfterWork(activity, date) {
  return Array.isArray(activity.afterWorkDates) ? activity.afterWorkDates.includes(date) : activity.afterWork === true;
}

export function hostAvailability(model, date) {
  return model.availability.find((block) => block.date === date)?.status;
}

export function canonicalConfirmation(model, draft) {
  return model.confirmed.find((item) => (item.activityId ?? item.id) === draft.activityId && item.date === draft.date
    && item.status !== 'cancelled' && item.status !== 'canceled');
}

export function draftIssue(draft, model, stored, original) {
  const activity = model.activities.get(draft.activityId);
  if (!activity || !hasPublishedDate(model, draft.date, activity)) return 'invalidDay';
  if (canonicalConfirmation(model, draft)) return 'isConfirmed';
  if (model.confirmed.some((item) => item.activityId && item.date === draft.date && item.status !== 'cancelled' && item.status !== 'canceled')) return 'confirmedDay';
  if (stored.some((entry) => entry.date === draft.date && entry.date !== original?.date)) return 'conflict';
  if (draft.party === 1 && activity.solo !== true) return 'notSolo';
  if (draft.party === 2) {
    const status = hostAvailability(model, draft.date);
    if (status === 'unavailable') return 'hostUnavailable';
    if (status === 'after-work' && !fitsAfterWork(activity, draft.date)) return 'afterWork';
    const start = clockMinute(draft.time);
    const length = activity.totalMinutes;
    if (start !== null && Number.isFinite(length) && length > 0) {
      const end = start + length;
      const tomorrow = new Date(Date.parse(draft.date) + 86400000).toISOString().slice(0, 10);
      if (model.busy?.some(window => window.date === draft.date && overlapsTime(start, end, window.start, window.end) ||
        window.date === tomorrow && end > 1440 && overlapsTime(0, end - 1440, window.start, window.end))) return 'timeConflict';
    }
  }
  return '';
}
