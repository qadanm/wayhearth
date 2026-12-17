import { DurableObject } from 'cloudflare:workers';
import type { Sql } from '../../scripts/database.ts';
import { shareOrigin } from '../../scripts/plan-ops.ts';
import { createOwner } from '../../server/owner.ts';
import type { OwnerState } from '../../server/owner.ts';
import viewer, { enabledProviders, loadInstallation } from '../../src/index.ts';
import type { Env as ViewerEnv } from '../../src/index.ts';
import { defaultInstallation } from '../../src/installation.ts';
import { withLocaleContext } from '../../src/i18n/scope.ts';

interface Env extends ViewerEnv {
  ORGANIZER?: DurableObjectNamespace<Organizer>;
  OWNER_ORIGIN?: string;
  WAYHEARTH_OWNER_KEY?: string;
}

const ownerRoute = /^\/owner(?:\/|$)/;
const sessionKey = 'organizer-state';

function unavailable(status: 404 | 503) {
  return new Response(null, { status, headers: {
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'Referrer-Policy': 'no-referrer',
  } });
}

export class Organizer extends DurableObject<Env> {
  private writing = false;

  async organize(request: Request): Promise<Response> {
    const { env } = this;
    if (!env.WAYHEARTH_OWNER_KEY || !env.OWNER_ORIGIN) return unavailable(404);
    try {
      const { installation = defaultInstallation, packs, activities } = await loadInstallation(env);
      const { defaultLocale, enabledLocales, authoredContentPolicy } = installation.localization;
      const storage = this.ctx.storage.kv;
      const sql: Sql = {
        rows: async <T>(statement: string, parameters: string[] = []) =>
          (await env.DB.prepare(statement).bind(...parameters).all<T>()).results,
      };
      const owner = createOwner({
        db: env.DB, sql, modules: installation.modules, installation, origin: env.OWNER_ORIGIN,
        bootstrapToken: env.WAYHEARTH_OWNER_KEY, locale: defaultLocale, enabledLocales, authoredContentPolicy,
        brand: installation.brand.name, providers: enabledProviders(installation),
        defaultTimeZone: installation.defaults.timeZone, linkTtlDays: installation.defaults.linkTtlDays,
        now: env.PREVIEW_NOW ? () => new Date(env.PREVIEW_NOW!) : undefined,
        state: {
          read: () => storage.get<OwnerState>(sessionKey),
          write: state => storage.put(sessionKey, state),
        },
        // Reads can proceed during a write. Reject overlapping writes instead of holding
        // a concurrency gate across D1 calls or sharing promises between requests.
        serializeWrite: async (write, busy) => {
          if (this.writing) return busy();
          this.writing = true;
          try { return await write(); }
          finally { this.writing = false; }
        },
      });
      return await withLocaleContext({
        packs, activities, currency: installation.defaults.currency,
        fallbackLocale: authoredContentPolicy === 'explicit-fallback' ? defaultLocale : undefined,
      }, () => owner(request));
    } catch {
      return unavailable(503);
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (ownerRoute.test(url.pathname)) {
      if (!env.ORGANIZER || !env.OWNER_ORIGIN || !env.WAYHEARTH_OWNER_KEY) return unavailable(404);
      try {
        const origin = shareOrigin(env.OWNER_ORIGIN);
        if (url.origin !== origin) return unavailable(404);
        return await env.ORGANIZER.getByName(origin).organize(request);
      } catch {
        return unavailable(503);
      }
    }
    return viewer.fetch(request, env);
  },
  scheduled: viewer.scheduled,
} satisfies ExportedHandler<Env>;
