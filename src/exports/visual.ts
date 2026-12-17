import { brandColors, thresholdPaths, thresholdSvg } from '../identity.ts';
import type { TripSnapshot } from "../model.ts";
import type { Page } from "./layout.ts";
import { layout, palette } from "./layout.ts";
import type { FontLoader, PathCommand, Typefaces } from "./typeface.ts";
import { loadTypefaces } from "./typeface.ts";
import { searchableText, unicodeHex } from "./pdf-text.ts";
import { uiCopy } from "../ui-copy.ts";
import { displayDirection } from "../i18n/format.ts";
import { withRenderPack } from "../i18n/runtime.ts";
import type { LocalePack } from "../i18n/runtime.ts";

type ExportSnapshot = TripSnapshot & { localePack?: LocalePack };

const utf8 = new TextEncoder();
const n = (value: number) => Number(value.toFixed(5)).toString();
const xmlText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

function pdfColor(hex: string): string {
  return [1, 3, 5].map((index) => n(Number.parseInt(hex.slice(index, index + 2), 16) / 255)).join(" ");
}

function pdfPath(commands: PathCommand[]): string {
  let x = 0;
  let y = 0;
  let originX = 0;
  let originY = 0;
  const lines: string[] = [];
  for (const { command, args } of commands) {
    switch (command) {
      case "moveTo":
      case "lineTo": {
        [x, y] = args;
        if (command === "moveTo") {
          originX = x;
          originY = y;
        }
        lines.push(`${n(x)} ${n(y)} ${command === "moveTo" ? "m" : "l"}`);
        break;
      }
      case "quadraticCurveTo": {
        const [anchorX, anchorY, endX, endY] = args;
        lines.push([
          x + (anchorX - x) * 2 / 3,
          y + (anchorY - y) * 2 / 3,
          endX + (anchorX - endX) * 2 / 3,
          endY + (anchorY - endY) * 2 / 3,
          endX, endY,
        ].map(n).join(" ") + " c");
        x = endX;
        y = endY;
        break;
      }
      case "bezierCurveTo":
        lines.push(args.map(n).join(" ") + " c");
        x = args[4];
        y = args[5];
        break;
      case "closePath":
        lines.push("h");
        x = originX;
        y = originY;
        break;
    }
  }
  return lines.join("\n");
}

function actualText(value: string): string {
  return 'FEFF' + unicodeHex(value.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ''));
}

function pdfBrandPath(ink: string): string {
  const operators = { M: "m", L: "l", C: "c", Z: "h" };
  return thresholdPaths.map((path, index) => {
    const outline = path.map(([kind, ...args]) => [...args, operators[kind]].join(" ")).join("\n");
    return `${index === 0 ? ink : pdfColor(brandColors.aperture)} rg\n${outline}\nf`;
  }).join("\n");
}

function pdfPage(page: Page, paths: Map<string, string>, encode: ReturnType<typeof searchableText>['encode']): string {
  const parts: string[] = [];
  for (const mark of page.marks) {
    const color = pdfColor(palette[mark.color]);
    if (mark.kind === "box") {
      parts.push(`${color} rg ${n(mark.x)} ${n(page.height - mark.y - mark.height)} ${n(mark.width)} ${n(mark.height)} re f`);
      continue;
    }

    if (mark.kind === "brand") {
      const scale = n(mark.size / 24);
      parts.push(`q ${scale} 0 0 -${scale} ${n(mark.x)} ${n(page.height - mark.y)} cm\n${pdfBrandPath(color)}\nQ`);
      continue;
    }

    const baseline = page.height - mark.y;
    parts.push(`${color} rg`);
    for (const glyph of mark.shape.glyphs) {
      let path = paths.get(glyph.id);
      if (path === undefined) {
        path = pdfPath(glyph.commands());
        paths.set(glyph.id, path);
      }
      if (!path) continue;
      parts.push(`q ${n(glyph.scale)} 0 0 ${n(glyph.scale)} ${n(mark.x + glyph.x)} ${n(baseline + glyph.y)} cm\n${path}\nf Q`);
    }

    const code = encode(mark.logical);
    if (!code.count) continue;
    // The glyph outlines stay identical to PNG. A Unicode-mapped invisible
    // text layer makes the original words selectable and searchable in PDF readers.
    const horizontalPercent = mark.width / (mark.size * code.count) * 100;
    parts.push(`/Span << /ActualText <${code.actual}> >> BDC
BT /F1 ${n(mark.size)} Tf 3 Tr ${n(horizontalPercent)} Tz 1 0 0 1 ${n(mark.x)} ${n(baseline)} Tm <${code.hex}> Tj ET
EMC`);
  }
  return parts.join("\n");
}

async function deflate(value: string | Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const transform = new CompressionStream("deflate");
  const bytes = typeof value === 'string' ? utf8.encode(value) : value;
  const source = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(bytes); controller.close(); },
  });
  return new Uint8Array(await new Response(source.pipeThrough(transform)).arrayBuffer());
}

