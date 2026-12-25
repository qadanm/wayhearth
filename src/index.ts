import { installationCatalog, installationCatalogMap } from './stay/catalog/installation.ts';
import type { ActivityRecord } from './stay/catalog/types.ts';
import { declaredFont, localeFontFiles, localeFontStyle, validFont } from './i18n/font-assets.ts';
import type { LocaleFontFile } from './i18n/font-assets.ts';
import { renderInvitation } from './invite-view.ts';
import { readTripReplyView, replyDevice, replyLeaf, submitTripReply } from './trip-collaboration.ts';
import type { TripReplyView } from './trip-collaboration.ts';
import { brandHead } from './brand.ts';
import { localePackRequirements, preferenceFromCookie, readInstallation, selectLocale } from './installation.ts';
import type { InstallationConfig } from './installation.ts';
import { packPresentation, runtimePack } from './i18n/runtime.ts';
import type { LocalePack } from './i18n/runtime.ts';
import { withLocaleContext } from './i18n/scope.ts';
import { buildLocalePack } from './i18n/pack-contract.ts';
import { brandTitle, languageSwitch, presentationAttributes } from './presentation.ts';
import { exportActionCopy, exportCopy } from './i18n/export-messages.ts';
import { makeCalendar } from './exports/calendar.ts';
import { readLiveSnapshot, runLiveChecks } from './live/index.ts';
import type { LiveEnv, Provider } from './live/model.ts';
import type { Locale, TripLinks, TripSnapshot } from './model.ts';
import { projectTrip } from './projection.ts';
import { activeTrips, applyMilestones, digest, resolveTrip } from './store.ts';
import { uiCopy } from './ui-copy.ts';
import { stayTabs } from './stay/model.ts';
import type { ResolvedStay, StayLinks, StayTab } from './stay/model.ts';
import { projectAssignedTrip, projectStay, readActivityObservations, readStayForecast, readStayTrips, stayCalendar } from './stay/projection.ts';
import { resolveStay } from './stay/store.ts';
import { renderEntry, renderStay, renderWifi } from './stay/view.ts';
import { activeEntry, effectiveGuide, guideAvailable, guidePhoto } from './stay/guide.ts';
import type { HomeKey } from './stay/model.ts';
import { escapeHtml, renderTrip, renderUnavailable } from './view.ts';

export interface Env extends LiveEnv {
  ASSETS: Fetcher;
  PREVIEW_NOW?: string;
  INSTALLATION_CONFIG?: string;
  LOCALE_PACKS?: KVNamespace;
  CATALOG_RUNTIME?: ReadonlyMap<string, ActivityRecord>;
  LOCALE_RUNTIME?: ReadonlyMap<string, LocalePack>;
  LOCALE_FONT?: (packId: string, name: LocaleFontFile) => Promise<Uint8Array<ArrayBuffer> | undefined>;
}

const bearerPath = /^\/([A-Za-z0-9_-]{32})(?:\/([A-Za-z0-9_.\/-]+))?\/?$/;
const assignedPath = /^trip(?:\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}))?(?:\/(.+))?$/;
const tripLeaves = new Set(['', 'api/snapshot', 'calendar.ics', 'download/calendar.ics', 'calendar/optional-seattle.ics',
  'download/optional-seattle.ics', 'calendar/optional.ics', 'download/optional.ics', 'download/pdf', 'download/png']);
const assetPattern = /^\/(?:ui|export-fonts)\/[a-zA-Z0-9_./-]+$/;
const security = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=(), payment=(), usb=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; manifest-src 'self'",
};

function headers(contentType?: string) {
  return new Headers({ ...security, 'Cache-Control': 'private, no-store', ...(contentType ? { 'Content-Type': contentType } : {}) });
}

function response(body: BodyInit | null, contentType: string, status = 200) {
  return new Response(body, { status, headers: headers(contentType) });
}

