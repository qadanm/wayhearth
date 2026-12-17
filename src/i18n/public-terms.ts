import { packText } from './runtime.ts';
import type { Locale, Localized } from '../model.ts';

const tripLocations = new Set([
    'LAX, Terminal B',
    'Hawthorne, California',
    'Redondo Beach Station',
    'Portland to Seattle-Tacoma International Airport',
    'Seattle-Tacoma International Airport',
    'Portland International Airport',
]);

const airportCities: Record<string, Localized> = {
  SYD: { en: 'Sydney' },
  NAN: { en: 'Nadi, Fiji' },
  LAX: { en: 'Los Angeles' },
  LAS: { en: 'Las Vegas' },
  PDX: { en: 'Portland' },
  DXB: { en: 'Dubai' },
  SEA: { en: 'Seattle–Tacoma' },
  SFO: { en: 'San Francisco' },
};

export function publicCity(code: string, english: string, label?: Localized): Localized | undefined {
  if (label) return label;
  const known = airportCities[code];
  return known && known.en.replaceAll('–', '-') === english.replaceAll('–', '-') ? known : undefined;
}

export function publicLocation(english: string, label?: Localized): Localized | undefined {
  if (label) return label;
  return tripLocations.has(english) ? { en: english } : undefined;
}

export function publicTerminal(english: string, label?: Localized): Localized | undefined {
  if (label) return label;
  if (english === 'Tom Bradley International Terminal (Terminal B)') {
    return { en: english };
  }
  const match = /^(?:Terminal\s+)?([A-Z]?\d{1,2}|[A-Z])(?:\s*\(([A-Z])\))?$/i.exec(english);
  if (!match) return;
  return { en: `Terminal ${match[1]}${match[2] ? ` (${match[2]})` : ''}` };
}

export function spokenRoute(from: string, to: string, locale: Locale) {
  return locale === 'en' ? `${from} to ${to}` : packText(locale, 'projection.spokenRoute', { from, to });
}
