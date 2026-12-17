const legacyLanguageKey = 'wayhearth-language';

function languageKey() { return document.documentElement.dataset.languageKey || legacyLanguageKey; }

export function supportedLocale(locale) {
  const enabled = typeof document === 'undefined' ? undefined : document.documentElement.dataset.enabledLocales;
  return enabled ? enabled.split(',').includes(locale) : locale === 'en';
}

export function rememberLanguage(locale) {
  if (!supportedLocale(locale)) return;
  try { localStorage.setItem(languageKey(), locale); } catch {}
  // The sitewide cookie contains only the selected locale. The Worker can render
  // the expected direction on a bare HTML link before any scripts run.
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  try { document.cookie = `${languageKey()}=${locale}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`; } catch {}
}

export function storedLanguage() {
  try {
    const cookie = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${languageKey()}=`))?.split('=')[1];
    if (supportedLocale(cookie)) return cookie;
  } catch {}
  try {
    const remembered = localStorage.getItem(languageKey());
    return supportedLocale(remembered) ? remembered : null;
  } catch { return null; }
}

export function applyDocumentLanguage(page) {
  document.documentElement.lang = page.documentElement.lang;
  document.documentElement.dir = page.documentElement.dir;
  document.title = page.title;
  for (const [selector, attribute] of [
    ['meta[property="og:title"]', 'content'], ['meta[property="og:locale"]', 'content'],
    ['meta[name="description"]', 'content'], ['link[rel="manifest"]', 'href'], ['link[data-locale-fonts]', 'href'],
  ]) {
    const next = page.head.querySelector(selector);
    const current = document.head.querySelector(selector);
    const value = next?.getAttribute(attribute);
    if (current && value !== undefined && value !== null) current.setAttribute(attribute, value);
    else if (next && !current) document.head.append(next.cloneNode());
    else if (!next && current && selector === 'link[data-locale-fonts]') current.remove();
  }
}
