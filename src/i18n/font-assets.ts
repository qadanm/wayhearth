import type { LocalePack } from './runtime.ts';
import { runtimePack } from './runtime.ts';

export const localeFontFiles = {
  'body.woff2': { role: 'body', type: 'font/woff2' },
  'display.woff2': { role: 'display', type: 'font/woff2' },
  'regular.ttf': { role: 'export', type: 'font/ttf' },
  'bold.ttf': { role: 'export', type: 'font/ttf' },
} as const;

export type LocaleFontFile = keyof typeof localeFontFiles;

export function declaredFont(pack: LocalePack, name: LocaleFontFile) {
  return pack.manifest.fontRoles?.[localeFontFiles[name].role] === 'custom';
}

export function localeFontLink(locale: string) {
  const pack = runtimePack(locale);
  if (!pack || ![pack.manifest.fontRoles?.body, pack.manifest.fontRoles?.display].includes('custom')) return '';
  return `<link rel="stylesheet" data-locale-fonts href="/ui/locale-font/${pack.manifest.packId}/fonts.css">`;
}

export function localeFontStyle(pack: LocalePack) {
  const path = `/ui/locale-font/${pack.manifest.packId}`;
  let styles = '';
  if (declaredFont(pack, 'body.woff2')) styles += `@font-face{ font-family: "Wayhearth Locale Body"; src: url("${path}/body.woff2") format("woff2"); font-display: swap; font-weight: 100 900; } :root { --locale-body: "Wayhearth Locale Body"; }`;
  if (declaredFont(pack, 'display.woff2')) styles += `@font-face{ font-family: "Wayhearth Locale Display"; src: url("${path}/display.woff2") format("woff2"); font-display: swap; font-weight: 100 900; } :root { --locale-display: "Wayhearth Locale Display"; }`;
  return styles;
}

export function validFont(name: LocaleFontFile, bytes: Uint8Array) {
  if (bytes.length < 64 || bytes.length > 16 * 1024 * 1024) return false;
  const format = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  return name.endsWith('.woff2') ? format === 0x774f4632 : format === 0x00010000;
}
