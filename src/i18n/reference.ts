import type { InstallationConfig } from '../installation.ts';

export const referencePacks = {
  en: { locale: 'en', packId: 'en', nativeName: 'English', direction: 'ltr' },
} as const satisfies Record<'en', { locale: 'en'; packId: string; nativeName: string; direction: 'rtl' | 'ltr' }>;

export function localePreferenceCookie(config: InstallationConfig) {
  return `${config.localization.preferenceScope ?? 'wayhearth'}-language`;
}
