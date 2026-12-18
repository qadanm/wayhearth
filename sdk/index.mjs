const capability = /^\/[A-Za-z0-9_-]{32}(?:\/plan|\/trip(?:\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})?)?\/?$/;
const invitationPath = /^\/invite\/(?:trip|stay)$/;
const invitationToken = /^#[A-Za-z0-9_-]{32}$/;

export class ViewerError extends Error {
  constructor(code) {
    super(code === 'unavailable' ? 'This viewer link is unavailable.' : 'Could not read the viewer response.');
    this.name = 'ViewerError';
    this.code = code;
  }
}

export function createViewer(link, options = {}) {
  let base;
  try { base = new URL(link); }
  catch { throw new TypeError('Use a Wayhearth viewer URL.'); }
  const local = ['127.0.0.1', '[::1]', 'localhost'].includes(base.hostname);
  const path = invitationPath.test(base.pathname) && invitationToken.test(base.hash)
    ? '/' + base.hash.slice(1) : base.pathname;
  if ((base.protocol !== 'https:' && !(local && base.protocol === 'http:')) ||
    base.username || base.password || !capability.test(path)) throw new TypeError('Use a Wayhearth viewer URL.');
  const requested = options.locale ?? base.searchParams.get('lang');
  const locale = requested ? Intl.getCanonicalLocales(requested)[0] : undefined;
  const fetchResponse = options.fetch ?? globalThis.fetch;
  const getUrl = (leaf) => {
    const url = new URL(base.origin);
    url.pathname = path.replace(/\/$/, '') + '/' + leaf;
    if (locale) url.searchParams.set('lang', locale);
    return url;
  };
  return {
    calendar({ download = false, optional = false, legacyOptional = false } = {}) {
      return getUrl(optional
        ? `${download ? 'download' : 'calendar'}/${legacyOptional ? 'optional-seattle' : 'optional'}.ics`
        : `${download ? 'download/' : ''}calendar.ics`).href;
    },
    async snapshot({ signal } = {}) {
      let response;
      try {
        response = await fetchResponse(getUrl('api/snapshot'), {
          credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer',
          headers: { Accept: 'application/json' }, signal,
        });
      } catch { throw new ViewerError('transport'); }
      if (!response.ok) throw new ViewerError(response.status === 404 ? 'unavailable' : 'transport');
      if (!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new ViewerError('response');
      let snapshot;
      try { snapshot = await response.json(); } catch { throw new ViewerError('response'); }
      if (!snapshot || typeof snapshot.title !== 'string' || typeof snapshot.locale !== 'string' ||
        typeof snapshot.revision !== 'string' || !Array.isArray(snapshot.items) || !Array.isArray(snapshot.optional)) {
        throw new ViewerError('response');
      }
      return snapshot;
    },
  };
}
