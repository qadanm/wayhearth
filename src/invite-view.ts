import { inviteHead, brandIdentity, inviteImage } from './brand.ts';
import { interactionCopy, interactionLocale } from './i18n/trip-interaction.ts';
import { packPresentation } from './i18n/runtime.ts';
import { brandTitle, escapeHtml as e, presentationAttributes } from './presentation.ts';
import type { InstallationConfig } from './installation.ts';

export function renderInvitation(locale: string, origin: string, product: 'trips' | 'guest', installation?: InstallationConfig) {
  const copy = interactionCopy(locale);
  const copyLocale = interactionLocale(locale);
  const brand = brandTitle(locale, product, installation);
  const stay = product === 'guest';
  return `<!doctype html><html lang="${e(locale)}" dir="${packPresentation(locale).direction}"${presentationAttributes(installation)}>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${e(stay ? copy.stayInviteTitle : copy.inviteTitle)} · ${e(brand)}</title>
  ${inviteHead(locale, origin, product, installation)}
  <link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/interaction.css">
  <script type="module" src="/ui/invitation.js"></script></head>
  <body><header class="site-header"><div class="frame header-inner"><div class="wordmark">${brandIdentity(brand, e(brand), installation)}</div></div></header>
  <main class="invite-page frame" lang="${e(copyLocale)}"><section class="invite-panel">
    ${installation?.brand.artwork === false ? '' : `<img src="${inviteImage(product, installation)}" width="1200" height="630" alt="" fetchpriority="high">`}
    <div class="invite-content"><h1>${e(stay ? copy.stayInviteTitle : copy.inviteTitle)}</h1>
    <p>${e(stay ? copy.stayInviteSummary : copy.inviteSummary)}</p>
    <a class="control invite-action" data-open-invitation hidden>${e(stay ? copy.openStay : copy.openTrip)}</a>
    <p class="notice" data-incomplete hidden>${e(copy.incomplete)}</p>
    <noscript><p>${e(copy.enableScript)}</p></noscript></div></section></main></body></html>`;
}
