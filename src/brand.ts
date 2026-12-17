import { localeFontLink } from './i18n/font-assets.ts';
import { brandTitle, escapeHtml } from './presentation.ts';
import type { InstallationConfig } from './installation.ts';
import type { Locale } from './model.ts';
import { interactionCopy, interactionLocale } from './i18n/trip-interaction.ts';
import { thresholdSvg } from './identity.ts';

const iconPaths = {
  flight: '<path d="M20.7 3.3c1 1 .8 2.5-.2 3.5l-4.1 4.1 2 7.7-1.8 1.8-3.9-6-4.3 4.2.1 2.7-1.1 1.1-2.2-3.6-3.6-2.2 1.1-1.1 2.7.1 4.2-4.3-6-3.9 1.8-1.8 7.7 2 4.1-4.1c1-1 2.5-1.2 3.5-.2Z"/>',
  ground: '<path d="M4 16V9l2.4-4h11.2L20 9v7m-16 0h16m-16 0v3h3v-3m10 0v3h3v-3M4 10h16M7 13h.1m9.8 0h.1"/>',
  pickup: '<path d="M19 9c0 5-7 10-7 10S5 14 5 9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9" r="2.4"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3m-13 6h18m-9-2v4"/>',
  free: '<path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4m11.2-11.2L19 5"/><circle cx="12" cy="12" r="4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h6m-3-3v6"/>',
  share: '<path d="M12 15V3m-4 4 4-4 4 4m1 4h2a1 1 0 0 1 1 1v8H4v-8a1 1 0 0 1 1-1h2"/>',
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  next: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
  external: '<path d="M14 4h6v6m0-6-9 9m-1-8H4v15h15v-6"/>',
  signal: '<path d="M4 16v4m5-8v8m6-12v12m5-16v16"/>',
  explore: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z"/>',
  home: '<path d="m3 11 9-8 9 8M5 10v10h14V10m-9 10v-6h4v6"/>',
  wifi: '<path d="M3 9a14 14 0 0 1 18 0m-15 4a9 9 0 0 1 12 0m-9 4a4.5 4.5 0 0 1 6 0"/><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none"/>',
  message: '<path d="M4 5h16v11H9l-5 4v-4zM8 9h8m-8 3h5"/>',
  map: '<path d="M19 9c0 4.5-7 11-7 11S5 13.5 5 9a7 7 0 0 1 14 0Z"/><circle cx="12" cy="9" r="2"/>',
  plus: '<path d="M12 5v14m-7-7h14"/>',
  cars: '<path d="M4 16V9l2.4-4h11.2L20 9v7m-16 0h16m-16 0v3h3v-3m10 0v3h3v-3M4 10h16M7 13h.1m9.8 0h.1"/>',
  adventure: '<path d="m2 19 7-12 4 6 2-4 7 10H2Zm5.3-9 1.7 2 1.6-1.4"/>',
  quirky: '<path d="m12 3 2.3 6.7L21 12l-6.7 2.3L12 21l-2.3-6.7L3 12l6.7-2.3L12 3Z"/>',
  food: '<path d="M4 8h14v4a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6V8Zm14 1h2a2 2 0 0 1 0 4h-2M3 21h18m-12-16V3m5 2V3"/>',
  games: '<path d="M7 7h10c2 0 3 2 4 6l1 3a2 2 0 0 1-3 2l-4-3H9l-4 3a2 2 0 0 1-3-2l1-3c1-4 2-6 4-6Zm0 3v4m-2-2h4m6-1h1m2 2h1"/>',
  nearby: '<path d="M4 12a8 8 0 1 1 8 8m-8-8h4m-4 0v-4m8-1v5l3 2"/>',
  luggage: '<rect x="5" y="7" width="14" height="13" rx="2"/><path d="M9 7V4h6v3M9 9v9m6-9v9M8 20v1m8-1v1"/>',
  rail: '<rect x="6" y="3" width="12" height="15" rx="3"/><path d="M6 11h12m-9 7-3 3m9-3 3 3M9 14h.01m5.99 0h.01M9 7h6"/>',
  airport: '<path d="M4 20h16M12 4v11m-7-4 7-3 7 3m-10 5 3-2 3 2"/>',
  laundry: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M4 8h16M8 5.5h.01m2.99 0h.01"/><circle cx="12" cy="14" r="3.3"/>',
  kitchen: '<path d="M5 3v6a2 2 0 0 0 4 0V3M7 3v17m12 0V3c-3 2-4 5-4 9h4"/>',
  save: '<path d="M6 3h12v17l-6-4-6 4V3Z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 4H6a2 2 0 0 0-2 2v10"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-2 8m2-13v5h-5"/>',
  warning: '<path d="M10.4 4.6a1.8 1.8 0 0 1 3.2 0l7.1 12.6A1.8 1.8 0 0 1 19.1 20H4.9a1.8 1.8 0 0 1-1.6-2.8L10.4 4.6ZM12 9v4m0 3h.01"/>',
  nature: '<path d="M5 16c0-6 4-10 14-11-1 9-5 13-11 13H5v-2Zm0 4 9-9"/>',
};

