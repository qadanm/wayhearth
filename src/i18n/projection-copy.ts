import { packedCopy, packPlural, packText } from './runtime.ts';
import type { Locale } from '../model.ts';

const en = {
  driveTime: (minutes: number) => `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'} of driving.`,
  lateTransit: 'Check the last train. A rideshare is the fallback.',
  timingUncertain: 'Timing for this part of the trip is uncertain.',
  basisPlan: 'Based on the scheduled time and planned buffer.',
  basisFlight: 'Adjusted using the latest flight timing. Allow extra time for the airport.',
  basisTraffic: 'Google Maps traffic estimate between approximate points. Traffic can change.',
  basisManual: 'Based on a time confirmed by the trip organizer.',
  washingtonRoads: 'Washington road conditions',
  oregonRoads: 'Oregon road conditions',
  metroTimes: 'Metro K Line schedules',
  airportShuttle: 'LAX airport shuttle',
  work: 'Planned remote work',
  workTravel: 'Travel day. Meeting up that evening is unlikely.',
  afterWork: 'Evening plans may work after the scheduled workday.',
  parkRide: 'Park-and-ride plan: northbound K Line to the LAX transit center, then the airport shuttle.',
  confirmedByHost: 'Confirmed by the trip organizer.',
  workOverlap: 'The airport departure target overlaps the planned workday. Both times are still on the schedule.',
  arriveCity: (city: string) => `Arrive in ${city}`,
  leaveCity: (city: string) => `Leave ${city}`,
  officialStatus: 'Airline flight status',
  travelDay: 'Travel day',
  unavailableToMeet: 'Unavailable to meet.',
  tripItinerary: 'Trip itinerary',
  terminalUnavailable: 'Terminal details are unavailable',
  locationUnavailable: 'Confirm the meeting place with your host.',
};

export const projectionMessages: Record<'en', typeof en> = { en };

export function projectionCopy(locale: Locale) {
  if (locale === 'en') return projectionMessages[locale];
  return packedCopy(locale, 'projection', en, {
    driveTime: (minutes) => packPlural(locale, 'projection.driveTime', minutes, 'minutes'),
    arriveCity: (city) => packText(locale, 'projection.arriveCity', { city }),
    leaveCity: (city) => packText(locale, 'projection.leaveCity', { city }),
  });
}
