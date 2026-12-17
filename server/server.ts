import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { URL as NodeURL } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import worker from '../src/index.ts';
import type { Env } from '../src/index.ts';
import { readInstallation } from '../src/installation.ts';
import type { LocalePack } from '../src/i18n/runtime.ts';
import { withLocaleContext } from '../src/i18n/scope.ts';
import { loadInstallationFiles } from './locale-files.ts';
import { shareOrigin } from '../scripts/plan-ops.ts';
import { openDatabase } from './database.ts';
import type { LocalDatabase } from './database.ts';
import { databasePath, installationContents, readOwnerKey } from './settings.ts';

const publicFiles = new NodeURL('../public/', import.meta.url);
const allowedAsset = /^\/(?:ui|export-fonts)\/[a-zA-Z0-9_./-]+$/;
const mediaTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.otf': 'font/otf', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const maxOwnerBody = 1_048_576;
const maxUrl = 4_096;
type OwnerHandler = (request: Request) => Promise<Response>;

async function asset(request: Request) {
  if (!(request instanceof Request)) return new Response(null, { status: 404 });
  const pathname = new URL(request.url).pathname;
  if (!allowedAsset.test(pathname) || pathname.split('/').some((part) => part.startsWith('.'))) {
    return new Response(null, { status: 404 });
  }
  const contentType = mediaTypes[extname(pathname)];
  if (!contentType) return new Response(null, { status: 404 });
  try {
    const bytes = await readFile(new NodeURL('.' + pathname, publicFiles));
    const etag = '"' + createHash('sha256').update(bytes).digest('hex') + '"';
    const headers = { 'Content-Type': contentType, ETag: etag };
    if (request.headers.get('If-None-Match') === etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === 'HEAD' ? null : bytes, { headers: { ...headers, 'Content-Length': String(bytes.length) } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function privateResponse(status: number, body?: object) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: {
    'Cache-Control': 'private, no-store', 'Content-Type': 'application/json; charset=utf-8',
    'X-Robots-Tag': 'noindex, nofollow, noarchive', 'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  } });
}

export function createApplication(options: {
  database: LocalDatabase;
  installationConfig?: string;
  localePacks?: ReadonlyMap<string, LocalePack>;
  localeFont?: Env['LOCALE_FONT'];
  activities?: Env['CATALOG_RUNTIME'];
  owner?: OwnerHandler;
  /** Programmatically injectable only for synthetic tests. */
  now?: Date;
}) {
  const parsed = readInstallation(options.installationConfig, undefined, options.localePacks);
  const environment: Env = {
    DB: options.database.db,
    ASSETS: { fetch: asset } as Fetcher,
    INSTALLATION_CONFIG: JSON.stringify(parsed),
    LOCALE_RUNTIME: options.localePacks,
    LOCALE_FONT: options.localeFont,
    CATALOG_RUNTIME: options.activities,
    PREVIEW_NOW: options.now?.toISOString(),
  };
  return async (request: Request) => {
    const pathname = new URL(request.url).pathname;
    if (pathname === '/healthz') {
      if (request.method !== 'GET' && request.method !== 'HEAD') return privateResponse(405);
      const healthy = options.database.healthy();
      return privateResponse(healthy ? 200 : 503, request.method === 'HEAD' ? undefined : { status: healthy ? 'ok' : 'pending' });
    }
    if (pathname === '/owner' || pathname.startsWith('/owner/')) {
      return options.owner ? options.owner(request) : privateResponse(404);
    }
    // Worker and Node share the viewer router, including its private response and scope policy.
    return worker.fetch(request as Parameters<typeof worker.fetch>[0], environment);
  };
}

class PayloadTooLarge extends Error {}

async function bodyFor(incoming: IncomingMessage, pathname: string) {
  const organizer = pathname === '/owner' || pathname.startsWith('/owner/');
  const reply = /^\/[A-Za-z0-9_-]{32}\/api\/reply\/?$/.test(pathname);
  if (incoming.method === 'GET' || incoming.method === 'HEAD' || (!organizer && !reply)) {
    return undefined;
  }
  const maxBody = reply ? 2400 : maxOwnerBody;
  if (Number(incoming.headers['content-length']) > maxBody) throw new PayloadTooLarge();
  const chunks: Buffer[] = [];
  let length = 0;
  // Leave the socket open long enough to return 413 on a chunked oversized request.
  for await (const chunk of incoming.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > maxBody) throw new PayloadTooLarge();
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function startServer(application: ReturnType<typeof createApplication>, options: { origin: string; bind: string; port: number }) {
  const origin = new URL(shareOrigin(options.origin));
  const listener = createServer({ headersTimeout: 10_000, requestTimeout: 20_000, maxHeaderSize: 16_384 }, async (incoming, outgoing) => {
    try {
      const target = incoming.url ?? '';
      // Never build links or check CSRF against an arbitrary Host or forwarding header.
      if (!incoming.headers.host || incoming.headers.host.toLowerCase() !== origin.host || !target.startsWith('/') || target.startsWith('//')) {
        return await deliver(outgoing, privateResponse(400));
      }
      if (target.length > maxUrl) return await deliver(outgoing, privateResponse(414));
      if (['CONNECT', 'TRACE', 'TRACK'].includes(incoming.method ?? '')) return await deliver(outgoing, privateResponse(405));
      const url = new URL(origin.origin + target);
      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (typeof value === 'string') headers.set(key, value);
        if (Array.isArray(value)) for (const part of value) headers.append(key, part);
      }
      const request = new Request(url, {
        method: incoming.method, headers, body: await bodyFor(incoming, url.pathname),
      });
      return await deliver(outgoing, await application(request));
    } catch (error) {
      // Request details and SQL errors can contain private content. Return only a generic status.
      if (outgoing.destroyed || outgoing.headersSent) return outgoing.destroy();
      if (error instanceof PayloadTooLarge) {
        outgoing.setHeader('Connection', 'close');
        return await deliver(outgoing, privateResponse(413));
      }
      return await deliver(outgoing, privateResponse(500));
    }
  });
  listener.maxRequestsPerSocket = 100;
  listener.setTimeout(30_000, (socket) => socket.destroy());
  listener.listen(options.port, options.bind);
  return listener;
}

async function deliver(outgoing: ServerResponse, response: Response) {
  outgoing.statusCode = response.status;
  response.headers.forEach((value, key) => outgoing.setHeader(key, value));
  if (response.body) await pipeline(Readable.fromWeb(response.body as unknown as import('node:stream/web').ReadableStream), outgoing);
  else outgoing.end();
}

async function main() {
  const port = Number(process.env.WAYHEARTH_PORT ?? '8787');
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error('Configure a valid WAYHEARTH_PORT.');
  const bind = process.env.WAYHEARTH_BIND ?? '127.0.0.1';
  const origin = shareOrigin(process.env.WAYHEARTH_ORIGIN ?? `http://127.0.0.1:${port}`);
  if (origin.startsWith('http:') && !['127.0.0.1', '::1'].includes(bind) && process.env.WAYHEARTH_LOCAL_PORT_PROXY !== '1') {
    throw new Error('Bind HTTP to loopback or place the service behind an HTTPS reverse proxy.');
  }
  const raw = installationContents();
  const { installation, packs, readFont, activities } = await loadInstallationFiles(raw);
  const ownerKey = readOwnerKey();
  const database = openDatabase(databasePath);
  try {
    database.migrate();
    const { createOwner } = await import('./owner.ts');
    const fallbackLocale = installation.localization.authoredContentPolicy === 'explicit-fallback' ? installation.localization.defaultLocale : undefined;
    const localeContext = { packs, fallbackLocale, activities, currency: installation.defaults.currency };
    const owner = ownerKey ? withLocaleContext(localeContext, () => createOwner({
      sql: database.sql, db: database.db, modules: installation.modules, origin,
      bootstrapToken: ownerKey, locale: installation.localization.defaultLocale,
      brand: installation.brand.name, installation, defaultTimeZone: installation.defaults.timeZone, linkTtlDays: installation.defaults.linkTtlDays,
      enabledLocales: installation.localization.enabledLocales,
      authoredContentPolicy: installation.localization.authoredContentPolicy,
      providers: installation.providers.mode === 'configured' ? installation.providers.enabled : [],
    })) : undefined;
    const listener = startServer(createApplication({ database, installationConfig: raw, localePacks: packs, localeFont: readFont, activities,
      owner: owner ? (request) => withLocaleContext(localeContext, () => owner(request)) : undefined,
    }), { origin, bind, port });
    listener.on('listening', () => console.log('Wayhearth is listening.'));
    listener.on('error', () => {
      console.error('Wayhearth could not bind its configured address.');
      database.close();
      process.exitCode = 1;
    });
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM'] as const) {
      process.once(signal, () => {
        if (stopping) return;
        stopping = true;
        listener.close(() => { database.close(); });
      });
    }
  } catch (error) {
    database.close();
    throw error;
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch {
    console.error('Wayhearth could not start. Check the installation, owner key, listener and database settings.');
    process.exitCode = 1;
  }
}
