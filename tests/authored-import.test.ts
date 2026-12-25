import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownerCopy } from '../server/owner-copy.ts';
import { starter } from '../server/owner-records.ts';
import { startForm } from '../server/owner-view.ts';
import { resolveContent } from '../src/i18n/content.ts';
import { withLocaleContext } from '../src/i18n/scope.ts';
import type { LocalePack } from '../src/i18n/runtime.ts';
import { validateSeed } from '../src/seed.ts';
import { validateHome, validateStay } from '../src/stay/seed.ts';
import { syntheticSeed } from './fixtures/seed.ts';
import { sampleGuide, sampleStay } from './fixtures/stay.ts';

test('single-locale records preserve exactly the authored copy', () => {
  const options = { enabledLocales: ['en'], defaultLocale: 'en' };
  assert.deepEqual(validateSeed(syntheticSeed, options).trip.title, syntheticSeed.trip.title);
  assert.deepEqual(validateStay(sampleStay, options).stay.area, sampleStay.stay.area);
  assert.deepEqual(validateHome(sampleGuide, options).sections[0].body, sampleGuide.sections[0].body);
});

test('direct phone and email links are limited to private guide contact sections', () => {
  const options = { enabledLocales: ['en'], defaultLocale: 'en' };
  const section = { key: 'hostContact', title: { en: 'Contact the host' }, body: { en: 'Get help during your stay.' },
    links: [{ label: { en: 'Call' }, url: 'tel:+12025550123' }, { label: { en: 'Email' }, url: 'mailto:host@example.com' }] };
  const guide = { id: 'contact-guide', sections: [section] };
  assert.equal(validateHome(guide, options).sections[0].links?.length, 2);
  assert.throws(() => validateHome({ ...guide, sections: [{ ...section, key: 'wifi' }] }, options));
  assert.throws(() => validateHome({ ...guide, sections: [{ ...section, links: [{ label: { en: 'Email' }, url: 'mailto:host@example.com?subject=hi' }] }] }, options));
});

test('legacy stay overlays permit consumer-supplied regional and display names', () => {
  const legacy = {
    schemaVersion: 1,
    stay: {
      id: 'example-guest', displayName: 'Jo', languageDefault: 'en', languages: ['en'],
      startLocalDate: '2028-03-01', endLocalDate: '2028-03-07', endStatus: 'tentative', departureFlight: null,
      homeArea: 'Example City', timezone: 'Etc/UTC', guestAgeBand: 'unknown', interests: [], previouslyVisitedSpecificPlaces: [],
      existingTripReference: 'example-trip', existingAudience: 'traveler', awayPeriod: { canonicalTripRef: 'example-trip' },
      homeManualProfileId: null,
    },
    featuredActivityIds: [], suggestedWindows: [],
  };
  const stay = validateStay(legacy, { legacy: {
    areas: { 'Example City': { label: { en: 'Example District' }, cityRegion: 'none' } }, guestNames: { Jo: { en: 'Joe' } },
  } });
  assert.deepEqual(stay.stay.area, { en: 'Example District' });
  assert.deepEqual(stay.member.displayName, { en: 'Joe' });
  assert.equal(stay.stay.endStatus, 'tentative');
});

test('trip, stay and guide preserve arbitrary locale keys in strict mode', () => {
  const locales = { enabledLocales: ['de-DE', 'fr-FR'], defaultLocale: 'de-DE' };
  const copy = { 'de-de': 'Treffpunkt am Bahnhof', 'fr-FR': 'Rendez-vous à la gare' };
  const tripInput = {
    ...syntheticSeed,
    trip: { ...syntheticSeed.trip, title: copy, defaultLocale: 'de-de', supportedLocales: ['de-de', 'fr-FR'] },
    airports: {},
    flights: [],
    flightGroups: [],
    events: [],
    audiences: syntheticSeed.audiences.map(({ id }) => ({ id, greeting: copy })),
  };
  delete tripInput.trip.destinationAirport;
  const trip = validateSeed(tripInput, locales);
  assert.equal(trip.trip.defaultLocale, 'de-DE');
  assert.deepEqual(trip.trip.supportedLocales, locales.enabledLocales);
  assert.equal(trip.trip.title['de-DE'], copy['de-de']);
  assert.equal(trip.trip.title['fr-FR'], copy['fr-FR']);
  assert.equal(trip.trip.title.en, undefined);
  assert.deepEqual(validateSeed(trip, locales), trip);

  const stayInput = {
    ...sampleStay,
    stay: { ...sampleStay.stay, title: copy, area: copy, homeProfileId: undefined, home: undefined, availability: [] },
    member: { ...sampleStay.member, displayName: copy, home: undefined, windows: [] },
  };
  const guideInput = { id: 'gare-guide', sections: [{ key: 'arrivalAndAccess', title: copy, body: copy }] };
  const stay = validateStay(stayInput, locales);
  assert.equal(stay.stay.title['fr-FR'], copy['fr-FR']);
  assert.equal(stay.member.displayName['de-DE'], copy['de-de']);
  assert.deepEqual(validateStay(stay, locales), stay);
  const guide = validateHome(guideInput, locales);
  assert.deepEqual(validateHome(guide, locales), guide);
  assert.throws(() => validateHome({ ...guideInput, sections: [{ ...guideInput.sections[0], body: { 'de-DE': 'Am Bahnhof' } }] }, locales), /fr-FR/);
  assert.throws(() => validateHome({ ...guideInput, sections: [{ ...guideInput.sections[0], body: { ...copy, 'de-DE': 'Doppelt' } }] }, locales), /distinct BCP 47/);
  assert.throws(() => validateHome({ ...guideInput, sections: [{ ...guideInput.sections[0], body: { ...copy, 'fr-FR': '\u202eRendez-vous' } }] }, locales), /direction controls/);
});

