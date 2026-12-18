import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import ICAL from 'ical.js';
import { openDatabase } from '../server/database.ts';
import { createOwner } from '../server/owner.ts';
import { createApplication } from '../server/server.ts';
import { starter } from '../server/owner-records.ts';
import { importPlan, issueLinks } from '../scripts/plan-ops.ts';
import type { Seed, SeedEvent, TripSnapshot } from '../src/model.ts';
import { localClockInstant } from '../src/trip-collaboration.ts';
import { validateSeed } from '../src/seed.ts';

const origin = 'https://example.test';
const now = new Date('2028-05-20T15:00:00Z');
const modules = { trips: true, stays: false };
const locales = { defaultLocale: 'en', enabledLocales: ['en'] };
const jsonHeaders = { 'Content-Type': 'application/json', Origin: origin };
const display = (en: string) => ({ en });

function event(id: string, start: string, end: string, visibility: SeedEvent['visibility']): SeedEvent {
  return { id, kind: 'trip', title: display(id === 'meet' ? 'Dinner by the pier' : id),
    start: '2028-05-20T' + start + ':00Z', end: '2028-05-20T' + end + ':00Z', visibility, confidence: 'planned', calendarSemantics: 'opaque' };
}

function cookie(response: Response) {
  const value = response.headers.get('Set-Cookie')?.split(';')[0];
  assert.ok(value);
  return value;
}

function readReply(markup: string) {
  const proof = markup.match(/data-reply-proof="([a-f0-9]{64})"/)?.[1];
  const revision = markup.match(/data-version="([a-f0-9]{64})"/)?.[1];
  assert.ok(proof && revision);
  return { proof, revision };
}

test('local wall clock validation rejects DST gaps and ambiguous times', () => {
  assert.equal(localClockInstant('2028-03-12T02:30','America/Los_Angeles'), null);
  assert.equal(localClockInstant('2028-11-05T01:30','America/Los_Angeles'), null);
  assert.equal(localClockInstant('2028-05-20T18:00','America/Los_Angeles'), '2028-05-21T01:00:00.000Z');
});

