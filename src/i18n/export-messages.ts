import { packedCopy, packText } from './runtime.ts';
import type { Locale } from '../model.ts';

export type ExportFormat = 'pdf' | 'png';

const en = {
  optional: 'Optional calendar',
  optionalPlans: 'Optional plans',
  timeZone: 'Trip time zone',
  localFlights: 'Flights use the local time at each airport.',
  touchdown: 'Reported touchdown',
  earlierArrival: 'Previous arrival estimate',
  estimatedConnection: 'Estimated connection',
  updated: 'Itinerary updated',
  pickupRange: 'Estimated pickup window',
  eventRange: 'Estimated time window',
  onwardRange: 'Estimated onward arrival',
  fileBase: 'wayhearth-trip',
  optionalFileBase: 'wayhearth-optional-itinerary',
};

const actionEn = {
  title: (format: ExportFormat) => `Download your ${format.toUpperCase()} itinerary`,
  start: 'Download file',
  scripting: 'Enable JavaScript to create the file.',
  back: 'Back to the itinerary',
  loading: 'Preparing the file…',
  ready: 'The file is ready.',
  error: 'The file could not be prepared. Try again.',
};

export const exportMessages: Record<'en', typeof en> = { en };
export const exportActionMessages: Record<'en', typeof actionEn> = { en: actionEn };

export function exportCopy(locale: Locale) {
  return locale === 'en' ? exportMessages[locale] : packedCopy(locale, 'exports', en);
}

export function exportActionCopy(locale: Locale) {
  if (locale === 'en') return exportActionMessages[locale];
  return packedCopy(locale, 'exportActions', actionEn, {
    title: (format) => packText(locale, 'exportActions.title', { format: format.toUpperCase() }),
  });
}
