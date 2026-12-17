import bidiFactory from 'bidi-js';
import type { Font } from 'fontkit';
import type { Page } from './layout.ts';

const bidi = bidiFactory();
const controls = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function unicodeHex(value: string) {
  return Array.from({ length: value.length }, (_, index) => value.charCodeAt(index).toString(16).padStart(4, '0')).join('');
}

export function searchableText(pages: Page[], font: Font, rtl: boolean) {
  function geometricOrder(value: string) {
    const clean = value.replace(controls, '');
    if (!rtl) return clean;
    return bidi.getReorderedString(clean, bidi.getEmbeddingLevels(clean, 'rtl'));
  }
  const codes = new Map<string, number>();
  for (const page of pages) for (const mark of page.marks) {
    if (mark.kind !== 'text') continue;
    for (const character of geometricOrder(mark.logical)) {
      if (!codes.has(character)) codes.set(character, codes.size + 1);
    }
  }

  if (codes.size > 65_535) throw new Error('PDF text exceeds the maximum number of distinct characters.');
  const cids = new Uint8Array((codes.size + 1) * 2);
  const view = new DataView(cids.buffer);
  const subset = font.createSubset();
  const mappings: string[] = [];
  for (const [character, code] of codes) {
    const glyph = font.glyphForCodePoint(character.codePointAt(0)!);
    // Fontkit's type declaration returns boolean here. The TTF implementation
    // returns the glyph index in the new font, including zero for .notdef.
    view.setUint16(code * 2, Number(subset.includeGlyph(glyph)));
    mappings.push(`<${code.toString(16).padStart(4, '0')}> <${unicodeHex(character)}>`);
  }
  const groups: string[] = [];
  for (let offset = 0; offset < mappings.length; offset += 100) {
    const group = mappings.slice(offset, offset + 100);
    groups.push(`${group.length} beginbfchar\n${group.join('\n')}\nendbfchar`);
  }

  const unicode = `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Wayhearth-Unicode def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${groups.join('\n')}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
  const fontBytes = Uint8Array.from(subset.encode());

  function encode(value: string) {
    const characters = [...geometricOrder(value)];
    const hex = characters.map((character) => codes.get(character)!.toString(16).padStart(4, '0')).join('');
    return { hex, count: characters.length, actual: 'FEFF' + unicodeHex(value.replace(controls, '')) };
  }

  return { cids, unicode, fontBytes, encode };
}