const aliases = { today: 'free', plan: 'calendar', travel: 'flight', source: 'external', arrow: 'next' } as const;
export type IconName = keyof typeof iconPaths | keyof typeof aliases;

export function brandIcon(name: IconName, extra = '') {
  const glyph = name in aliases ? aliases[name as keyof typeof aliases] : name as keyof typeof iconPaths;
  return `<svg class="icon-${glyph}${extra ? ` ${extra}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${iconPaths[glyph]}</svg>`;
}

const brandSource = '/ui/brand';
const customLogoPath = '/ui/installation-logo.png';

export function brandIdentity(title: string, displayTitle: string, installation?: InstallationConfig, surface: 'adaptive' | 'pine' = 'adaptive') {
  if (installation?.brand.logoPng) {
    return `<img class="brand-custom" src="${customLogoPath}" width="32" height="32" alt=""><span class="brand-name">${displayTitle}</span>`;
  }
  if (title === 'Wayhearth') {
    const logo = surface === 'pine' ? 'wayhearth-lockup-on-pine.svg' : 'wayhearth-lockup.svg';
    return `<img class="brand-lockup" lang="en" src="${brandSource}/${logo}" width="105" height="24" alt="Wayhearth">`;
  }
  return `<svg class="brand-symbol" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${thresholdSvg('currentColor', 'var(--brand-leaf)')}</svg><span class="brand-name">${displayTitle}</span>`;
}

export function brandIcons(installation?: InstallationConfig) {
  if (installation?.brand.logoPng) return `<link rel="icon" type="image/png" href="${customLogoPath}"><link rel="apple-touch-icon" href="${customLogoPath}">`;
  return `<link rel="icon" type="image/png" sizes="32x32" href="${brandSource}/favicon-32.png?v=2"><link rel="icon" type="image/svg+xml" href="${brandSource}/favicon.svg?v=2"><link rel="apple-touch-icon" sizes="180x180" href="${brandSource}/touch-icon.png?v=2">`;
}

export const invitePath = (product: 'trips' | 'guest') => product === 'guest' ? '/invite/stay' : '/invite/trip';

export function invitationHref(product: 'trips' | 'guest', path: string, locale: Locale) {
  return `${invitePath(product)}?lang=${encodeURIComponent(locale)}#${path.slice(1)}`;
}

export function inviteImage(product: 'trips' | 'guest', installation?: InstallationConfig) {
  if (installation?.brand.artwork === false) return installation.brand.logoPng ? customLogoPath : brandSource + '/touch-icon.png';
  return brandSource + (product === 'guest' ? '/stay-invite-v2.jpg' : '/trip-invite-v2.jpg');
}

export function shareScene(product: 'trips' | 'guest', className: string, installation?: InstallationConfig, opening = false) {
  if (installation?.brand.artwork === false) return '';
  const base = `${brandSource}/art-v1/invitation-${product === 'guest' ? 'stay' : 'trip'}`;
  return `<picture class="${className}" aria-hidden="true">
    <source type="image/webp" srcset="${base}-480.webp 480w, ${base}-960.webp 960w" sizes="${opening ? '(min-width: 52rem) 52rem, 100vw' : '(min-width: 48rem) 45rem, 75vw'}">
    <img src="${inviteImage(product, installation)}" width="1200" height="630" alt="" ${opening ? 'fetchpriority="high"' : 'decoding="async"'}>
  </picture>`;
}

