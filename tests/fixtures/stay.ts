import type { HomeProfile, StayImport } from '../../src/stay/model.ts';
import { copy, syntheticSeed } from './seed.ts';

export const guestPreviewClock = '2028-02-23T18:30:00Z';
export const guestPreviewCreated = '2028-02-07T20:00:00Z';
export const sampleGuide: HomeProfile = {
  id: 'sample-guest-guide', sections: [
    { key: 'arrivalAndAccess', title: copy('When you get here'), body: copy('Message your host in your existing conversation to coordinate arrival. Meet by the public library if you agree ahead of time.') },
    { key: 'foodAndKitchen', title: copy('Meals and groceries'), body: copy('Check with your host about meals. A public supermarket is a good first stop for your own snacks.') },
  ],
};
export const sampleStay: StayImport = {
  schemaVersion: 1,
  stay: {
    id: 'sample-south-bay', title: copy('Your South Bay stay'), area: copy('South Bay, California'),
    cityRegion: 'southern_california', timeZone: 'America/Los_Angeles', startDate: '2028-02-09', endDate: '2028-03-06', endStatus: 'tentative',
    homeProfileId: sampleGuide.id,
    availability: [{ date: '2028-02-23', status: 'after-work' }, { date: '2028-02-24', status: 'unavailable' }, { date: '2028-02-27', status: 'available' }],
  },
  member: { id: 'sample-guest-noor', displayName: copy('Noor'), ageBand: '18–20', interests: ['cars', 'engineering', 'quirky'],
    featuredIds: ['clutters', 'long-beach-swap', 'jurassic-tech', 'paramount-drivein'], excludedActivityIds: [],
    windows: [{ date: '2028-02-09', kind: 'arrival', activityIds: [] }, { date: '2028-02-27', kind: 'suggestion', activityIds: ['long-beach-swap', 'el-centro'] }],
    excursion: { activityId: 'el-centro', status: 'tentative', dates: [] },
  }, trips: [{ tripId: syntheticSeed.trip.id, role: 'traveler' }],
};
export const secondGuest: StayImport = { ...sampleStay, member: { ...sampleStay.member, id: 'sample-guest-salma', displayName: copy('Salma'),
  interests: ['nature', 'outdoors', 'art'], featuredIds: ['madrona', 'point-vicente'], excursion: undefined, windows: [],
  home: { sections: [{ key: 'foodAndKitchen', title: copy('Salma’s grocery plan'), body: copy('Plan a quick grocery stop together later in the week.') }] },
}, trips: [] };
export const futureGuest: StayImport = { ...secondGuest, stay: { ...sampleStay.stay, id: 'sample-future-stay', startDate: '2028-03-17', endDate: '2028-03-23', endStatus: 'confirmed', availability: [] },
  member: { ...secondGuest.member, id: 'sample-guest-leen', displayName: copy('Leen'), home: undefined, featuredIds: ['flight-path'], interests: ['aviation'] } };
