import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clockParts, localDateLabel, moneyLabel, mixedRuns } from '../src/i18n/format.ts';
import { messageManifest } from '../src/i18n/manifest.ts';
import { translationTemplate } from '../src/i18n/pack-contract.ts';
import { publicTerminal } from '../src/i18n/public-terms.ts';
import { validateSeed } from '../src/seed.ts';
import { syntheticSeed } from './fixtures/seed.ts';

test('the reference template contains UI, organizer, planner and export resources', () => {
  for (const namespace of ['trip', 'guest', 'projection', 'exports', 'exportActions'] as const) {
    assert(Object.keys(messageManifest[namespace].en).length > 0);
  }
  const template = translationTemplate('de-DE');
  for (const key of ['trip.schedule', 'guest.welcome.named', 'owner.signIn', 'planner.saved', 'exports.fileBase']) assert(template[key], key);
});

test('calendar dates, airport clocks and currency format in the selected locale', () => {
  assert.equal(localDateLabel('2031-12-24', 'en', 'full'), 'December 24, 2031');
  assert.match(localDateLabel('2031-12-24', 'de-DE', 'full'), /24.*Dezember 2031/);
  assert.deepEqual(clockParts('2031-12-24T20:00:00Z', 'America/Los_Angeles', 'en'), { clock: '12:00', period: 'PM' });
  assert.equal(moneyLabel(30.5, 'en'), '$30.5');
  assert(mixedRuns('12:00 · $15–$30').filter(run => run.ltr).length >= 2);
});

test('trip imports retain explicit terminal labels and reject unknown unlabelled locations', () => {
  const seed = structuredClone(syntheticSeed);
  seed.events[0].location = 'Harbor Annex';
  assert.throws(() => validateSeed(seed), /locationLabel/);
  seed.events[0].locationLabel = { en: 'Harbor Annex' };
  seed.flights[0].departureTerminal = 'North Gate';
  assert.throws(() => validateSeed(seed), /departureTerminalLabel/);
  seed.flights[0].departureTerminalLabel = { en: 'North Gate' };
  assert.equal(validateSeed(seed).flights[0].departureTerminalLabel?.en, 'North Gate');
  assert.equal(publicTerminal('Terminal 3')?.en, 'Terminal 3');
});
