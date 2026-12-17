import bidiFactory from "bidi-js";
import { create } from "fontkit";
import type { Font } from "fontkit";

export type FontLoader = (file: string) => Promise<ArrayBuffer>;
export type Typefaces = Awaited<ReturnType<typeof loadTypefaces>>;
const bidi = bidiFactory();

export async function loadTypefaces(load: FontLoader, custom?: string) {
  async function font(stem: string, weight: "Regular" | "Bold") {
    const face = create(new Uint8Array(await load(stem === 'custom' && custom ? `/ui/locale-font/${custom}/${weight.toLowerCase()}.ttf` : `${stem}-${weight}.ttf`)) as unknown as Buffer);
    if ("fonts" in face) throw new Error("Export font must contain exactly one face");
    return face;
  }
  const [regular, bold] = await Promise.all([font("NotoSans", "Regular"), font("NotoSans", "Bold")]);
  const [customRegular, customBold] = custom ? await Promise.all([font('custom', 'Regular'), font('custom', 'Bold')]) : [undefined, undefined];
  return { regular, bold, customRegular, customBold };
}

type Point = [number, number];
export type PathCommand =
  | { command: "moveTo" | "lineTo"; args: Point }
  | { command: "quadraticCurveTo"; args: [number, number, number, number] }
  | { command: "bezierCurveTo"; args: [number, number, number, number, number, number] }
  | { command: "closePath"; args: [] };

export type Glyph = {
  id: string;
  x: number;
  y: number;
  scale: number;
  commands: () => PathCommand[];
  svg: () => string;
};

export type GlyphLine = { width: number; glyphs: Glyph[] };

function runFont(typefaces: Typefaces, bold: boolean): Font {
  const custom = bold ? typefaces.customBold : typefaces.customRegular;
  if (custom) return custom;
  return bold ? typefaces.bold : typefaces.regular;
}

export function shapeLine(text: string, typefaces: Typefaces, size: number, bold: boolean, rtl: boolean): GlyphLine {
  const embedding = bidi.getEmbeddingLevels(text, rtl ? "rtl" : "ltr");
  const mirrors = bidi.getMirroredCharactersMap(text, embedding);
  const order = Array.from({ length: text.length }, (_, i) => i);
  for (const [first, last] of bidi.getReorderSegments(text, embedding)) {
    order.splice(first, last - first + 1, ...order.slice(first, last + 1).reverse());
  }

  // Reorder the runs, then shape each run in logical order. Reversing
  // characters before shaping would break joining and combining marks.
  const runs: { first: number; last: number; level: number }[] = [];
  for (const index of order) {
    const previous = runs.at(-1);
    const level = embedding.levels[index];
    if (previous?.level === level && (index === previous.first - 1 || index === previous.last + 1)) {
      previous.first = Math.min(previous.first, index);
      previous.last = Math.max(previous.last, index);
    } else {
      runs.push({ first: index, last: index, level });
    }
  }

  let width = 0;
  const glyphs: Glyph[] = [];
  for (const { first, last, level } of runs) {
    let logical = "";
    for (let i = first; i <= last; i += 1) logical += mirrors.get(i) ?? text.charAt(i);
    logical = logical.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "");
    if (!logical) continue;

    const primary = runFont(typefaces, bold);
    const sans = bold ? typefaces.bold : typefaces.regular;
    const fonts: { text: string; font: Font }[] = [];
    for (const character of logical) {
      const code = character.codePointAt(0)!;
      const font = primary.hasGlyphForCodePoint(code) ? primary
        : sans.hasGlyphForCodePoint(code) ? sans : primary;
      const previous = fonts.at(-1);
      if (previous?.font === font) previous.text += character;
      else fonts.push({ text: character, font });
    }
    if (level % 2) fonts.reverse();
    for (const { text: chunk, font } of fonts) {
      const scale = size / font.unitsPerEm;
      const run = font.layout(chunk, undefined, undefined, undefined, level % 2 ? "rtl" : "ltr");
      run.glyphs.forEach((glyph, i) => {
        const position = run.positions[i];
        glyphs.push({
          id: `${font.postscriptName}-${glyph.id}`,
          x: width + position.xOffset * scale,
          y: position.yOffset * scale,
          scale,
          commands: () => glyph.path.commands as PathCommand[],
          svg: () => glyph.path.toSVG(),
        });
        width += position.xAdvance * scale;
      });
    }
  }
  return { width, glyphs };
}
