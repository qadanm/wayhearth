import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { buildLocalePack, translationTemplate } from '../src/i18n/pack-contract.ts';

const expanded = { a: 'áá', e: 'ëë', i: 'í', o: 'óó', u: 'üü', A: 'ÁÁ', E: 'ËË', I: 'Í', O: 'ÓÓ', U: 'ÜÜ' };
const expand = (text: string) => text.replace(/[aeiou]/gi, (letter) => expanded[letter as keyof typeof expanded]);

export async function createPseudolocales(output: string) {
  const variants = [
    { locale: 'en-XA', packId: 'test-expanded', nativeName: 'Expanded test', direction: 'ltr' },
    { locale: 'en-XB', packId: 'test-mixed-rtl', nativeName: 'Mirrored test', direction: 'rtl' },
  ] as const;
  for (const { locale, packId, nativeName, direction } of variants) {
    const manifest = {
      schemaVersion: 1, locale, packId, nativeName, displayName: nativeName, direction,
      format: { calendar: 'gregory', numberingSystem: 'latn', hourCycle: 'h23' },
      fontRoles: { body: 'system', display: 'system', export: 'noto-sans' },
      messageFile: 'messages.json', messageFormat: 'named-placeholders-v1', coverage: 'complete',
      reviewStatus: 'unreviewed', license: 'MIT',
    };
    const messages = Object.fromEntries(Object.entries(translationTemplate(locale)).map(([key, value]) => {
      if (key === 'exports.fileBase' || key === 'exports.optionalFileBase') return [key, 'synthetic-pseudo-export'];
      const sample = value.split(/(\{[a-zA-Z][a-zA-Z0-9_]*\})/).map((text, index) => index % 2 ? text : expand(text)).join('');
      return [key, direction === 'rtl' ? `Mirrored · ${sample}` : `［${sample}］`];
    }));
    buildLocalePack(manifest, messages);
    const destination = join(output, packId);
    await mkdir(destination, { recursive: true, mode: 0o700 });
    await Promise.all(Object.entries({ manifest, messages }).map(([key, data]) => writeFile(
      join(destination, `${key}.json`), JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 },
    )));
  }
}

if (import.meta.main) {
  const output = process.argv[2];
  if (!output) throw new Error('Provide a test locale output directory.');
  await createPseudolocales(output);
}