function linkSet(base: string, locale: Locale, optional: boolean, installation?: InstallationConfig): TripLinks {
  const query = `?lang=${locale}`;
  const optionalName = installation ? 'optional' : 'optional-seattle';
  return {
    page: base, snapshot: `${base}/api/snapshot${query}`, calendar: `${base}/calendar.ics${query}`,
    calendarDownload: `${base}/download/calendar.ics${query}`,
    optionalCalendar: optional ? `${base}/calendar/${optionalName}.ics${query}` : null,
    optionalCalendarDownload: optional ? `${base}/download/${optionalName}.ics${query}` : null,
    pdf: `${base}/download/pdf${query}`, png: `${base}/download/png${query}`,
  };
}

function optionalLinks(base: string, locale: Locale, optional: boolean, installation?: InstallationConfig) {
  const { optionalCalendar, optionalCalendarDownload } = linkSet(base, locale, optional, installation);
  return { optionalCalendar, optionalCalendarDownload };
}

function exportPage(locale: Locale, fileType: 'pdf' | 'png', links: TripLinks, origin: string, installation?: InstallationConfig) {
  const { direction } = packPresentation(locale);
  const currentPage = `${links.page}/download/${fileType}`;
  const labels = exportActionCopy(locale);
  const title = escapeHtml(labels.title(fileType));
  return `<!doctype html><html lang="${locale}" dir="${direction}"${presentationAttributes(installation)}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive">${brandHead(locale, origin, 'trips', installation)}<title>${title}</title><link rel="stylesheet" href="/ui/style.css"><script type="module" src="/ui/download.js"></script></head><body>
  <main class="frame export-fallback" data-source="${links.snapshot}" data-format="${fileType}" data-loading="${escapeHtml(labels.loading)}" data-ready="${escapeHtml(labels.ready)}" data-error="${escapeHtml(labels.error)}">
  ${languageSwitch({ locale, label: uiCopy(locale).language, href: (selected) => `${currentPage}?lang=${selected}`, control: 'download-language', installation })}
  <h1>${title}</h1><p role="status" data-state></p><button type="button" class="control" data-download hidden>${escapeHtml(labels.start)}</button><noscript><p>${escapeHtml(labels.scripting)}</p></noscript><p><a href="${links.page}?lang=${locale}">${escapeHtml(labels.back)}</a></p></main></body></html>`;
}

function tripResponse(snapshot: TripSnapshot, links: TripLinks, leaf: string, unavailable: () => Response, origin: string, installation?: InstallationConfig, replies?: TripReplyView) {
  const { locale } = snapshot;
  if (!leaf) return response(renderTrip(snapshot, links, origin, installation, replies), 'text/html; charset=utf-8');
  if (leaf === 'api/snapshot') {
    const pack = runtimePack(locale);
    const view = installation ? {
      ...snapshot, brandName: brandTitle(locale, 'trips', installation), fileBase: pack ? exportCopy(locale).fileBase : 'wayhearth-itinerary',
      ...(pack ? { localePack: { manifest: pack.manifest, messages: Object.fromEntries(
        Object.entries(pack.messages).filter(([key]) => key.startsWith('trip.') || key.startsWith('exports.')),
      ) } } : {}),
    } : snapshot;
    return response(JSON.stringify(view), 'application/json; charset=utf-8');
  }
  if (leaf.endsWith('.ics')) {
    const optional = leaf.includes('/optional');
    if (optional && !snapshot.optional.length) return unavailable();
    const calendarHeaders = headers('text/calendar; charset=utf-8');
    const disposition = leaf.startsWith('download/') ? 'attachment' : 'inline';
    const filename = `wayhearth-${optional ? 'optional-' : ''}itinerary-${locale}.ics`;
    const names = exportCopy(locale);
    const localizedName = encodeURIComponent(`${optional ? names.optionalFileBase : names.fileBase}.ics`);
    calendarHeaders.set('Content-Disposition', `${disposition}; filename="${filename}"${locale !== 'en' ? `; filename*=UTF-8''${localizedName}` : ''}`);
    return new Response(makeCalendar(snapshot, { optional, uidNamespace: installation?.calendarUidNamespace }), { headers: calendarHeaders });
  }
  return response(exportPage(locale, leaf === 'download/pdf' ? 'pdf' : 'png', links, origin, installation), 'text/html; charset=utf-8');
}

