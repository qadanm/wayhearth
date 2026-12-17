import { packPresentation } from './i18n/runtime.ts';
import type { InstallationConfig } from './installation.ts';
import { localePreferenceCookie } from './i18n/reference.ts';
import type { Locale } from './model.ts';

export function escapeHtml(value: string | number): string {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

export function brandTitle(locale: Locale, product: 'trips' | 'guest', installation?: InstallationConfig) {
  if (installation) {
    const module = product === 'guest' ? 'stays' : 'trips';
    return installation.brand.labels?.[`${module}.${locale}`] ?? installation.brand.name;
  }
  return product === 'guest'
    ? 'Wayhearth Stays'
    : 'Wayhearth Trips';
}

export function presentationAttributes(installation?: InstallationConfig) {
  if (!installation) return '';
  return ` data-language-key="${escapeHtml(localePreferenceCookie(installation))}" data-enabled-locales="${installation.localization.enabledLocales.join(',')}" data-appearance="${installation.brand.appearance ?? 'system'}"`;
}

export function languageSwitch(options: {
  locale: Locale;
  label: string;
  href: (locale: Locale) => string;
  control: 'language' | 'guest-language' | 'download-language' | 'invite-language';
  installation?: InstallationConfig;
  className?: string;
}) {
  const locales = options.installation?.localization.enabledLocales ?? ['en'] as const;
  if (locales.length < 2) return '';
  const links = locales.map((locale) => {
    const pack = packPresentation(locale);
    return `<a href="${escapeHtml(options.href(locale))}" data-${options.control}="${locale}" lang="${locale}" dir="${pack.direction}"${locale === options.locale ? ' aria-current="true"' : ''}>${pack.nativeName}</a>`;
  });
  return `<nav class="lang-switch${options.className ? ` ${options.className}` : ''}" aria-label="${escapeHtml(options.label)}">${links.join('')}</nav>`;
}