test('a recipient sees their own flight and pickup first, with the host’s travel retained for reference', async () => {
  const database = openDatabase(':memory:');
  try {
    database.migrate();
    const seed = starter('trip', { start:'2028-05-20', end:'2028-05-22', zone:'Etc/UTC', titleEn:'Coastal weekend' }, now, modules, locales).data as Seed;
    const family = ['mom', 'sister'] as const;
    seed.audiences.find(({id})=>id==='mom')!.travelDatesLabel = display('Sam and Jules’ visit dates');
    seed.trip.destinationAirport = 'PDX';
    seed.trip.freeDaysTogether = ['2028-05-20', '2028-05-22'];
    seed.airports = { SJC:{ city:'San José', cityLabel:display('San José'), timeZone:'Etc/UTC' },
      YYZ:{ city:'Toronto', cityLabel:display('Toronto'), timeZone:'America/Toronto' }, PDX:{ city:'Portland', timeZone:'Etc/UTC' } };
    seed.flights = [{ id:'host-flight', flightNumber:'AS707', airline:'Example Air', origin:'SJC', destination:'PDX',
      scheduledDeparture:'2028-05-20T16:00:00Z', scheduledArrival:'2028-05-20T17:30:00Z', departureLocalDate:'2028-05-20',
      departureTimeZone:'Etc/UTC', arrivalTimeZone:'Etc/UTC', scheduledDurationMinutes:90, visibility:[...family,'traveler'],
      contextFor:[...family], contextTitle:display('The hosts arrive in Portland') }, {
      id:'family-flight', flightNumber:'AS708', airline:'Example Air', origin:'YYZ', destination:'PDX',
      scheduledDeparture:'2028-05-21T09:00:00-04:00', scheduledArrival:'2028-05-21T18:00:00Z', departureLocalDate:'2028-05-21',
      departureTimeZone:'America/Toronto', arrivalTimeZone:'Etc/UTC', scheduledDurationMinutes:300, visibility:[...family], contextFor:[],
    }];
    const freeDay = (date: string, end: string, contextFor?: SeedEvent['contextFor']): SeedEvent => ({
      ...event('free-' + date,'16:00','17:00',[...family,'friends']), kind:'availability', allDay:true, endDateExclusive:true, start:date, end, contextFor,
    });
    seed.events = [freeDay('2028-05-20','2028-05-21',[...family]), freeDay('2028-05-22','2028-05-23'), {
      ...event('family-meet','18:30','19:30',[...family]), kind:'pickup', title:display('Meet inside arrivals'),
      start:'2028-05-21T18:30:00Z', end:'2028-05-21T19:30:00Z', confidence:'estimate',
      dependsOn:['family-flight'], estimateWindowMinutesAfterArrival:[30,90],
    }, event('meet','20:00','21:00',['friends'])];
    const invalid = structuredClone(seed);
    invalid.flights[0].contextFor = ['self'];
    assert.throws(() => validateSeed(invalid), /Context audiences must be visible/);
    const validated = validateSeed(seed);
    await importPlan(database.sql, validated, now);
    const links = await issueLinks(database.sql, seed.trip.id, [...family,'traveler','friends'], origin, new Date('2028-05-25T00:00:00Z'), now);
    const load = (url: string, clock = now) => createApplication({database, now:clock})(new Request(url));
    const hero = (html: string) => html.match(/<section class="next-region[^"]*"[^]*?<\/section>/)?.[0] ?? '';
    for (const role of family) {
      const snapshot = await (await load(links[role]+'/api/snapshot')).json() as TripSnapshot;
      const inbound = snapshot.items.find(item => item.flight?.number === 'AS708');
      const pickup = snapshot.items.find(item => item.kind === 'pickup');
      assert.ok(inbound && pickup && inbound.relatedPickupId === pickup.id);
      const reference = snapshot.items.find(item=>item.title==='The hosts arrive in Portland');
      assert.ok(reference?.contextOnly && !reference.flight);
      assert.deepEqual(snapshot.freeDates,['2028-05-22']);
      const before = await (await load(links[role])).text();
      assert.match(hero(before),/Your flight and pickup[^]*?AS708[^]*?9:00[^]*?YYZ/);
      assert.ok(hero(before).includes(`#item-${pickup.id}`));
      assert.doesNotMatch(hero(before),/hosts arrive|Live status unavailable/);
      assert.match(before,/The hosts arrive in Portland[^]*?For reference/);
      assert.match(before,role==='mom' ? /<dt>[^]*?Sam and Jules’ visit dates[^]*?<dd>[^]*?May 20/ : /<dt>[^]*?Visit dates[^]*?<dd>[^]*?May 20/);
      const arriving = await (await load(links[role],new Date('2028-05-21T18:40:00Z'))).text();
      assert.match(hero(arriving),/Meet inside arrivals/);
      const after = await (await load(links[role],new Date('2028-05-22T12:00:00Z'))).text();
      assert.doesNotMatch(hero(after),/Next up|Free all day|No more plans today/);
      assert.match(hero(after),/class="next-region next-region-empty"\s+id="next"[^]*?data-global-message/);
    }
    const traveler = await (await load(links.traveler)).text();
    assert.match(hero(traveler),/AS707/);
    assert.doesNotMatch(traveler,/AS708|Meet inside arrivals/);
    const friends = await (await load(links.friends)).text();
    assert.match(friends, /overview-next[^]*?Dinner by the pier/);
    assert.doesNotMatch(friends,/AS708|Meet inside arrivals|Sam and Jules/);
  } finally { database.close(); }
});

