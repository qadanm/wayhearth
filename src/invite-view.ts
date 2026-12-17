import { inviteHead, brandIdentity, brandIcon, shareScene } from './brand.ts';
import { interactionCopy, interactionMessageLocale } from './i18n/trip-interaction.ts';
import { packPresentation } from './i18n/runtime.ts';
import { brandTitle, escapeHtml as e, languageSwitch, presentationAttributes } from './presentation.ts';
import type { InstallationConfig } from './installation.ts';
import { uiCopy } from './ui-copy.ts';

export function renderInvitation(locale: string, origin: string, product: 'trips' | 'guest', installation?: InstallationConfig) {
  const copy = interactionCopy(locale);
  const brand = brandTitle(locale, product, installation);
  const stay = product === 'guest';
  const title = stay ? 'stayInviteTitle' : 'inviteTitle';
  const summary = stay ? 'stayInviteSummary' : 'inviteSummary';
  const action = stay ? 'openStay' : 'openTrip';
  const illustrated = installation?.brand.artwork !== false;
  const languages = languageSwitch({ locale, label: uiCopy(locale).language, href: selected => `?lang=${encodeURIComponent(selected)}`, control: 'invite-language', installation });
  return `<!doctype html><html lang="${e(locale)}" dir="${packPresentation(locale).direction}"${presentationAttributes(installation)}>
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer">
  <title>${e(copy[title])} · ${e(brand)}</title>
  ${inviteHead(locale, origin, product, installation)}
  <link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/interaction.css">
  <script type="module" src="/ui/invitation.js"></script></head>
  <body class="invite-shell"><main class="invite-stage${illustrated ? ' invite-stage-illustrated' : ''}">
    ${shareScene(product, 'invite-scene', installation, true)}
    <header class="invite-masthead"><div class="wordmark">${brandIdentity(brand, e(brand), installation, illustrated ? 'pine' : 'adaptive')}</div>${languages ? `<div data-invite-languages hidden>${languages}</div>` : ''}</header>
    <div class="invite-content">
      <h1 lang="${interactionMessageLocale(locale, title)}" dir="auto">${e(copy[title])}</h1>
      <p lang="${interactionMessageLocale(locale, summary)}" dir="auto">${e(copy[summary])}</p>
      <a class="control invite-action" data-open-invitation hidden>${brandIcon(stay ? 'home' : 'plan')}<span lang="${interactionMessageLocale(locale, action)}" dir="auto">${e(copy[action])}</span>${brandIcon('next')}</a>
      <p class="invite-error" lang="${interactionMessageLocale(locale, 'incomplete')}" data-incomplete hidden>${brandIcon('warning')}<span>${e(copy.incomplete)}</span></p>
      <noscript><p lang="${interactionMessageLocale(locale, 'enableScript')}">${e(copy.enableScript)}</p></noscript>
    </div></main></body></html>`;
}
