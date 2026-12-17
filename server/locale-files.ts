import { installationCatalog, installationCatalogMap } from '../src/stay/catalog/installation.ts';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { declaredFont, localeFontFiles, validFont } from '../src/i18n/font-assets.ts';
import type { LocaleFontFile } from '../src/i18n/font-assets.ts';
import { buildLocalePack } from '../src/i18n/pack-contract.ts';
import { localePackRequirements, readInstallation } from '../src/installation.ts';

export async function loadInstallationFiles(raw: string | undefined, directory = process.env.WAYHEARTH_LOCALES) {
  const required = raw ? localePackRequirements(JSON.parse(raw)) : [];
  const packs = new Map(await Promise.all(required.map(async ({ locale, packId }) => {
    if (!directory) throw new Error('Set WAYHEARTH_LOCALES to the locale pack directory.');
    async function readJson(name: string) {
      const file = resolve(directory!, packId, name);
      if ((await stat(file)).size > 1_200_000) throw new Error('The locale pack JSON file exceeds 1.2 MB.');
      return JSON.parse(await readFile(file, 'utf8'));
    }
    const pack = buildLocalePack(await readJson('manifest.json'), await readJson('messages.json'));
    return [locale, pack] as const;
  })));
  const installation = readInstallation(raw, undefined, packs);
  async function readFont(packId: string, name: LocaleFontFile) {
    if (!directory) return;
    const pack = [...packs.values()].find((entry) => entry.manifest.packId === packId);
    if (!pack || !declaredFont(pack, name)) return;
    const path = resolve(directory, packId, name);
    if ((await stat(path)).size > 16 * 1024 * 1024) throw new Error('Locale font exceeds 16 MiB.');
    const bytes = new Uint8Array(await readFile(path));
    if (!validFont(name, bytes)) throw new Error('The locale font format is invalid.');
    return bytes;
  }
  for (const pack of packs.values()) {
    for (const name of Object.keys(localeFontFiles) as LocaleFontFile[]) {
      if (declaredFont(pack, name)) await readFont(pack.manifest.packId, name);
    }
  }
  const catalogDirectory = process.env.WAYHEARTH_CATALOGS;
  const catalogDocuments = new Map(await Promise.all((installation.catalogs ?? []).map(async (id) => {
    if (!catalogDirectory) throw new Error('Set WAYHEARTH_CATALOGS to the catalog directory.');
    const file = resolve(catalogDirectory, id + '.json');
    if ((await stat(file)).size > 800_000) throw new Error('Activity catalog exceeds 800 KB.');
    const document: unknown = JSON.parse(await readFile(file, 'utf8'));
    return [id, document] as const;
  })));
  const activities = installationCatalogMap([...catalogDocuments].map(([id, document]) =>
    installationCatalog(id, document, installation.localization),
  ));
  return { installation, packs, readFont, activities, catalogDocuments };
}