function stayRootLinks(base: string, locale: Locale, trips: Awaited<ReturnType<typeof readStayTrips>>, primary?: string, installation?: InstallationConfig): StayLinks {
  const main = linkSet(base, locale, false, installation);
  const associated = trips.map(({ key, snapshot }) => ({
    ...linkSet(key === primary ? `${base}/trip` : `${base}/trip/${key}`, locale, snapshot.optional.length > 0, installation),
    ...(key === primary ? optionalLinks(base, locale, snapshot.optional.length > 0) : {}),
    key, stayPage: base, calendar: main.calendar, calendarDownload: main.calendarDownload,
  }));
  return {
    today: base, plan: `${base}/plan`, explore: `${base}/explore`, home: `${base}/home`,
    trip: associated.find((link) => link.key === primary) ?? null, trips: associated,
    calendar: main.calendar, calendarDownload: main.calendarDownload,
  };
}

async function stayResponse(env: Env, stay: ResolvedStay, base: string, leaf: string, locale: Locale, now: Date, unavailable: () => Response, origin: string, installation?: InstallationConfig, idea?: string) {
  if (leaf === 'home/entry') {
    const entry = activeEntry(stay, now);
    return guideAvailable(stay, now) && stay.member.entry
      ? response(renderEntry(entry, base, locale, origin, installation), 'text/html; charset=utf-8', entry ? 200 : 404)
      : unavailable();
  }
  if (leaf === 'home/wifi') {
    return guideAvailable(stay, now) && stay.member.wifi
      ? response(renderWifi(stay.member.wifi, base, locale, origin, installation), 'text/html; charset=utf-8')
      : unavailable();
  }
  const photo = /^home\/photos\/([a-zA-Z]+)\/([0-4])$/.exec(leaf);
  if (photo) {
    if (!guideAvailable(stay, now)) return unavailable();
    const image = effectiveGuide(stay).sections.get(photo[1] as HomeKey)?.steps?.[Number(photo[2])]?.photo;
    const bytes = image && guidePhoto(image);
    return bytes ? response(bytes, 'image/jpeg') : unavailable();
  }
  const tripsEnabled = installation?.modules.trips !== false;
  const providers = enabledProviders(installation);
  const primary = tripsEnabled ? (stay.trips.find(({ tripId }) => tripId === stay.legacyTrip) ?? stay.trips[0]) : undefined;
  const assigned = leaf.match(assignedPath);
  const main = linkSet(base, locale, false, installation);
  if (assigned) {
    if (!tripsEnabled) return unavailable();
    const [, key, route = ''] = assigned;
    if (!tripLeaves.has(route)) return unavailable();
    const assignment = key ? stay.trips.find((entry) => entry.key === key) : primary;
    if (!assignment) return unavailable();
    const trip = await projectAssignedTrip(env.DB, assignment, locale, now, providers);
    if (!trip) return unavailable();
    const page = key ? `${base}/trip/${key}` : `${base}/trip`;
    const links = { ...linkSet(page, locale, trip.snapshot.optional.length > 0, installation),
      ...(assignment.key === primary?.key ? optionalLinks(base, locale, trip.snapshot.optional.length > 0, installation) : {}), stayPage: base,
      calendar: main.calendar, calendarDownload: main.calendarDownload };
    return tripResponse(trip.snapshot, links, route, unavailable, origin, installation);
  }
  const isTab = !leaf || (stayTabs as readonly string[]).includes(leaf);
  if (!isTab && !tripLeaves.has(leaf)) return unavailable();
  if (!isTab && primary && leaf !== 'calendar.ics' && leaf !== 'download/calendar.ics') {
    const trip = await projectAssignedTrip(env.DB, primary, locale, now, providers);
    if (!trip) return unavailable();
    return tripResponse(trip.snapshot, linkSet(base, locale, trip.snapshot.optional.length > 0, installation), leaf, unavailable, origin, installation);
  }
  const trips = tripsEnabled ? await readStayTrips(env.DB, stay, locale, now, providers) : [];
  const links = stayRootLinks(base, locale, trips, primary?.key, installation);
  if (!isTab) return tripResponse(stayCalendar(stay, trips, locale, now), main, leaf, unavailable, origin, installation);
  const tab = (leaf || 'today') as StayTab;
  const withActivities = tab !== 'home';
  const catalog = withActivities ? await readActivityObservations(env.DB) : [];
  const weather = tab === 'today' && (!providers || providers.includes('nws')) ? await readStayForecast(env.DB, stay, trips, now) : null;
  const snapshot = await projectStay(stay, trips, catalog, locale, now, withActivities, weather);
  return response(renderStay(snapshot, links, tab, origin, installation, tab === 'explore' ? idea : undefined), 'text/html; charset=utf-8');
}

