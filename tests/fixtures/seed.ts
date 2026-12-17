import type { Audience, Localized, Seed, SeedEvent } from '../../src/model.ts';

export const copy = (en: string): Localized => ({ en });
const all: Audience[] = ['mom', 'sister', 'friends', 'traveler', 'self'];
const family: Audience[] = ['mom', 'sister', 'traveler', 'self'];
const travelers: Audience[] = ['traveler', 'self'];
const startDate = '2028-02-13';
const endDate = '2028-02-21';
const timeZone = 'America/Los_Angeles';
const optionalFor: Audience[] = ['traveler'];
const freeDays = ['2028-02-15', '2028-02-17', '2028-02-18', '2028-02-19', '2028-02-20'];
const event = (id: string, kind: SeedEvent['kind'], title: Localized, start: string, end: string | null, visibility: Audience[], extra: Partial<SeedEvent> = {}): SeedEvent => ({
  id, kind, title, start, end, visibility, calendarSemantics: 'transparent', confidence: 'planned', ...extra,
});
const freeEvents = freeDays.map((date, index) => event(`free-${index}`, 'availability', copy('Free for the whole day'), date,
  `2028-02-${Number(date.slice(-2)) + 1}`, all, { confidence: 'confirmed', allDay: true, endDateExclusive: true }));
const cities: Seed['airports'] = {
  SJC: { city: 'San José', cityLabel: copy('San José'), timeZone },
  OAK: { city: 'Oakland', cityLabel: copy('Oakland'), timeZone },
  PDX: { city: 'Portland', cityLabel: copy('Portland'), timeZone },
  SEA: { city: 'Seattle–Tacoma', cityLabel: copy('Seattle–Tacoma'), timeZone },
  YVR: { city: 'Vancouver', cityLabel: copy('Vancouver'), timeZone: 'America/Vancouver' },
};

export const syntheticSeed: Seed = {
  schemaVersion: 1, sourceAsOf: '2028-02-08', airports: cities,
  trip: { id: 'winter-reunion-synthetic', title: copy('Winter reunion'), timeZone, travelStartLocalDate: startDate, travelEndLocalDate: endDate,
    hostVisitStart: '2028-02-09', expectedHomeReturnLocalDate: '2028-02-22', destinationAirport: 'PDX', portlandCalendarDays: 9, portlandNights: 8,
    freeDaysTogether: freeDays, defaultLocale: 'en', supportedLocales: ['en'] },
  audiences: [
    { id: 'mom', greeting: copy('Mom, your winter visit') },
    { id: 'sister', greeting: copy('Your winter family plan') },
    { id: 'friends', greeting: copy('When we can meet up') },
    { id: 'traveler', greeting: copy('Samir’s travel guide') },
    { id: 'self', greeting: copy('Rana’s trip overview') },
  ],
  flights: [
    { id: 'sample-oak', flightNumber: 'AS707', airline: 'Alaska Airlines', origin: 'SJC', destination: 'OAK',
      scheduledDeparture: '2028-02-13T10:00:00-08:00', scheduledArrival: '2028-02-13T10:45:00-08:00', departureTimeZone: timeZone, arrivalTimeZone: timeZone,
      departureLocalDate: startDate, scheduledDurationMinutes: 45, visibility: travelers },
    { id: 'sample-pdx', flightNumber: 'AS717', airline: 'Alaska Airlines', origin: 'OAK', destination: 'PDX',
      scheduledDeparture: '2028-02-13T12:15:00-08:00', scheduledArrival: '2028-02-13T14:00:00-08:00', departureTimeZone: timeZone, arrivalTimeZone: timeZone,
      departureLocalDate: startDate, scheduledDurationMinutes: 105, visibility: family },
    { id: 'sample-sea', flightNumber: 'AC808', airline: 'Air Canada', origin: 'YVR', destination: 'SEA',
      scheduledDeparture: '2028-02-16T12:00:00-07:00', scheduledArrival: '2028-02-16T12:00:00-08:00', departureTimeZone: 'America/Vancouver', arrivalTimeZone: timeZone,
      departureLocalDate: '2028-02-16', scheduledDurationMinutes: 60, visibility: family, optionalFor },
    { id: 'sample-return', flightNumber: 'AS909', airline: 'Alaska Airlines', origin: 'PDX', destination: 'SJC',
      scheduledDeparture: '2028-02-21T18:00:00-08:00', scheduledArrival: '2028-02-21T19:50:00-08:00', departureTimeZone: timeZone, arrivalTimeZone: timeZone,
      departureLocalDate: endDate, scheduledDurationMinutes: 110, visibility: family },
  ],
  flightGroups: [{ id: 'sample-connection', flightIds: ['sample-oak', 'sample-pdx'], layoverMinutes: 90, totalMinutes: 240, visibility: family }],
  events: [
    event('sample-summary', 'trip', copy('Portland winter visit'), startDate, '2028-02-22', all, { allDay: true, endDateExclusive: true }),
    event('sample-ready', 'milestone', copy('Bags ready'), '2028-02-13T08:45:00-08:00', null, travelers),
    event('sample-depart', 'milestone', copy('Leave for the airport together'), '2028-02-13T09:00:00-08:00', null, travelers, { confidence: 'proposed' }),
    event('sample-work', 'remote_work', copy('Rana plans to work remotely'), '2028-02-14T08:00:00-08:00', '2028-02-14T16:00:00-08:00', all),
    ...freeEvents,
    event('sample-drive', 'ground', copy('Drive to Seattle–Tacoma'), '2028-02-16T07:45:00-08:00', '2028-02-16T11:30:00-08:00', family,
      { optionalFor, location: 'Portland to Seattle-Tacoma International Airport', fallbackDrivingMinutes: 225 }),
    event('sample-meet', 'pickup', copy('Meet Mom at the terminal'), '2028-02-16T12:40:00-08:00', '2028-02-16T13:45:00-08:00', family,
      { confidence: 'estimate', optionalFor, location: 'Seattle-Tacoma International Airport', dependsOn: ['sample-sea'], estimateWindowMinutesAfterArrival: [40, 105],
        description: copy('Meet after baggage and arrival formalities. Allow extra time.') }),
    event('sample-drive-back', 'ground', copy('Return to Portland'), '2028-02-16T13:45:00-08:00', '2028-02-16T17:30:00-08:00', family,
      { confidence: 'estimate', optionalFor, fallbackDrivingMinutes: 225, dependsOn: ['sample-meet'] }),
    event('sample-local', 'availability', copy('Stay in Portland'), '2028-02-16', '2028-02-17', ['traveler'],
      { allDay: true, endDateExclusive: true, description: copy('Make your own plans for the day.') }),
    event('sample-away', 'availability', copy('Away during the day'), '2028-02-16T08:00:00-08:00', '2028-02-16T18:30:00-08:00', ['friends']),
    event('sample-owner-reminder', 'reminder', copy('Verify backup arrangements'), '2028-02-09T11:00:00-08:00', null, ['self']),
  ],
};
