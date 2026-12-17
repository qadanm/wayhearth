import { guideCopy } from '../src/stay/guide-copy.ts';
import type { HomeProfile, StayImport } from '../src/stay/model.ts';
import type { InstallationConfig } from '../src/installation.ts';
import { canonicalLocale } from '../src/i18n/registry.ts';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { locales as referenceLocales } from '../src/model.ts';
import type { Locale, Seed } from '../src/model.ts';
import type { Provider } from '../src/live/model.ts';
import type { Sql } from '../scripts/database.ts';
import { invitePath } from '../src/brand.ts';
import { localClockValue } from '../src/trip-collaboration.ts';
import { interactionCopy } from '../src/i18n/trip-interaction.ts';
import { applyTripEdit, canEditTime, currentOwnerInbox, dismissProposal, organizerToday, saveTripStop, stopVersion, tripEdit, tripStops } from './owner-trip.ts';
import { reviewTiming, stopEditor, timingEditor, workbench, workbenchPath } from './owner-trip-view.ts';
import { shareOrigin } from '../scripts/plan-ops.ts';
import { ownerMessages } from './owner-copy.ts';
import {
  applyOperationalUpdate, enabled, guideStarter, library, linkList, normalizedDocument, planDay, record, recordRevision,
  retire, reviseBasics, reviseBusyWindow, reviseEntry, reviseGuestGuide, saveDocument, share, sharePreview, starter,
} from './owner-records.ts';
import type { Fields, Modules, RecipientPreview } from './owner-records.ts';
import { basicsPage, editor, issuedPage, libraryPage, newGuidePage, previewPage, revokePage, shell, signIn, startForm, stayGuidePath } from './owner-view.ts';
import type { OwnerView } from './owner-view.ts';

export interface OwnerOptions {
  sql: Sql;
  db: D1Database;
  modules: Modules;
  providers?: readonly Provider[];
  origin: string;
  bootstrapToken?: string;
  locale?: Locale;
  enabledLocales?: readonly Locale[];
  authoredContentPolicy?: 'strict' | 'explicit-fallback';
  brand?: string;
  installation?: InstallationConfig;
  defaultTimeZone?: string;
  linkTtlDays?: number;
  now?: () => Date;
  state?: OwnerStateStore;
  serializeWrite?: (write: () => Promise<Response>, busy: () => Response) => Promise<Response>;
}

const day = 86_400_000;
const sessionSeconds = 8 * 60 * 60;
const retryWindow = 5 * 60_000;
const maxBody = 1_048_576;
const cookieName = 'wayhearth_owner';