function requestLocale(request: Request, url: URL, installation?: InstallationConfig): Locale {
  const explicit = url.searchParams.get('lang');
  if (installation) return selectLocale(installation, {
    explicit, preference: preferenceFromCookie(installation, request.headers.get('Cookie')),
    acceptLanguage: request.headers.get('Accept-Language'), usePreference: !/(?:\.ics|\/api\/snapshot)\/?$/.test(url.pathname),
  });
  return 'en';
}

export function enabledProviders(installation?: InstallationConfig): readonly Provider[] | undefined {
  if (!installation) return;
  return installation.providers.mode === 'configured' ? installation.providers.enabled : [];
}

function installationManifest(installation: InstallationConfig, locale: Locale) {
  const pack = packPresentation(locale);
  const name = installation.brand.name;
  const icons = installation.brand.logoPng
    ? [{ src: '/ui/installation-logo.png', type: 'image/png', purpose: 'any' }]
    : [
      { src: '/ui/brand/app-192.png?v=2', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/ui/brand/app-512.png?v=2', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/ui/brand/app-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ];
  return { name, short_name: name, lang: locale, dir: pack.direction, display: 'browser', theme_color: '#173e30', icons };
}


export async function loadInstallation(env: Env) {
  const packs = env.LOCALE_RUNTIME ?? new Map(await Promise.all(
    (env.INSTALLATION_CONFIG ? localePackRequirements(JSON.parse(env.INSTALLATION_CONFIG)) : []).map(async ({ locale, packId }) => {
      const document = await env.LOCALE_PACKS?.get(packId, 'json') as { manifest?: unknown; messages?: unknown } | null;
      if (!document) throw new Error('No locale pack is installed for this configuration.');
      return [locale, buildLocalePack(document.manifest, document.messages)] as const;
    }),
  ));
  const installation = env.INSTALLATION_CONFIG === undefined ? undefined : readInstallation(env.INSTALLATION_CONFIG, undefined, packs);
  const activities = env.CATALOG_RUNTIME ?? installationCatalogMap(await Promise.all((installation?.catalogs ?? []).map(async (id) => {
    const document = await env.LOCALE_PACKS?.get(`catalog/${id}`, 'json');
    if (!document || !installation) throw new Error('An activity catalog is missing.');
    return installationCatalog(id, document, installation.localization);
  })));
  return { installation, packs, activities };
}

async function route(request: Request, env: Env, installation: InstallationConfig | undefined, packs: ReadonlyMap<string, LocalePack>): Promise<Response> {
  const url = new URL(request.url);
  const locale = requestLocale(request, url, installation);
  const unavailable = () => response(renderUnavailable(locale, bearerPath.test(url.pathname) ? url.pathname : '/', url.origin, installation), 'text/html; charset=utf-8', 404);
  const postingReply = request.method === 'POST' && bearerPath.exec(url.pathname)?.[2]?.replace(/\/$/, '') === replyLeaf;
  if (!postingReply && request.method !== 'GET' && request.method !== 'HEAD') {
    const allowed = headers('text/plain; charset=utf-8');
    allowed.set('Allow', 'GET, HEAD');
    return new Response(null, { status: 405, headers: allowed });
  }
  if (url.pathname === '/invite/trip' || url.pathname === '/invite/stay') {
    const product = url.pathname.endsWith('/stay') ? 'guest' : 'trips';
    if (installation?.modules[product === 'guest' ? 'stays' : 'trips'] === false) return unavailable();
    return response(renderInvitation(locale, url.origin, product, installation), 'text/html; charset=utf-8');
  }
  const fontAsset = /^\/ui\/locale-font\/([a-z0-9-]+)\/(fonts\.css|body\.woff2|display\.woff2|regular\.ttf|bold\.ttf)$/.exec(url.pathname);
  if (fontAsset) {
    const [, id, file] = fontAsset;
    const pack = [...packs.values()].find(({ manifest }) => manifest.packId === id);
    if (!pack) return unavailable();
    if (file === 'fonts.css') return response(localeFontStyle(pack), 'text/css; charset=utf-8');
    const name = file as LocaleFontFile;
    if (!declaredFont(pack, name)) return unavailable();
    try {
      const bytes = env.LOCALE_FONT ? await env.LOCALE_FONT(id, name) : await env.LOCALE_PACKS?.get(`${id}/${name}`, 'arrayBuffer');
      if (bytes) {
        const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        if (validFont(name, buffer)) return response(buffer, localeFontFiles[name].type);
      }
    } catch { /* A deleted or unreadable font fails closed. */ }
    return unavailable();
  }
  if (url.pathname === '/robots.txt') return response('User-agent: *\nDisallow:\n', 'text/plain; charset=utf-8');
  if (installation && url.pathname === '/ui/installation-logo.png' && installation.brand.logoPng) {
    const logo = Uint8Array.from(atob(installation.brand.logoPng), (byte) => byte.charCodeAt(0));
    return response(logo, 'image/png');
  }
  if (installation && url.pathname === '/ui/installation-theme.css') {
    const { lightAccent, darkAccent } = installation.brand;
    return response(`:root{${lightAccent ? '--installation-light-accent:' + lightAccent + ';' : ''}${darkAccent ? '--installation-dark-accent:' + darkAccent + ';' : ''}}`, 'text/css; charset=utf-8');
  }
  const manifest = installation && url.pathname.match(/^\/ui\/brand\/manifest-([A-Za-z0-9-]+)\.webmanifest$/);
  if (manifest && installation) {
    const selected = manifest[1] as Locale;
    if (!installation.localization.enabledLocales.includes(selected)) return unavailable();
    return response(JSON.stringify(installationManifest(installation, selected)), 'application/manifest+json; charset=utf-8');
  }
  if (assetPattern.test(url.pathname)) {
    const asset = await env.ASSETS.fetch(request);
    if (!asset.ok && asset.status !== 304) return unavailable();
    const assetHeaders = new Headers(asset.headers);
    for (const [key, value] of Object.entries(security)) assetHeaders.set(key, value);
    const versioned = url.pathname.startsWith('/ui/brand/art-v1/') || /^\/ui\/brand\/(?:trip|stay)-invite-v[12]\.jpg$/.test(url.pathname);
    assetHeaders.set('Cache-Control', versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=3600');
    return new Response(asset.body, { status: asset.status, headers: assetHeaders });
  }
  const match = url.pathname.match(bearerPath);
  if (!match) return unavailable();
  const [, token, tail] = match;
  const leaf = (tail ?? '').replace(/\/$/, '');
  try {
    const now = env.PREVIEW_NOW ? new Date(env.PREVIEW_NOW) : new Date();
    const base = `/${token}`;
    const potentialStay = await resolveStay(env.DB, await digest(token), now);
    if (potentialStay.kind === 'unavailable') return unavailable();
    if (potentialStay.kind === 'stay') {
      if (installation?.modules.stays === false) return unavailable();
      return await stayResponse(env, potentialStay.value, base, leaf, locale, now, unavailable, url.origin, installation, url.searchParams.get('idea')?.slice(0, 96));
    }
    if (installation?.modules.trips === false) return unavailable();
    const linkedPlan = leaf === 'plan' || leaf.startsWith('plan/');
    const tripLeaf = linkedPlan ? leaf.slice(5) : leaf;
    if (!postingReply && !tripLeaves.has(tripLeaf)) return unavailable();
    const resolved = await resolveTrip(env.DB, token, now);
    if (!resolved || (postingReply && !resolved.stop)) return unavailable();
    if (linkedPlan && !resolved.stop?.includeTripPlan) return unavailable();
    const live = await readLiveSnapshot(env.DB, applyMilestones(resolved), now, enabledProviders(installation));
    const snapshot = await projectTrip(resolved, live, locale, now);
    const pickupStop = snapshot.focus === 'pickup' ? resolved.stop : undefined;
    if (linkedPlan) {
      if (!pickupStop) return unavailable();
      const plan = await projectTrip({ ...resolved, stop: undefined }, live, locale, now);
      const links = { ...linkSet(`${base}/plan`, locale, plan.optional.length > 0, installation), pickupPage: base };
      return tripResponse(plan, links, tripLeaf, unavailable, url.origin, installation);
    }
    if (postingReply) {
      if (pickupStop) return unavailable();
      const result = await submitTripReply(request, env.DB, token, resolved, snapshot, now);
      return response(JSON.stringify(result.body), 'application/json; charset=utf-8', result.status);
    }
    const device = resolved.stop && !pickupStop && !leaf && request.method === 'GET' ? replyDevice(request, token, true) : undefined;
    const replies = device ? await readTripReplyView(env.DB, snapshot, token, device.secret, now) : undefined;
    const links = linkSet(base, locale, snapshot.optional.length > 0, installation);
    if (pickupStop?.includeTripPlan) links.fullPlan = `${base}/plan`;
    const result = tripResponse(snapshot, links, leaf, unavailable, url.origin, installation, replies);
    if (device?.cookie) result.headers.append('Set-Cookie', device.cookie);
    return result;
  } catch {
    // Provider failures are normalized in the live layer. Runtime errors do not leak paths or identifiers.
    return response(renderUnavailable(locale, url.pathname, url.origin, installation), 'text/html; charset=utf-8', 503);
  }
}

export default {
  async fetch(request, env) {
    let configured;
    try { configured = await loadInstallation(env); }
    catch { return response(null, 'text/plain; charset=utf-8', 503); }
    const { installation, packs, activities } = configured;
    const fallbackLocale = installation?.localization.authoredContentPolicy === 'explicit-fallback' ? installation.localization.defaultLocale : undefined;
    const result = await withLocaleContext({ packs, fallbackLocale, activities, currency: installation?.defaults.currency }, () => route(request, env, installation, packs));
    return request.method === 'HEAD' ? new Response(null, { status: result.status, headers: result.headers }) : result;
  },
  async scheduled(_controller, env) {
    const { installation } = await loadInstallation(env);
    const providers = enabledProviders(installation);
    if (installation?.modules.trips === false || providers?.length === 0) return;
    const now = new Date();
    const trips = await activeTrips(env.DB, now);
    await runLiveChecks(env, trips, now, fetch, providers);
  },
} satisfies ExportedHandler<Env>;