test('only an explicit default language supplies a missing authored translation', () => {
  const locales = { enabledLocales: ['de-DE', 'fr-FR'], defaultLocale: 'de-DE', authoredContentPolicy: 'explicit-fallback' } as const;
  const german = { 'de-DE': 'Wir treffen uns am Bahnhof.' };
  const makeGuide = (body: Record<string, string>) => ({ id: 'arrival', sections: [{ key: 'arrivalAndAccess', title: german, body }] });
  const guide = validateHome(makeGuide(german), locales);
  assert.equal(Object.hasOwn(guide.sections[0].body, 'fr-FR'), false);
  assert.deepEqual(resolveContent(guide.sections[0].body, 'fr-FR', 'de-DE'), { locale: 'de-DE', text: german['de-DE'] });
  assert.equal(resolveContent(guide.sections[0].body, 'fr-FR'), undefined);
  assert.throws(() => validateHome(makeGuide({ 'fr-FR': 'On se retrouve à la gare.' }), locales), /de-DE/);
});

test('organizer form and starter preserve locale-specific input names and fallback requirements', () => {
  const owner = { ...ownerCopy.en, traveler: 'Deine Reise' };
  const pack: LocalePack = {
    manifest: {
      schemaVersion: 1, locale: 'de-DE', packId: 'de-de', nativeName: 'Deutsch', displayName: 'German',
      direction: 'ltr', messageFile: 'messages.json', messageFormat: 'named-placeholders-v1', coverage: 'complete',
      reviewStatus: 'unreviewed', license: 'MIT',
    },
    messages: Object.fromEntries(Object.entries(owner).map(([key, value]) => [`owner.${key}`, value])),
  };
  const modules = { trips: true, stays: false };
  const locales = { enabledLocales: ['de-DE', 'en'], defaultLocale: 'de-DE', authoredContentPolicy: 'explicit-fallback' } as const;
  withLocaleContext({ packs: new Map([['de-DE', pack]]), fallbackLocale: 'de-DE' }, () => {
    const form = startForm({ locale: 'de-DE', copy: owner, brand: 'Example', modules, enabledLocales: locales.enabledLocales,
      fallbackLocale: 'de-DE' }, 'synthetic-csrf', 'trip', 'Etc/UTC');
    assert.match(form, /<bdi lang="de-DE" dir="ltr">Deutsch<\/bdi>/);
    assert.match(form, /name="title\.de-DE" lang="de-DE" dir="ltr" required/);
    assert.match(form, /name="titleEn" lang="en" dir="ltr" value=""/);

    const trip = starter('trip', { 'title.de-DE': 'Reise nach Bonn', 'event.de-DE': 'Treffpunkt am Bahnhof',
      start: '2028-03-01', end: '2028-03-03', zone: 'Etc/UTC' }, new Date('2028-02-10Z'), modules, locales).data;
    assert.ok('trip' in trip);
    assert.equal(trip.trip.title['de-DE'], 'Reise nach Bonn');
    assert.equal(trip.trip.title.en, undefined);
    assert.equal(trip.events[1].title['de-DE'], 'Treffpunkt am Bahnhof');
    assert.equal(trip.audiences.find(({ id }) => id === 'traveler')?.greeting['de-DE'], 'Deine Reise');
  });
});
