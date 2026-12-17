import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = fileURLToPath(new URL('../site', import.meta.url));
const paths = [
  'llms.txt', 'index.html', 'docs.html', 'demo.html', 'site.css', 'demo.js',
  'assets/OFL-BricolageGrotesque.txt', 'assets/OFL-Newsreader.txt',
  'assets/social-card.jpg', 'assets/favicon-32.png', 'assets/favicon.svg', 'assets/touch-icon.png', 'assets/wayhearth-lockup.svg',
  'assets/newsreader-italic-latin.woff2',
  'assets/alder-bay-600.webp', 'assets/alder-bay-1120.webp',
  'assets/campaign-compact-480.webp', 'assets/campaign-compact-880.webp',
  'assets/campaign-wide-960.webp', 'assets/campaign-wide-1600.webp',
  'assets/campaign-stays.webp', 'assets/campaign-trips.webp', 'assets/wayhearth-campaign.jpg',
  'assets/threshold-phone-420.webp', 'assets/threshold-phone-780.webp',
  'assets/threshold-wide-960.webp', 'assets/threshold-wide-1536.webp',
].sort();

if (process.argv.length !== 3) throw new Error('Usage: node scripts/build-pages.mjs <new static directory>');
const requested = resolve(process.argv[2]);
const output = join(await realpath(dirname(requested)), requested.split(sep).at(-1));
const relativeOutput = relative(site, output);
if (!isAbsolute(relativeOutput) && relativeOutput !== '..' && !relativeOutput.startsWith('..' + sep)) {
  throw new Error('Build to a new directory outside the source site.');
}

const files = new Map();
for (const file of paths) {
  const source = join(site, file);
  if (!(await lstat(source)).isFile() || await realpath(source) !== source) throw new Error(`Unexpected static asset: ${file}.`);
  files.set(file, await readFile(source));
}
files.set('.nojekyll', Buffer.alloc(0));

const projectBase = new URL('https://preview.invalid/wayhearth/');
const html = new Map([...files].filter(([file]) => file.endsWith('.html')).map(([file, data]) => [file, data.toString()]));
const linkAttributes = /\b(href|src|srcset)="([^"]+)"/giu;
const styleLinks = /url\(["']?([^)"']+)["']?\)/giu;
const hasCapability = /https?:\/\/[^\s"'<>]+\/[A-Za-z0-9_-]{32}(?:[\s/?"'<#]|$)/u;

const externalLinks = new Set([
  'http://127.0.0.1:8787/owner',
  'https://github.com/qadanm/wayhearth',
  'https://github.com/qadanm/wayhearth/tree/main/deploy/worker',
  'https://github.com/qadanm/wayhearth/blob/main/SELF-HOSTING.md',
  'https://developers.cloudflare.com/d1/reference/time-travel/',
]);

function checkPath(file, value, kind) {
  if (kind === 'href' && externalLinks.has(value)) return;
  const parsed = new URL(value, new URL(file, projectBase));
  if (parsed.origin !== projectBase.origin || !parsed.pathname.startsWith(projectBase.pathname) ||
      value.startsWith('/') || /^[a-z][a-z0-9+.-]*:/iu.test(value)) {
    throw new Error(`Invalid project-site reference in ${file}.`);
  }
  const target = decodeURIComponent(parsed.pathname.slice(projectBase.pathname.length)) || 'index.html';
  if (!files.has(target)) throw new Error(`Missing reviewed site file ${target} referenced by ${file}.`);
  if (parsed.hash && html.has(target)) {
    const anchor = decodeURIComponent(parsed.hash.slice(1));
    const ids = Array.from(html.get(target).matchAll(/\bid="([^"]+)"/giu), match => match[1]);
    if (!ids.includes(anchor)) throw new Error(`Missing section ${anchor} in ${target}.`);
  }
}

for (const [file, data] of files) {
  if (!/\.(?:html|css|js|txt)$/.test(file)) continue;
  const text = data.toString();
  if (hasCapability.test(text) || /(?:-----BEGIN [A-Z ]*PRIVATE KEY-----|\bgithub_pat_[A-Za-z0-9_]{40,}\b)/u.test(text)) {
    throw new Error(`Private-data-shaped content found in ${file}.`);
  }
  if (file.endsWith('.html')) {
    for (const [, kind, value] of text.matchAll(linkAttributes)) {
      const values = kind === 'srcset' ? value.split(',').map(candidate => candidate.trim().split(/\s+/u)[0]) : [value];
      for (const reference of values) checkPath(file, reference, kind);
    }
  }
  if (file.endsWith('.css')) for (const [, reference] of text.matchAll(styleLinks)) checkPath(file, reference, 'asset');
}

const inventory = [...files].sort(([a], [b]) => a.localeCompare(b, 'en')).map(([file, data]) => ({
  path: file, size: data.length, sha256: createHash('sha256').update(data).digest('hex'),
}));
const receipt = {
  schemaVersion: 1, status: 'synthetic-static-review', projectPath: '/wayhearth/',
  sha256: createHash('sha256').update(JSON.stringify(inventory)).digest('hex'),
  files: inventory,
};
const report = output + '-review.json';
await mkdir(output, { mode: 0o755 });
for (const [file, data] of files) {
  const target = join(output, file);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, data, { flag: 'wx' });
}
await writeFile(report, JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
console.log(`Packaged ${inventory.length} synthetic static files. Review manifest: ${report}`);