async function makePdf(pages: Page[], snapshot: TripSnapshot, creator: string, font: Typefaces['regular'], rtl: boolean): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  const add = (value: string | Uint8Array<ArrayBuffer>) => {
    const bytes = typeof value === "string" ? utf8.encode(value) : value;
    parts.push(bytes);
    length += bytes.length;
  };
  const offsets: number[] = [0];
  const object = (id: number, body: string) => {
    offsets[id] = length;
    add(`${id} 0 obj\n${body}\nendobj\n`);
  };
  function stream(id: number, bytes: Uint8Array<ArrayBuffer>, fields = '') {
    offsets[id] = length;
    add(`${id} 0 obj\n<< /Length ${bytes.length}${fields} >>\nstream\n`);
    add(bytes);
    add("\nendstream\nendobj\n");
  }
  const pageStart = 10;
  const pdfText = searchableText(pages, font, rtl);
  const baseFont = '/WAYHAR+NotoSans-Regular';
  add(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 10, 37, 198, 208, 227, 245, 10]));
  object(1, `<< /Type /Catalog /Pages 2 0 R /Lang (${snapshot.locale}) >>`);
  object(2, `<< /Type /Pages /Kids [${pages.map((_, index) => `${pageStart + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  object(3, `<< /Type /Font /Subtype /Type0 /BaseFont ${baseFont} /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 7 0 R >>`);
  object(4, `<< /Title <${actualText(snapshot.title)}> /Creator <${actualText(creator)}> >>`);
  object(5, `<< /Type /Font /Subtype /CIDFontType2 /BaseFont ${baseFont}
    /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 6 0 R /DW 1000 /CIDToGIDMap 8 0 R >>`);
  object(6, `<< /Type /FontDescriptor /FontName ${baseFont} /Flags 4 /FontBBox [-621 -389 2800 1067]
    /ItalicAngle 0 /Ascent 1069 /Descent -293 /CapHeight 714 /StemV 80 /FontFile2 9 0 R >>`);
  stream(7, utf8.encode(pdfText.unicode));
  stream(8, await deflate(pdfText.cids), ' /Filter /FlateDecode');
  stream(9, await deflate(pdfText.fontBytes), ` /Length1 ${pdfText.fontBytes.length} /Filter /FlateDecode`);
  const paths = new Map<string, string>();
  for (const [index, page] of pages.entries()) {
    const pageId = pageStart + index * 2;
    const streamId = pageId + 1;
    object(pageId, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}]
/Resources << /Font << /F1 3 0 R >> >> /Contents ${streamId} 0 R >>`);
    stream(streamId, await deflate(pdfPage(page, paths, pdfText.encode)), ' /Filter /FlateDecode');
  }
  const xref = length;
  add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1)) add(`${String(offset).padStart(10, "0")} 00000 n \n`);
  add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const pdf = new Uint8Array(length);
  let position = 0;
  for (const bytes of parts) {
    pdf.set(bytes, position);
    position += bytes.length;
  }
  return pdf;
}

export async function renderPdf(snapshot: ExportSnapshot, load: FontLoader): Promise<Uint8Array<ArrayBuffer>> {
  const fonts = await loadTypefaces(load,
    snapshot.localePack?.manifest.fontRoles?.export === 'custom' ? snapshot.localePack.manifest.packId : undefined);
  return withRenderPack(snapshot.localePack, () => makePdf(layout(snapshot, fonts, "page"), snapshot, snapshot.brandName ?? uiCopy(snapshot.locale).brand, fonts.regular, displayDirection(snapshot.locale) === 'rtl'));
}

export async function createExportSvg(snapshot: ExportSnapshot, load: FontLoader) {
  const fonts = await loadTypefaces(load,
    snapshot.localePack?.manifest.fontRoles?.export === 'custom' ? snapshot.localePack.manifest.packId : undefined);
  const [page] = withRenderPack(snapshot.localePack, () => layout(snapshot, fonts, "image"));
  const scale = Math.min(2, 12_000 / page.height, Math.sqrt(14_000_000 / page.height / page.width));
  const width = Math.floor(page.width * scale);
  const height = Math.floor(page.height * scale);
  const outlines = new Map<string, { id: string; path: string }>();
  const marks = page.marks.map((mark) => {
    if (mark.kind === "box") {
      return `<rect x="${n(mark.x)}" y="${n(mark.y)}" width="${n(mark.width)}" height="${n(mark.height)}" fill="${palette[mark.color]}"/>`;
    }

    if (mark.kind === "brand") {
      const scale = n(mark.size / 24);
      return `<g transform="translate(${n(mark.x)},${n(mark.y)}) scale(${scale})">${thresholdSvg(palette[mark.color], brandColors.aperture)}</g>`;
    }

    return `<g fill="${palette[mark.color]}">${mark.shape.glyphs.flatMap((glyph) => {
      let outline = outlines.get(glyph.id);
      if (!outline) {
        outline = { id: `g${outlines.size}`, path: glyph.svg() };
        outlines.set(glyph.id, outline);
      }
      if (!outline.path) return [];
      return `<use xlink:href="#${outline.id}" transform="translate(${n(mark.x + glyph.x)},${n(mark.y - glyph.y)}) scale(${n(glyph.scale)},-${n(glyph.scale)})"/>`;
    }).join("")}</g>`;
  });
  const definitions = [...outlines.values()].filter(({ path }) => path)
    .map(({ id, path }) => `<path id="${id}" d="${path}"/>`).join("");
  return {
    width,
    height,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xml:lang="${snapshot.locale}" width="${width}" height="${height}" viewBox="0 0 ${page.width} ${page.height}"><title>${xmlText(snapshot.title)}</title><defs>${definitions}</defs>${marks.join("")}</svg>`,
  };
}
