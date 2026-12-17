import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { brandColors, thresholdSvg } from '../src/identity.ts';

const { paper, evergreen, lightInk, brass, aperture } = brandColors;
const kit = new URL('../brand/', import.meta.url);
const app = new URL('../public/ui/brand/', import.meta.url);
const pages = new URL('../site/assets/', import.meta.url);
const lettering = readFileSync(new URL('lettering.svg', kit), 'utf8')
  .replace(/^<svg[^>]*>\s*|\s*<\/svg>\s*$/gu, '').replace(' fill="currentColor"', '');

function vector(width: number, height: number, content: string, size = false) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"${size ? ` width="${width}" height="${height}"` : ''}>${content}</svg>\n`;
}

function save(directory: URL, name: string, data: string | Buffer) {
  writeFileSync(new URL(name, directory), data);
}

function png(source: string, width: number, height = width) {
  return execFileSync('rsvg-convert', ['--width', String(width), '--height', String(height)], { input: source });
}

function lockup(ink: string, leaf: string) {
  return thresholdSvg(ink, leaf) + `<g fill="${ink}" transform="translate(26 4.72) scale(.0162)">${lettering}</g>`;
}

const darkPalette = `  @media (prefers-color-scheme: dark) { svg { color: ${lightInk}; --leaf: ${aperture}; } }\n`;
const lockupStyle = (onPine = false) => `<style>
  svg { color: ${onPine ? lightInk : evergreen}; --leaf: ${onPine ? aperture : brass}; }
${onPine ? '' : darkPalette}  @media (forced-colors: active) { svg { color: CanvasText; --leaf: CanvasText; } }
</style>`;

const variants = [
  { name: 'on-paper', ink: evergreen, leaf: brass },
  { name: 'on-pine', ink: lightInk, leaf: aperture },
  { name: 'mono-ink', ink: '#000', leaf: '#000' },
  { name: 'mono-white', ink: '#fff', leaf: '#fff' },
];
for (const { name, ink, leaf } of variants) {
  save(kit, `threshold-${name}.svg`, vector(24, 24, thresholdSvg(ink, leaf)));
  save(kit, `lockup-${name}.svg`, vector(105, 24, lockup(ink, leaf)));
}

const appLockup = vector(105, 24, lockupStyle() + lockup('currentColor', 'var(--leaf)'));
const favicon = vector(24, 24, lockupStyle() + thresholdSvg('currentColor', 'currentColor', true));
const notice = readFileSync(new URL('OFL-BricolageGrotesque.txt', kit));
const faviconTile = vector(32, 32, `<rect width="32" height="32" rx="6" fill="${evergreen}"/><g transform="translate(4 4)">${thresholdSvg(lightInk, lightInk, true)}</g>`);
const legacyFavicon = png(faviconTile, 32);
for (const directory of [app, pages]) {
  mkdirSync(fileURLToPath(directory), { recursive: true });
  save(directory, 'wayhearth-lockup.svg', appLockup);
  save(directory, 'OFL-BricolageGrotesque.txt', notice);
  save(directory, 'favicon.svg', favicon);
  save(directory, 'favicon-32.png', legacyFavicon);
}
save(app, 'wayhearth-lockup-on-pine.svg', vector(105, 24, lockupStyle(true) + lockup('currentColor', 'var(--leaf)')));

function iconTile(side: number, inset: number) {
  return vector(side, side, `<rect width="${side}" height="${side}" fill="${evergreen}"/><g transform="translate(${inset} ${inset}) scale(${(side - inset * 2) / 24})">${thresholdSvg(lightInk, aperture)}</g>`, true);
}

for (const side of [180, 192, 512]) {
  save(app, side === 180 ? 'touch-icon.png' : `app-${side}.png`, png(iconTile(side, side * .14), side));
}
save(app, 'app-maskable-512.png', png(iconTile(512, 100), 512));
save(pages, 'touch-icon.png', readFileSync(new URL('touch-icon.png', app)));

const social = (foreground: string) => vector(1200, 630, `<rect width="1200" height="630" fill="${evergreen}"/>
  <path fill="#224938" d="M725 630V303c0-156 119-253 280-253 80 0 146 23 195 61v519Z"/>
  <path fill="#173e30" d="M791 630V303c0-118 88-187 214-187 79 0 143 26 195 70v444Z"/>
  <path fill="#b17a3d" d="m970 409 230-84v305l-230 0Z"/>
  ${foreground}`, true);
const socialLockup = `<g transform="translate(78 254) scale(4.95)">${lockup(lightInk, aperture)}</g>`;
const socialThreshold = `<g transform="translate(207 147) scale(14)">${thresholdSvg(lightInk, aperture)}</g>`;
save(app, 'social-v2.png', png(social(socialLockup), 1200, 630));
save(app, 'social-v1.png', png(social(socialThreshold), 1200, 630));