test('separate pickup invitations share the same flight and pickup while keeping the rest of the trip private', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-pickup-test-'));
  const database = openDatabase(join(folder, 'instance.sqlite'));
  try {
    database.migrate();
    const seed = starter('trip', { start:'2028-05-20', end:'2028-05-22', zone:'Etc/UTC', titleEn:'Private weekend' }, now, modules, locales).data as Seed;
    seed.airports = { SJC:{ city:'San José', cityLabel:display('San José'), timeZone:'Etc/UTC' }, PDX:{ city:'Portland', timeZone:'Etc/UTC' } };
    seed.flights = [{ id:'sample-flight', flightNumber:'AS707', airline:'Alaska Airlines', origin:'SJC', destination:'PDX',
      scheduledDeparture:'2028-05-20T16:00:00Z', scheduledArrival:'2028-05-20T17:30:00Z',
      departureLocalDate:'2028-05-20', departureTimeZone:'Etc/UTC', arrivalTimeZone:'Etc/UTC',
      scheduledDurationMinutes:90, visibility:['mom','sister'] }];
    seed.events = [{ ...event('airport-ride','18:00','19:00',['mom','sister']), kind:'pickup', title:display('Meet at Arrivals'),
      description:display('Text your host from the curb after collecting your bags.'), confidence:'estimate',
      dependsOn:['sample-flight'], estimateWindowMinutesAfterArrival:[30,90] }, event('private-plan','20:00','21:00',['mom','sister'])];
    await importPlan(database.sql, seed, now);
    const key = randomBytes(32).toString('base64url');
    const owner = createOwner({ ...database, modules, origin, now: () => now, bootstrapToken:key });
    const viewer = createApplication({ database, owner, now });
    const signed = await viewer(new Request(origin+'/owner/v1',{method:'POST',headers:jsonHeaders,body:JSON.stringify({action:'sign-in',key})}));
    const auth = cookie(signed);
    const { csrf } = await signed.json() as {csrf:string};
    const host = (action: string, fields: Record<string,string>) => viewer(new Request(origin+'/owner/v1',{
      method:'POST', headers:{...jsonHeaders,Cookie:auth}, body:JSON.stringify({action,csrf,kind:'trip',id:seed.trip.id,...fields}),
    }));
    const review = await host('validate',{content:JSON.stringify(seed)});
    assert.equal(review.status,200);
    const {version} = await review.json() as {version:string};
    const invitations = [];
    for (const [role,name] of [['mom','Robin'],['sister','Taylor']] as const) {
      const saved = await host('save-stop',{version,stopTitleEn:`${name}, see you at the airport`,items:JSON.stringify(['sample-flight','airport-ride'])});
      assert.equal(saved.status,201);
      const {stop} = await saved.json() as {stop:string};
      const {preview,data} = await (await host('preview',{role,stop})).json() as {preview:string;data:TripSnapshot};
      assert.equal(data.focus,'pickup');
      assert.equal(data.items.length,2);
      const issue = await host('issue',{role,stop,preview,expires:'2028-05-28'});
      assert.equal(issue.status,201);
      invitations.push({ name, role, stop, ...await issue.json() as {link:string;invitation:string} });
    }
    for (const {name,link,invitation} of invitations) {
      const publicHtml = await (await viewer(new Request(invitation))).text();
      assert.doesNotMatch(publicHtml,/Robin|Taylor|AS707/);
      const page = await viewer(new Request(link));
      const html = await page.text();
      assert.match(html,new RegExp(`${name}, see you at the airport`));
      assert.match(html,/<dt>[^]*?Pickup date[^]*?<dd>[^]*?May 20/);
      assert.equal(page.headers.get('Set-Cookie'),null);
      assert.match(html,/Meet at Arrivals[^]*?collecting your bags[^]*?Scheduled arrival/);
      assert.match(html,/data-watch-trip/);
      assert.doesNotMatch(html,/private-plan|data-reply-api|data-trip-reply/);
    }
    const before = await Promise.all(invitations.map(async ({link}) => (await viewer(new Request(link+'/api/snapshot'))).json() as Promise<TripSnapshot>));
    seed.flights[0].scheduledDeparture = '2028-05-20T17:00:00Z';
    seed.flights[0].scheduledArrival = '2028-05-20T18:30:00Z';
    await importPlan(database.sql, seed, new Date(+now+60_000));
    const after = await Promise.all(invitations.map(async ({link}) => (await viewer(new Request(link+'/api/snapshot'))).json() as Promise<TripSnapshot>));
    for (const [index,snapshot] of after.entries()) {
      assert.notEqual(snapshot.revision,before[index].revision);
      assert.equal(snapshot.items.find(item=>item.flight)?.flight?.scheduledArrival,'2028-05-20T18:30:00.000Z');
      assert.equal(snapshot.items.find(item=>item.kind==='pickup')?.estimate?.start,'2028-05-20T19:00:00.000Z');
      assert.deepEqual(snapshot.items.map(item=>item.id).sort(),before[index].items.map(item=>item.id).sort());
    }
    const {link,role,stop,name} = invitations[0];
    assert.equal((await viewer(new Request(link+'/plan'))).status,404);
    assert.equal((await viewer(new Request(link+'/plan/api/snapshot'))).status,404);
    const revised = await (await host('validate',{content:JSON.stringify(seed)})).json() as {version:string};
    const oldTitle = display(`${name}, see you at the airport`);
    const entries = JSON.stringify(['airport-ride','sample-flight']);
    const optIn = await host('save-stop',{version:revised.version, stop, items:entries, stopTitleEn:oldTitle.en,
      stopVersion:JSON.stringify(oldTitle)+'|'+entries, includeTripPlan:'yes' });
    assert.equal(optIn.status,200);
    const preview = await (await host('preview',{role,stop})).json() as {data:TripSnapshot;linkedPlan:TripSnapshot};
    assert.equal(preview.data.items.length,2);
    assert.ok(preview.linkedPlan.items.some(item=>item.title==='private-plan'));
    assert.match(await (await viewer(new Request(link))).text(), /pickup-instructions[^]*?See the full itinerary/);
    assert.match(await (await viewer(new Request(link+'/plan'))).text(), /Arrival &amp; pickup|Arrival & pickup/);
    const combined = await viewer(new Request(link+'/plan/api/snapshot'));
    assert.equal(combined.status,200);
    assert.match(combined.headers.get('Cache-Control')??'', /no-store/);
    assert.match(await combined.text(),/private-plan/);
    assert.match(await (await viewer(new Request(link+'/plan/calendar.ics'))).text(),/private-plan/);
    assert.doesNotMatch(await (await viewer(new Request(link+'/calendar.ics'))).text(),/private-plan/);
    assert.equal((await viewer(new Request(invitations[1].link+'/plan/calendar.ics'))).status,404);
  } finally {
    database.close();
    await rm(folder,{recursive:true,force:true});
  }
});