const privateHeaders = {
  'cache-control': 'private, no-store',
  // Native form posts omit Origin under no-referrer. This session is same-origin only;
  // the separate public bearer routes continue to use no-referrer.
  'referrer-policy': 'same-origin',
  'x-robots-tag': 'noindex, nofollow, noarchive',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function response(body: string, status: number, json: boolean, extras?: Record<string, string>) {
  return new Response(body, {
    status, headers: { ...privateHeaders, 'content-type': json ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8', ...extras },
  });
}

function json(body: unknown, status = 200, extras?: Record<string, string>) {
  return response(JSON.stringify(body), status, true, extras);
}

function hash(value: string) {
  return createHash('sha256').update(value).digest();
}

const nonce = () => randomBytes(32).toString('base64url');
const sessionToken = (request: Request) => request.headers.get('cookie')?.split(';').map((entry) => entry.trim())
  .find((entry) => entry.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);

async function fields(request: Request): Promise<Fields> {
  if (Number(request.headers.get('content-length') ?? 0) > maxBody) throw new Error('large');
  const type = request.headers.get('content-type')?.split(';', 1)[0];
  if (type !== 'application/json' && type !== 'application/x-www-form-urlencoded') throw new Error('type');
  if (!request.body) throw new Error('fields');
  const stream = request.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let bytes = 0;
  try {
    for (let chunk = await stream.read(); !chunk.done; chunk = await stream.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > maxBody) {
        await stream.cancel();
        throw new Error('large');
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    body += decoder.decode();
  } finally {
    stream.releaseLock();
  }
  const data: unknown = type === 'application/json' ? JSON.parse(body) : Object.fromEntries(new URLSearchParams(body));
  if (!data || typeof data !== 'object' || Array.isArray(data) || Object.values(data).some((value) => typeof value !== 'string')) throw new Error('fields');
  return data as Fields;
}

interface Session { hash: string; csrf: string; expires: number }

export interface OwnerState {
  session?: Session;
  failed: number;
  retryAt: number;
}

export interface OwnerStateStore {
  read(): OwnerState | undefined;
  write(state: OwnerState): void;
}

export function createOwner(options: OwnerOptions): (request: Request) => Promise<Response> {
  const { db, sql, modules } = options;
  const origin = shareOrigin(options.origin);
  const secure = origin.startsWith('https:');
  const defaultLocale = options.locale ?? 'en';
  const locales = { defaultLocale, enabledLocales: options.enabledLocales ?? referenceLocales, authoredContentPolicy: options.authoredContentPolicy };
  const fallbackLocale = options.authoredContentPolicy === 'explicit-fallback' ? defaultLocale : undefined;
  const languageCookie = `${options.installation?.localization.preferenceScope ?? 'wayhearth'}-owner-language`;
  const now = options.now ?? (() => new Date());
  const ttl = options.linkTtlDays ?? 30;
  const defaultZone = options.defaultTimeZone ?? 'Etc/UTC';
  const credential = options.bootstrapToken;
  if (credential && !/^[A-Za-z0-9_-]{32,160}$/.test(credential)) throw new Error('The organizer key must be a random base64url credential of at least 32 characters.');
  const credentialHash = credential ? hash(credential) : null;
  const purposeKey = (purpose: string) => createHmac('sha256', credentialHash ?? randomBytes(32)).update(purpose).digest();
  const proofKey = purposeKey('wayhearth organizer proof v1');
  const sessionKey = purposeKey('wayhearth organizer session v1');
  const sessionHash = (token: string) => createHmac('sha256', sessionKey).update(token).digest();
  let memory: OwnerState | undefined;
  const state = options.state ?? { read: () => memory, write: (value: OwnerState) => { memory = value; } };
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = options.serializeWrite ?? ((write: () => Promise<Response>) => {
    const result = queue.then(write);
    queue = result.catch(() => undefined);
    return result;
  });

  function cookie(value: string, duration: number) {
    return `${cookieName}=${value}; Path=/owner; HttpOnly; SameSite=Strict; Max-Age=${duration}${secure ? '; Secure' : ''}`;
  }

  function checkSession(request: Request): Session | undefined {
    const token = sessionToken(request);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return undefined;
    const session = state.read()?.session;
    if (!session || session.expires <= Date.now()) return undefined;
    return timingSafeEqual(Buffer.from(session.hash, 'hex'), sessionHash(token)) ? session : undefined;
  }

  function proof(current: Session, preview: RecipientPreview) {
    return createHmac('sha256', proofKey).update(JSON.stringify([
      current.csrf, preview.kind, preview.id, preview.role, preview.stopId, preview.revision,
    ])).digest('base64url');
  }

  return async function owner(request: Request) {
    const url = new URL(request.url);
    const explicitLocale = canonicalLocale(url.searchParams.get('lang'));
    const header = request.headers.get('cookie')?.split(';').map((part) => part.trim()).find((part) => part.startsWith(languageCookie + '='));
    const storedLocale = canonicalLocale(header?.slice(languageCookie.length + 1));
    const locale = [explicitLocale, storedLocale].find((tag) => tag && locales.enabledLocales.includes(tag)) ?? defaultLocale;
    const copy = ownerMessages(locale);
    const interaction = interactionCopy(locale);
    const languageHref = request.method === 'GET' && url.pathname !== '/owner/v1' ? (tag: string) => {
      const next = new URL(url);
      next.searchParams.set('lang', tag);
      return next.pathname + next.search;
    } : undefined;
    const view: OwnerView = { locale, copy, brand: options.brand ?? 'Wayhearth', installation: options.installation,
      modules, enabledLocales: locales.enabledLocales, fallbackLocale, languageHref };

    function error(text: string, code: number, api: boolean, current?: Session) {
      return api ? json({ error: text }, code) : response(current
        ? shell(view, `<p><a href="/owner">${copy.back}</a></p>`, current.csrf, { kind: 'alert', text })
        : signIn(view, text), code, false);
    }

    async function showHome(current: Session, api: boolean, feedback?: string) {
      const [records, links] = await Promise.all([library(sql, modules, locale, fallbackLocale), linkList(sql, modules)]);
      return api ? json({ schemaVersion: 1, csrf: current.csrf, records, links, message: feedback })
        : response(libraryPage(view, current.csrf, records, links, feedback, modules.trips ? await organizerToday(db, now()) : undefined), 200, false);
    }

    async function showTrip(current: Session, seed: Seed, api: boolean, feedback?: string) {
      const [stops, allLinks, inbox] = await Promise.all([
        tripStops(db, seed.trip.id), linkList(sql, { trips: true, stays: false }),
        currentOwnerInbox(db, seed, locale, now(), options.providers ?? []),
      ]);
      const links = allLinks.filter(link => link.target === seed.trip.id);
      return api ? json({ id: seed.trip.id, stops, links, inbox, version: await recordRevision(seed) })
        : response(workbench(view, current.csrf, seed, stops, inbox, links, now(), feedback), 200, false);
    }

    async function read(url: URL, current: Session, api: boolean) {
      if (url.pathname === '/owner' || url.pathname === '/owner/' || url.pathname === '/owner/v1') return showHome(current, api);
      const kind = url.searchParams.get('kind') ?? undefined;
      if (!enabled(kind, modules)) return error(copy.missing, 404, api, current);
      if (kind === 'trip' && ['/owner/trip','/owner/stop','/owner/timing'].includes(url.pathname)) {
        const seed = await record(sql, kind, url.searchParams.get('id') ?? '') as Seed | null;
        if (!seed) return error(copy.missing, 404, api, current);
        if (url.pathname === '/owner/trip') return showTrip(current, seed, api);
        const revision = await recordRevision(seed);
        const stops = await tripStops(db, seed.trip.id);
        if (url.pathname === '/owner/stop') {
          const id = url.searchParams.get('stop');
          const stop = id ? stops.find(value => value.id === id) : undefined;
          if (id && !stop) return error(copy.missing, 404, api, current);
          return response(stopEditor(view, current.csrf, seed, revision, stop), 200, false);
        }
        const proposal = url.searchParams.get('proposal');
        let item = url.searchParams.get('item');
        let fields: Fields = {};
        if (proposal) {
          const inbox = await currentOwnerInbox(db, seed, locale, now(), options.providers ?? []);
          const suggestion = inbox.proposals.find(row => row.id === proposal && row.item);
          if (!suggestion) return error(copy.versionConflict, 409, api, current);
          item = await db.prepare('SELECT item_id FROM item_versions WHERE trip_id=? AND public_id=?')
            .bind(seed.trip.id, suggestion.publicId).first<string>('item_id');
          if (!item) return error(copy.missing, 404, api, current);
          fields = { proposal, start: localClockValue(suggestion.start, seed.trip.timeZone) };
        }
        const event = item ? seed.events.find(value => value.id === item && canEditTime(value)) : undefined;
        if (item && !event) return error(copy.missing, 404, api, current);
        return response(timingEditor(view, current.csrf, seed, revision, item ?? 'plan-' + crypto.randomUUID(), stops, event, fields), 200, false);
      }
      if (url.pathname === '/owner/new' && (kind === 'trip' || kind === 'stay')) {
        return response(shell(view, `<a class="owner-back" href="/owner">${copy.back}</a>${startForm(view, current.csrf, kind, defaultZone)}`, current.csrf), 200, false);
      }
      if (url.pathname === '/owner/stay-guide' && kind === 'stay') {
        const id = url.searchParams.get('id') ?? '';
        const saved = await record(sql, kind, id) as StayImport | null;
        if (!saved) return error(copy.missing, 404, api, current);
        const guide = { id, sections: saved.member.home?.sections ?? [] };
        return response(newGuidePage(view, current.csrf, { guide, revision: await recordRevision(saved), guest: true },
          url.searchParams.get('section') ?? undefined, undefined,
          url.searchParams.get('saved') === '1' ? { kind: 'status', text: copy.saved } : undefined), 200, false);
      }
      if (url.pathname === '/owner/new' && kind === 'guide') return response(newGuidePage(view, current.csrf), 200, false);
      if (url.pathname === '/owner/basics' && kind === 'guide') {
        const id = url.searchParams.get('id') ?? '';
        const guide = await record(sql, kind, id) as HomeProfile | null;
        if (!guide) return error(copy.missing, 404, api, current);
        return response(newGuidePage(view, current.csrf, { guide, revision: await recordRevision(guide) }, url.searchParams.get('section') ?? undefined), 200, false);
      }
      if (url.pathname === '/owner/basics' && (kind === 'trip' || kind === 'stay')) {
        const id = url.searchParams.get('id') ?? '';
        const data = await record(sql, kind, id);
        if (!data) return error(copy.missing, 404, api, current);
        const guides = kind === 'stay' ? await library(sql, { trips: false, stays: true }, locale, fallbackLocale) : [];
        return response(basicsPage(view, current.csrf, kind, id, await recordRevision(data), data, guides), 200, false);
      }
      if (url.pathname === '/owner/edit') {
        const id = url.searchParams.get('id');
        const data = id ? await record(sql, kind, id) : null;
        if (id && !data) return error(copy.missing, 404, api, current);
        return response(editor(view, current.csrf, { kind, content: data ? JSON.stringify(data, null, 2) : kind === 'activities' ? '[]' : '{}' }), 200, false);
      }
      return error(copy.missing, 404, api, current);
    }

    async function write(current: Session, input: Fields, api: boolean): Promise<Response> {
      if (input.action === 'sign-out') {
        const previous = state.read();
        if (previous) state.write({ ...previous, session: undefined });
        const headers = { 'set-cookie': cookie('', 0) };
        return api ? json({ signedOut: true }, 200, headers) : response('', 303, false, { ...headers, location: '/owner' });
      }
      const kind = input.kind;
      if (!enabled(kind, modules)) return error(copy.missing, 404, api, current);
      const instant = now();
      if (kind === 'trip' && ['save-stop','dismiss-proposal','plan-review','plan-publish'].includes(input.action ?? '')) {
        const seed = await record(sql, kind, input.id ?? '') as Seed | null;
        if (!seed) return error(copy.missing, 404, api, current);
        const revision = await recordRevision(seed);
        if (input.action === 'dismiss-proposal') {
          if (!await dismissProposal(db, seed.trip.id, input.proposal ?? '', instant)) return error(copy.missing, 404, api, current);
          return showTrip(current, seed, api, interaction.dismissed);
        }
        if (input.version !== revision) return error(copy.versionConflict, 409, api, current);
        if (input.action === 'save-stop') {
          const stop = await saveTripStop(db, seed, input, locales, instant);
          if (!stop) return error(copy.versionConflict, 409, api, current);
          if (api) return json({ stop }, input.stop ? 200 : 201);
          return response('', 303, false, { location: workbenchPath(seed.trip.id) + '#stops' });
        }
        let edit;
        try { edit = await tripEdit(db, seed, input, locales, instant, locale, options.providers ?? []); }
        catch {
          if (api) return error(interaction.invalidTime, 400, api, current);
          const previous = seed.events.find(event => event.id === input.item);
          return response(timingEditor(view, current.csrf, seed, revision, input.item ?? 'plan-' + crypto.randomUUID(),
            await tripStops(db, seed.trip.id), previous, input, copy.invalid), 400, false);
        }
        const approval = createHmac('sha256', proofKey).update(JSON.stringify([
          current.csrf, revision, edit.event, edit.stop?.id, edit.stop && stopVersion(edit.stop), edit.proposal,
        ])).digest('base64url');
        if (input.action === 'plan-review') {
          return api ? json({ item: edit.event, conflict: edit.conflict?.id, firstOpen: edit.firstOpen, proof: approval })
            : response(reviewTiming(view,current.csrf,seed,revision,edit,input,approval),200,false);
        }
        if (edit.conflict || input.proof !== approval || !await applyTripEdit(db, seed, edit, instant)) {
          return error(copy.versionConflict, 409, api, current);
        }
        if (api) return json({ item: edit.event, published: true });
        return response('', 303, false, { location: workbenchPath(seed.trip.id) + '#plan' });
      }
      if (input.action === 'create' && (kind === 'trip' || kind === 'stay')) {
        const draft = starter(kind, input, instant, modules, locales);
        await saveDocument(sql, kind, draft.data, instant);
        return showHome(current, api, copy.saved);
      }
      if (input.action === 'create-guide' && kind === 'guide') {
        const previous = input.id ? await record(sql, kind, input.id) as HomeProfile | null : null;
        if (input.id && !previous) return error(copy.missing, 404, api, current);
        if (previous && input.version !== await recordRevision(previous)) return error(copy.versionConflict, 409, api, current);
        const draft = guideStarter(input, modules, locales, previous ?? undefined);
        await saveDocument(sql, kind, draft.data, instant);
        return api ? showHome(current, api, copy.saved) : response('', 303, false, {
          location: '/owner/basics?kind=guide&id=' + encodeURIComponent(draft.id) + '&section=' + encodeURIComponent(input.section ?? 'arrivalAndAccess') + '&lang=' + encodeURIComponent(locale),
        });
      }
      if (kind === 'stay' && ['save-entry', 'save-guest-guide', 'save-busy', 'save-busy-row', 'remove-busy-row'].includes(input.action ?? '')) {
        const saved = await record(sql, kind, input.id ?? '') as StayImport | null;
        if (!saved) return error(copy.missing, 404, api, current);
        const revision = await recordRevision(saved);
        if (input.version !== revision) return error(copy.versionConflict, 409, api, current);
        const editingGuide = input.action === 'save-guest-guide';
        let updated;
        try {
          updated = editingGuide ? reviseGuestGuide(saved, input, modules, locales)
            : input.action === 'save-entry' ? reviseEntry(saved, input, modules, locales)
            : input.action === 'save-busy' ? normalizedDocument('stay', { ...saved, stay: { ...saved.stay, busy: JSON.parse(input.busy ?? '') } }, modules, locales)
            : reviseBusyWindow(saved, input, modules, locales);
        } catch {
          if (api || input.action === 'save-entry') return error(copy.invalid, 400, api, current);
          const labels = guideCopy(locale);
          const id = saved.member.id;
          const html = editingGuide
            ? newGuidePage(view, current.csrf, { guide: { id, sections: saved.member.home?.sections ?? [] }, revision, guest: true },
              input.section, input, { kind: 'alert', text: labels.reviewGuideFields })
            : basicsPage(view, current.csrf, 'stay', id, revision, saved,
              await library(sql, { trips: false, stays: true }, locale, fallbackLocale), input, { kind: 'alert', text: labels.reviewBusyFields });
          return response(html, 400, false);
        }
        await saveDocument(sql, kind, updated.data, instant);
        if (!api && editingGuide) return response('', 303, false, { location: stayGuidePath(updated.id, locale, input.section) + '&saved=1' });
        if (!api && input.action !== 'save-entry') {
          const guides = await library(sql, { trips: false, stays: true }, locale, fallbackLocale);
          return response(basicsPage(view, current.csrf, 'stay', updated.id, await recordRevision(updated.data), updated.data, guides,
            undefined, { kind: 'status', text: copy.saved }), 200, false);
        }
        return showHome(current, api, copy.saved);
      }
      if ((input.action === 'basics' || input.action === 'new-day-plan') && (kind === 'trip' || kind === 'stay')) {
        const saved = await record(sql, kind, input.id ?? '');
        if (!saved) return error(copy.missing, 404, api, current);
        if (input.version !== await recordRevision(saved)) return error(copy.versionConflict, 409, api, current);
        if (input.action === 'new-day-plan' && kind !== 'trip') return error(copy.invalid, 400, api, current);
        let proposal;
        try {
          proposal = input.action === 'basics' ? await reviseBasics(sql, kind, saved, input, modules, locales)
            : planDay(saved as Seed, input, modules, locales);
        } catch {
          if (api || kind !== 'trip' || input.action !== 'basics') return error(copy.invalid, 400, api, current);
          return response(basicsPage(view, current.csrf, kind, input.id!, input.version!, saved, [], input, { kind: 'alert', text: copy.invalid }), 400, false);
        }
        await saveDocument(sql, kind, proposal.data, instant);
        return showHome(current, api, copy.saved);
      }
      if ((input.action === 'preview' || input.action === 'issue') && (kind === 'trip' || kind === 'stay')) {
        const selection = await sharePreview(db, kind, input.id, input.role, locale, modules, instant, options.providers ?? [], input.stop);
        if (!selection) return error(copy.missing, 404, api, current);
        const approval = proof(current, selection);
        if (input.action === 'preview') {
          const expires = new Date(instant.getTime() + ttl * day).toISOString().slice(0, 10);
          return api ? json({ ...selection, preview: approval, expires })
            : response(previewPage(view, current.csrf, selection, expires, approval), 200, false);
        }
        if (input.preview !== approval) return error(copy.versionConflict, 409, api, current);
        const expires = /^\d{4}-\d{2}-\d{2}$/.test(input.expires ?? '') ? new Date(`${input.expires}T00:00:00Z`) : new Date(NaN);
        if (!Number.isFinite(+expires) || expires <= instant || expires.toISOString().slice(0, 10) !== input.expires ||
          +expires - +instant > 3650 * day) return error(copy.invalid, 400, api, current);
        const link = await share(sql, selection, origin, expires, instant);
        const invitation = kind === 'trip' ? new URL(invitePath('trips') + '?lang=' + encodeURIComponent(locale) + '#' + new URL(link).pathname.slice(1), origin).href : undefined;
        return api ? json({ link, expires: expires.toISOString(), ...(invitation ? { invitation } : {}) }, 201)
          : response(issuedPage(view, current.csrf, link, invitation), 201, false);
      }
      if (input.action === 'revoke' && (kind === 'trip' || kind === 'stay')) {
        if (!await retire(sql, kind, input.reference, instant)) return error(copy.missing, 404, api, current);
        return showHome(current, api, copy.revoked);
      }
      if (input.action === 'confirm-revoke' && (kind === 'trip' || kind === 'stay')) {
        const existing = (await linkList(sql, modules)).find((link) => link.kind === kind && link.reference === input.reference && !link.revoked);
        if (!existing) return error(copy.missing, 404, api, current);
        return api ? json(existing) : response(revokePage(view, current.csrf, existing), 200, false);
      }
      if (input.action === 'operational' && (kind === 'activities' || kind === 'outing')) {
        await applyOperationalUpdate(sql, kind, JSON.parse(input.content ?? ''), input.stay, instant, locales);
        return showHome(current, api, copy.saved);
      }
      if ((input.action === 'validate' || input.action === 'apply') && (kind === 'trip' || kind === 'stay' || kind === 'guide')) {
        const { id, data } = normalizedDocument(kind, JSON.parse(input.content ?? ''), modules, locales);
        const existing = await record(sql, kind, id);
        const [version, validated] = await Promise.all([recordRevision(existing), recordRevision(data)]);
        if (input.action === 'validate') {
          const result = { kind, id, version, validated, change: !existing ? 'create' : version === validated ? 'none' : 'update' };
          const note = result.change === 'create' ? copy.createRecord : result.change === 'update' ? copy.updateRecord : copy.noChange;
          return api ? json(result) : response(editor(view, current.csrf, {
            kind, version, validated, content: JSON.stringify(data, null, 2),
          }, { kind: 'status', text: `${copy.valid} ${note}` }), 200, false);
        }
        if (version !== input.version || validated !== input.validated) return error(copy.versionConflict, 409, api, current);
        await saveDocument(sql, kind, data, instant);
        return showHome(current, api, copy.saved);
      }
      return error(copy.invalid, 400, api, current);
    }

    async function handle() {
      const api = url.pathname === '/owner/v1' || request.headers.get('content-type')?.split(';', 1)[0] === 'application/json';
      const current = checkSession(request);
      if (!credentialHash || url.origin !== origin || !/^\/owner(?:\/|$)/.test(url.pathname)) {
        return response(api ? JSON.stringify({ error: 'not_found' }) : shell(view, `<h1>${copy.missing}</h1>`), 404, api);
      }
      if (request.method === 'GET') {
        if (!current) return api ? error(copy.denied, 401, true) : response(signIn(view), 401, false);
        if (url.pathname === '/owner/v1') return showHome(current, true).catch(() => error(copy.request, 500, true, current));
        return read(url, current, api).catch(() => error(copy.request, 500, api, current));
      }
      if (request.method !== 'POST' || !['/owner', '/owner/v1'].includes(url.pathname)) {
        return response(api ? JSON.stringify({ error: 'method_not_allowed' }) : shell(view, `<h1>${copy.request}</h1>`), 405, api, { allow: 'GET, POST' });
      }
      if (request.headers.get('origin') !== origin) return error(copy.denied, 403, api, current);
      let input: Fields;
      try { input = await fields(request); } catch { return error(copy.invalid, 400, api, current); }
      const busy = () => error(copy.versionConflict, 409, api, current);
      if (input.action === 'sign-in') {
        return serialize(async () => {
          const time = Date.now();
          const previous = state.read() ?? { failed: 0, retryAt: 0 };
          const attempts = previous.retryAt > time ? previous : { ...previous, failed: 0, retryAt: time + retryWindow };
          if (attempts.failed >= 8) return error(copy.wait, 429, api);
          if (!input.key || !timingSafeEqual(credentialHash, hash(input.key))) {
            state.write({ ...attempts, failed: attempts.failed + 1 });
            return error(copy.denied, 401, api);
          }
          const token = nonce();
          const session = { hash: sessionHash(token).toString('hex'), csrf: nonce(), expires: time + sessionSeconds * 1000 };
          state.write({ session, failed: 0, retryAt: attempts.retryAt });
          const headers = { 'set-cookie': cookie(token, sessionSeconds) };
          return api ? json({ schemaVersion: 1, csrf: session.csrf }, 200, headers)
            : response('', 303, false, { ...headers, location: '/owner' });
        }, busy);
      }
      if (!current) return error(copy.denied, 401, api);
      if (input.csrf !== current.csrf) return error(copy.denied, 403, api, current);
      return serialize(async () => {
        if (checkSession(request)?.csrf !== current.csrf) return error(copy.denied, 401, api);
        try { return await write(current, input, api); } catch {
          const kind = input.kind;
          if (!api && enabled(kind, modules)) {
            const feedback = { kind: 'alert' as const, text: copy.invalid };
            if (input.action === 'create' && (kind === 'trip' || kind === 'stay')) {
              return response(shell(view, startForm(view, current.csrf, kind, defaultZone, input), current.csrf, feedback), 400, false);
            }
            if (input.content !== undefined) {
              return response(editor(view, current.csrf, { kind, stay: input.stay, content: input.content }, feedback), 400, false);
            }
          }
          return error(copy.invalid, 400, api, current);
        }
      }, busy);
    }

    const result = await handle();
    const headers = new Headers(result.headers);
    headers.set('Content-Language', locale);
    if (explicitLocale === locale && languageHref && locales.enabledLocales.length > 1 && url.origin === origin) {
      headers.append('Set-Cookie', `${languageCookie}=${locale}; Path=/owner; Max-Age=31536000; SameSite=Strict${secure ? '; Secure' : ''}`);
    }
    return new Response(result.body, { status: result.status, headers });
  };
}
