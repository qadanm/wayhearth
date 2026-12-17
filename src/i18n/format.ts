import { packPresentation, runtimePack } from './runtime.ts';
import { zonedDateTime } from '../dates.ts';
import type { Locale } from '../model.ts';

export const languages = { en: 'English' } satisfies Record<'en', string>;

export function displayDirection(locale: Locale): 'ltr' | 'rtl' {
  return packPresentation(locale).direction;
}

export function displayLocale(locale: Locale): string {
  if (locale === 'en') return 'en-US-u-ca-gregory-nu-latn';
  const format = runtimePack(locale)?.manifest.format;
  return new Intl.Locale(locale, format).toString();
}

const dayStyles = {
  long: { month: 'long', day: 'numeric' },
  short: { month: 'short', day: 'numeric' },
  day: { weekday: 'long', month: 'long', day: 'numeric' },
  weekday: { weekday: 'short' },
  full: { year: 'numeric', month: 'long', day: 'numeric' },
} satisfies Record<string, Intl.DateTimeFormatOptions>;

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const moneyFormatters = new Map<string, Intl.NumberFormat>();

export function localDateLabel(date: string, locale: Locale, style: keyof typeof dayStyles = 'long') {
  const language = displayLocale(locale);
  const key = `${language}:${style}`;
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(language, { ...dayStyles[style], timeZone: 'UTC' });
    dateFormatters.set(key, formatter);
  }
  const value = new Date(`${date}T12:00:00Z`);
  return formatter.format(value);
}

export function moneyLabel(value: number, locale: Locale, currency = 'USD') {
  const language = displayLocale(locale);
  const key = `${language}:${currency}`;
  let formatter = moneyFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.NumberFormat(language, {
      style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 2, minimumFractionDigits: 0,
    });
    moneyFormatters.set(key, formatter);
  }
  return formatter.format(value);
}

export function partOfDay(hour: number, locale: Locale): string {
  if (locale === 'en') return hour < 12 ? 'AM' : 'PM';
  return clockParts(new Date(Date.UTC(2000, 0, 1, hour)).toISOString(), 'UTC', locale).period;
}

export function clockParts(instant: string, timeZone: string, locale: Locale): { clock: string; period: string } {
  if (locale !== 'en') {
    const parts = new Intl.DateTimeFormat(displayLocale(locale), { timeZone, hour: 'numeric', minute: '2-digit' }).formatToParts(new Date(instant));
    const period = parts.find(({ type }) => type === 'dayPeriod')?.value ?? '';
    const clock = parts.filter(({ type }) => type !== 'dayPeriod').map(({ value }) => value).join('').trim();
    return { clock, period };
  }
  const [, time] = zonedDateTime(instant, timeZone).split('T');
  const [hour, minute] = time.split(':');
  const hours = Number(hour);
  const clock = `${hours % 12 || 12}:${minute}`;
  const period = partOfDay(hours, locale);
  return { clock, period };
}

export function localTimeLabel(instant: string, timeZone: string, locale: Locale) {
  const { clock, period } = clockParts(instant, timeZone, locale);
  return period ? `${clock} ${period}` : clock;
}

export function isolateLtr(value: string | number): string {
  return `\u2066${value}\u2069`;
}

// Only neutral punctuation internal to a common LTR token is captured. Keep
// surrounding punctuation in the surrounding paragraph's bidirectional order.
const directionalTokens = /(https?:\/\/[^\s<>()[\]\u060C]+|\+\d[\d -]{4,}\d|\b\d{1,2}:\d{2}(?:\s?(?:AM|PM))?\b|\$\d+(?:[.,]\d+)*(?:\s*[–-]\s*\$?\d+(?:[.,]\d+)*)?|\b\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?\b|\b\d+(?:[.,-]\d+)*\s?(?:°[FC]|%)|[A-Za-z][A-Za-z0-9’'.-]*(?:[ /+-][A-Za-z][A-Za-z0-9’'.-]*)*(?:\s\d{1,4}\b)?)/g;

export function mixedRuns(text: string): { text: string; ltr: boolean }[] {
  return text.split(directionalTokens).map((token, index) => ({ text: token, ltr: index % 2 === 1 }))
    .filter(({ text: token }) => token.length > 0);
}

export function isolateMixedText(text: string, locale: Locale): string {
  return displayDirection(locale) === 'ltr' ? text : text.split(/([\u2066-\u2068][^\u2069]*\u2069)/u)
    .map((part, index) => index % 2 ? part : mixedRuns(part).map(({ text: token, ltr }) => ltr ? isolateLtr(token) : token).join(''))
    .join('');
}