test('stop invitations project each audience, collect independent replies, and publish an approved change on the same link', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wayhearth-stop-test-'));
  const database = openDatabase(join(folder, 'instance.sqlite'));
  try {
    database.migrate();
    const seed = starter('trip', { start:'2028-05-21', end:'2028-05-22', zone:'Etc/UTC',
      titleEn:'Private weekend title' }, now, modules, locales).data as Seed;
    seed.trip.friendsTitle = { en: 'Weekend by the harbor' };
    seed.trip.hostVisitStart = '2028-05-20';
    seed.airports = {
      SJC: { city:'San José', cityLabel:display('San José'), timeZone:'Etc/UTC' },
      PDX: { city:'Portland', timeZone:'Etc/UTC' },
    };
    seed.flights.push({
      id:'sample-leg', flightNumber:'AS707', airline:'Alaska Airlines', origin:'SJC', destination:'PDX',
      scheduledDeparture:'2028-05-20T22:00:00Z', scheduledArrival:'2028-05-20T23:30:00Z',
      departureLocalDate:'2028-05-20', departureTimeZone:'Etc/UTC', arrivalTimeZone:'Etc/UTC',
      scheduledDurationMinutes:90, visibility:['self'],
    });
    seed.events.push(event('meet','18:00','19:00',['friends','sister']),event('family-plan','16:00','17:00',['sister']),
      event('other-location','20:00','21:00',['friends','self']));
    await importPlan(database.sql, seed, now);
    const bootstrap = randomBytes(32).toString('base64url');
    const owner = createOwner({ ...database, modules, origin, now: () => now, bootstrapToken: bootstrap });
    const viewer = createApplication({ database, owner, now });
    const signed = await viewer(new Request(origin + '/owner/v1', { method:'POST',headers:jsonHeaders,body:JSON.stringify({action:'sign-in',key:bootstrap}) }));
    const hostCookie = cookie(signed);
    const { csrf } = await signed.json() as { csrf: string };
    const aid = seed.trip.id;
    const host = (action: string, data: Record<string,string> = {}) => viewer(new Request(origin+'/owner/v1', {
      method:'POST',headers:{...jsonHeaders,Cookie:hostCookie},body:JSON.stringify({action,csrf,kind:'trip',id:aid,...data}),
    }));
    const workbench = async () => (await viewer(new Request(origin+'/owner/trip?kind=trip&id='+aid,{headers:{Cookie:hostCookie}}))).text();
    const version = (await (await host('validate',{content:JSON.stringify(seed)})).json() as {version:string}).version;
    const stopResponse = await host('save-stop',{version,stopTitleEn:'Alder Bay',items:JSON.stringify(['meet','family-plan'])});
    assert.equal(stopResponse.status,201);
    const {stop} = await stopResponse.json() as {stop:string};
    assert.equal((await host('preview',{role:'mom',stop})).status,404);
    assert.equal((await host('issue',{role:'mom',stop,expires:'2028-05-30'})).status,404);
    const organizerHtml = await workbench();
    assert.match(organizerHtml,/AS707/);
    assert.match(organizerHtml,/datetime="2028-05-20T23:30:00Z"/);
    assert.match(organizerHtml, /name="role" value="friends"[^]*?Share itinerary/);
    assert.doesNotMatch(organizerHtml.match(/<section id="stops">[^]*?<\/section>/)![0], /<option value="mom"/);
    const generalPreview = await (await host('preview',{role:'friends'})).json() as { preview:string; schedule:{title:string}[] };
    assert.deepEqual(generalPreview.schedule.map(entry => entry.title), ['Dinner by the pier', 'other-location']);
    const generalIssue = await viewer(new Request(origin+'/owner', {
      method: 'POST', headers: { Origin: origin, Cookie: hostCookie },
      body: new URLSearchParams({ action:'issue', csrf, kind:'trip', id:aid, role:'friends', preview:generalPreview.preview, expires:'2028-05-30' }),
    }));
    assert.equal(generalIssue.status, 201);
    const generalChatUrl = new URL((await generalIssue.text()).match(/id="invitation-url"[^>]+value="([^"]+)"/)![1]);
    assert.equal(generalChatUrl.pathname, '/invite/trip');
    const generalLink = origin + '/' + generalChatUrl.hash.slice(1);
    const generalViewer = await viewer(new Request(generalLink));
    assert.equal(generalViewer.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(generalViewer.headers.get('Set-Cookie'), null);
    const generalHtml = await generalViewer.text();
    assert.match(generalHtml, /trip-overview/);
    assert.match(generalHtml, /Weekend by the harbor/);
    assert.match(generalHtml, /Dinner by the pier/);
    assert.doesNotMatch(generalHtml, /Private weekend title|family-plan|AS707|data-reply-api|Trip updates/);
    const generalUids = async () => new ICAL.Component(ICAL.parse(await (await viewer(new Request(generalLink+'/calendar.ics'))).text()))
      .getAllSubcomponents('vevent').map(entry => entry.getFirstPropertyValue('uid')).sort();
    const generalBefore = await generalUids();
    const inFlight = {version,item:'meet',mode:'move',start:'2028-05-20T22:15'};
    const blocked = await (await host('plan-review',inFlight)).json() as { conflict:string; firstOpen:string; proof:string };
    assert.equal(blocked.conflict,'sample-leg');
    assert.match(blocked.firstOpen,/T23:30/);
    assert.equal((await host('plan-publish',{...inFlight,proof:blocked.proof})).status,409);

    async function invite(role: string) {
      const previewResponse = await host('preview',{role,stop});
      assert.equal(previewResponse.status,200);
      const preview = await previewResponse.json() as { preview:string; schedule:{title:string}[] };
      const issued = await host('issue',{role,stop,preview:preview.preview,expires:'2028-05-30'});
      assert.equal(issued.status,201);
      return { preview, ...await issued.json() as {link:string;invitation:string} };
    }

    const family = await invite('sister');
    const friends = await invite('friends');
    assert.deepEqual(friends.preview.schedule.map(({title})=>title),['Dinner by the pier']);
    assert.deepEqual(family.preview.schedule.map(({title})=>title),['family-plan','Dinner by the pier']);
    const inviteUrl = new URL(friends.invitation);
    const token = new URL(friends.link).pathname.slice(1);
    assert.equal(inviteUrl.hash,'#'+token);
    assert.equal(inviteUrl.pathname,'/invite/trip');
    const unfurl = await viewer(new Request(inviteUrl,{headers:{'User-Agent':'Messages Preview'}}));
    const previewBody = await unfurl.text();
    assert.match(previewBody,/og:title" content="Trip invitation/);
    assert.match(previewBody,/https:\/\/example.test\/ui\/brand\/trip-invite-v2\.jpg/);
    assert.match(previewBody,/invitation-trip-480\.webp/);
    assert.match(previewBody,/name="twitter:card" content="summary_large_image"/);
    assert.doesNotMatch(previewBody,/Alder Bay|Dinner by the pier|Private weekend title|family-plan/);
    assert.ok(!previewBody.includes(token));
    assert.equal(unfurl.headers.get('Referrer-Policy'),'no-referrer');
    const crawlerImage = await viewer(new Request(origin+'/ui/brand/trip-invite-v2.jpg'));
    assert.equal(crawlerImage.headers.get('Content-Type'),'image/jpeg');
    assert.match(crawlerImage.headers.get('Cache-Control') ?? '', /immutable/);
    assert.equal((await viewer(new Request(origin+'/ui/brand/trip-invite-v1.jpg'))).status, 200);

    const fromA = await viewer(new Request(friends.link));
    const aCookie = cookie(fromA);
    const controls = readReply(await fromA.text());
    const fromB = await viewer(new Request(friends.link));
    const bCookie = cookie(fromB);
    const bControls = readReply(await fromB.text());
    assert.notEqual(aCookie,bCookie);
    assert.notEqual(controls.proof,bControls.proof);
    const initialResponse = await viewer(new Request(friends.link+'/api/snapshot'));
    const initial = await initialResponse.json() as TripSnapshot;
    assert.equal(initial.title,'Alder Bay');
    assert.equal(initial.items.length,1);
    assert.equal(initial.nights,0);
    assert.equal(initial.greeting,'');
    const item=initial.items[0].id;

    const post = (link: string, participant: string, data: Record<string, unknown>, site=origin) =>
      viewer(new Request(link+'/api/reply',{method:'POST',headers:{...jsonHeaders,Origin:site,Cookie:participant},body:JSON.stringify(data)}));
    assert.equal((await post(friends.link,aCookie,{...controls,item,action:'respond',choice:'going',name:'Maya'},'https://other.test')).status,403);
    assert.equal((await post(friends.link,bCookie,{...controls,item,action:'respond',choice:'going'})).status,403);
    assert.equal((await post(friends.link,aCookie,{...controls,item,action:'respond',choice:'going',name:'Maya'})).status,200);
    assert.equal((await post(friends.link,bCookie,{...bControls,item,action:'respond',choice:'maybe',name:'Rami'})).status,200);
    assert.equal((await post(friends.link,aCookie,{...controls,item,action:'suggest',start:'2028-05-20T20:30'})).status,200);
    const html = await workbench();
    assert.match(html,/Maya/);
    assert.match(html,/Rami/);
    assert.match(html,/Review time change/);
    const uid = async (link:string) => new ICAL.Component(ICAL.parse(await (await viewer(new Request(link+'/calendar.ics'))).text()))
      .getFirstSubcomponent('vevent')!.getFirstPropertyValue('uid');
    const originalUid=await uid(friends.link);
    const proposal = await database.db.prepare('SELECT id FROM trip_time_proposals').first<string>('id');
    assert.ok(proposal);
    const clashData = {version,item:'meet',mode:'move',start:'2028-05-20T20:30',proposal};
    const clash = await (await host('plan-review',clashData)).json() as {conflict:string;firstOpen:string;proof:string};
    assert.equal(clash.conflict,'other-location');
    assert.match(clash.firstOpen,/T21:00/);
    assert.equal((await host('plan-publish',{...clashData,proof:clash.proof})).status,409);
    const edit = {...clashData,start:'2028-05-20T21:00'};
    const review = await host('plan-review',edit);
    assert.equal(review.status,200);
    const {proof:approval} = await review.json() as {proof:string};
    assert.equal((await host('plan-publish',{...edit,proof:approval})).status,200);
    assert.equal((await host('plan-publish',{...edit,proof:approval})).status,409);

    const updated = await (await viewer(new Request(friends.link+'/api/snapshot'))).json() as TripSnapshot;
    assert.equal(updated.items[0].id,item);
    assert.match(updated.items[0].start,/T21:00/);
    assert.equal(await uid(friends.link),originalUid);
    const generalAfter = await (await viewer(new Request(generalLink+'/api/snapshot'))).json() as TripSnapshot;
    const changedPlan = generalAfter.items.find(entry => entry.id === item)!;
    assert.match(changedPlan.start, /T21:00/);
    assert.deepEqual(await generalUids(), generalBefore);
    assert.equal((await post(friends.link,aCookie,{...controls,item,action:'respond',choice:'going'})).status,409);
    assert.match(await (await viewer(new Request(friends.link,{headers:{Cookie:aCookie}}))).text(),/The timing changed. Please reply again./);
    assert.equal(await database.db.prepare('SELECT COUNT(*) AS n FROM trip_time_proposals WHERE closed_at IS NULL').first('n'),0);
    assert.equal((await host('revoke',{reference:await database.db.prepare("SELECT substr(digest,1,16) AS reference FROM audience_links WHERE role='friends' AND stop_id IS NOT NULL").first<string>('reference') ?? ''})).status,200);
    assert.equal((await viewer(new Request(friends.link))).status,404);
    assert.equal((await viewer(new Request(family.link))).status,200);
    assert.equal((await viewer(new Request(friends.link+'/calendar.ics'))).status,404);
    assert.equal((await viewer(new Request(generalLink))).status,200);
  } finally {
    database.close();
    await rm(folder,{force:true,recursive:true});
  }
});