export function inviteHead(locale: Locale, origin?: string, product: 'trips' | 'guest' = 'trips', installation?: InstallationConfig) {
  const name = brandTitle(locale, product, installation);
  const copy = interactionCopy(locale);
  const stay = product === 'guest';
  const title = escapeHtml(stay ? copy.stayInviteTitle : copy.inviteTitle);
  const description = escapeHtml(stay ? copy.stayInviteSummary : copy.inviteSummary);
  const artwork = installation?.brand.artwork !== false;
  const artworkAlt = escapeHtml(artwork ? (stay ? copy.stayInviteArt : copy.inviteArt) : name);
  const src = inviteImage(product, installation);
  const safeOrigin = origin && /^https?:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(origin) ? origin : '';
  const image = safeOrigin + src;
  const metadataImage = safeOrigin ? `<meta property="og:image" content="${image}">
    ${safeOrigin.startsWith('https:') ? `<meta property="og:image:secure_url" content="${image}">` : ''}
    ${artwork ? '<meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">' : ''}
    <meta property="og:image:alt" content="${artworkAlt}"><meta name="twitter:image:alt" content="${artworkAlt}">` : '';
  const theme = installation?.brand.lightAccent || installation?.brand.darkAccent ? '<link rel="stylesheet" href="/ui/installation-theme.css">' : '';
  return `<meta property="og:type" content="website"><meta property="og:title" content="${title}"><meta property="og:description" content="${description}">
    <meta property="og:site_name" content="${escapeHtml(name)}"><meta property="og:locale" content="${interactionLocale(locale) === 'en' ? 'en_US' : interactionLocale(locale).replaceAll('-', '_')}">
    <meta name="twitter:card" content="${artwork ? 'summary_large_image' : 'summary'}">${metadataImage}${brandIcons(installation)}${theme}${localeFontLink(locale)}<link rel="manifest" href="${brandSource}/manifest-${locale}.webmanifest">`;
}

export function brandHead(locale: Locale, origin?: string, product: 'trips' | 'guest' = 'trips', installation?: InstallationConfig) {
  const name = brandTitle(locale, product, installation);
  const metadataTitle = escapeHtml(name);
  const customLogo = installation?.brand.logoPng;
  const previewImage = name === 'Wayhearth' ? 'social-v2.png' : 'social-v1.png?v=2';
  const image = origin && /^https?:\/\/[a-zA-Z0-9.-]+(?::[0-9]+)?$/.test(origin)
    ? `<meta property="og:image" content="${origin}${customLogo ? customLogoPath : brandSource + '/' + previewImage}">${customLogo ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}` : '';
  const theme = installation?.brand.lightAccent || installation?.brand.darkAccent ? '<link rel="stylesheet" href="/ui/installation-theme.css">' : '';
  return `<meta property="og:type" content="website"><meta property="og:title" content="${metadataTitle}"><meta property="og:locale" content="${locale === 'en' ? 'en_US' : locale.replaceAll('-', '_')}">${image}${brandIcons(installation)}${theme}${localeFontLink(locale)}<link rel="manifest" href="${brandSource}/manifest-${locale}.webmanifest">`;
}

type Artwork = 'portland' | 'socal' | 'waypoint' | 'welcome' | 'recap' | 'garage' | 'evening';

export function brandPicture(name: Artwork, placement: 'heading' | 'filter' = 'heading') {
  const source = `/ui/brand/art-v1/${name}`;
  const sizes = placement === 'heading' ? '(min-width: 64rem) 52rem, 79vw' : '4rem';
  const dark = name === 'recap' ? `<source media="(prefers-color-scheme: dark)" type="image/webp" srcset="${source}-dark-480.webp 480w, ${source}-dark-960.webp 960w" sizes="${sizes}"><source media="(prefers-color-scheme: dark)" type="image/jpeg" srcset="${source}-dark-480.jpg">` : '';
  return `<picture class="brand-${placement}-art" data-art="${name}">${dark}
    <source type="image/webp" srcset="${source}-480.webp 480w, ${source}-960.webp 960w" sizes="${sizes}">
    <img src="${source}-480.jpg" width="960" height="540" alt="" loading="lazy" decoding="async">
  </picture>`;
}
