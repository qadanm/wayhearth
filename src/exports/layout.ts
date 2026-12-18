import { brandColors } from '../identity.ts';
import { displayDirection, displayLocale, isolateMixedText, localDateLabel } from '../i18n/format.ts';
import type { PublicItem, TripSnapshot } from "../model.ts";
import { exportDate, exportDateTime, exportDetails, exportLabels, itemState, itemTime, itemTitle } from "./copy.ts";
import type { GlyphLine, Typefaces } from "./typeface.ts";
import { shapeLine } from "./typeface.ts";

export const palette = {
  paper: brandColors.paper,
  surface: "#fffefa",
  ink: "#17342a",
  forest: brandColors.evergreen,
  muted: "#365a49",
  line: "#c6d4ca",
  ivory: brandColors.lightInk,
  pale: "#d2e4d7",
  amber: "#754b16",
  blue: "#244b64",
};

type Color = keyof typeof palette;

type Box = { kind: "box"; x: number; y: number; width: number; height: number; color: Color };
type Line = {
  kind: "text";
  x: number;
  y: number;
  width: number;
  size: number;
  color: Color;
  logical: string;
  shape: GlyphLine;
};

type BrandSymbol = { kind: "brand"; x: number; y: number; size: number; color: Color };
export type Page = { width: number; height: number; marks: (Box | Line | BrandSymbol)[] };

type TextStyle = { color: Color; size: number; bold?: boolean };
type Row = { logical: string; style: TextStyle; shape: GlyphLine; height: number };
const titleStyle = { size: 24, color: "ivory", bold: true } as const;
const metaStyle = { size: 12, color: "muted", bold: true } as const;
const itemStyle = { size: 17, color: "ink", bold: true } as const;
const dateStyle = { size: 17, color: "forest", bold: true } as const;

export function layout(snapshot: TripSnapshot, fonts: Typefaces, medium: "page" | "image"): Page[] {
  const image = medium === "image";
  const width = image ? 420 : 552;
  const pageHeight = 762;
  const pad = image ? 22 : 33;
  const inner = width - pad * 2;
  const rtl = displayDirection(snapshot.locale) === "rtl";
  const copy = exportLabels(snapshot.locale);
  const pages: Page[] = [];
  let page: Page;
  let top = 0;

  function measured(text: string, style: TextStyle): GlyphLine {
    return shapeLine(text, fonts, style.size, style.bold === true, rtl);
  }

  function wrap(value: string, style: TextStyle, available: number): Row[] {
    // Keep protected airport codes and clocks together when wrapping.
    const height = style.size * (rtl ? (image ? 1.72 : 1.57) : 1.4);
    const rows: Row[] = [];
    for (const paragraph of value.split(/\r?\n/)) {
      const content = paragraph.trim();
      if (!content) continue;
      const fit = measured(content, style);
      if (fit.width <= available) {
        rows.push({ logical: content, shape: fit, style, height });
        continue;
      }
      let logical = "";
      let shape: GlyphLine | undefined;
      const words = content.match(/\u2066[^\u2069]+\u2069|\S+/g) ?? [];
      function commit() {
        if (shape && logical) rows.push({ logical, shape, style, height });
        logical = "";
        shape = undefined;
      }
      for (const word of words) {
        // A word can immediately follow an isolate internally (e.g. a closing
        // parenthesis); treat excessive unbroken input as breakable.
        const next = logical ? `${logical} ${word}` : word;
        const candidate = measured(next, style);
        if (candidate.width <= available) {
          logical = next;
          shape = candidate;
          continue;
        }
        commit();
        const single = word === next ? candidate : measured(word, style);
        if (single.width <= available) {
          logical = word;
          shape = single;
          continue;
        }
        const graphemes = new Intl.Segmenter(snapshot.locale, { granularity: "grapheme" }).segment(word);
        for (const { segment } of graphemes) {
          const fragment = measured(logical + segment, style);
          if (logical && fragment.width > available) commit();
          logical += segment;
          shape = measured(logical, style);
        }
      }
      commit();
    }
    return rows;
  }

  function box(x: number, y: number, w: number, h: number, color: Color) {
    page.marks.push({ kind: "box", x, y, width: w, height: h, color });
  }

  function drawRow(row: Row, y: number, inset: number) {
    const { shape, logical, style, height } = row;
    page.marks.push({
      kind: "text",
      x: rtl ? width - inset - shape.width : inset,
      y: y + height / 2 + style.size * 0.35,
      width: shape.width,
      size: style.size,
      color: style.color,
      logical,
      shape,
    });
  }

  const rowsHeight = (rows: Row[]) => rows.reduce((sum, row) => sum + row.height, 0);

  function drawRows(rows: Row[], inset: number) {
    for (const row of rows) {
      drawRow(row, top, inset);
      top += row.height;
    }
  }

  function newPage(first: boolean) {
    page = { width, height: pageHeight, marks: [] };
    pages.push(page);
    box(0, 0, width, pageHeight, "paper");
    top = first ? pad : 19;
    if (!first) {
      drawRows(wrap(snapshot.title, dateStyle, inner), pad);
      top += 5;
      box(pad, top, inner, 1, "line");
      top += 16;
      return;
    }

    const startYear = snapshot.startDate.slice(0, 4);
    const endYear = snapshot.endDate.slice(0, 4);
    const start = localDateLabel(snapshot.startDate, snapshot.locale, startYear === endYear ? "long" : "full");
    const end = localDateLabel(snapshot.endDate, snapshot.locale, "full");
    const dateRange = snapshot.startDate === snapshot.endDate ? end : copy.timeRange(start, end);
    const brand = wrap(snapshot.brandName ?? copy.brand, { size: 12, color: "pale", bold: true }, inner - 36);
    const title = wrap(isolateMixedText(snapshot.title, snapshot.locale), titleStyle, inner - 36);
    const dateLabel = wrap(isolateMixedText(snapshot.travelDatesLabel ?? copy.travelDates, snapshot.locale), { color: 'pale', size: 12, bold: true }, inner - 36);
    const date = wrap(dateRange, { color: "ivory", size: 13 }, inner - 36);
    const heroHeight = 45 + rowsHeight(brand) + rowsHeight(title) + rowsHeight(dateLabel) + rowsHeight(date);
    box(pad, top, inner, heroHeight, "forest");
    top += 16;
    const logoSize = 19;
    page.marks.push({ kind: "brand", x: rtl ? width - pad - 18 - logoSize : pad + 18, y: top - 1, size: logoSize, color: "ivory" });
    drawRows(brand, pad + 43);
    top += 4;
    drawRows(title, pad + 18);
    top += 6;
    drawRows(dateLabel, pad + 18);
    drawRows(date, pad + 18);
    top += 25;

    const state = snapshot.live.state === "current" ? copy.liveCurrent
      : snapshot.live.state === "stale" ? copy.liveStale
        : snapshot.live.state === "unavailable" ? copy.liveUnavailable : copy.liveScheduled;
    const updated = exportDateTime(snapshot.updatedAt, snapshot.timeZone, snapshot.locale);
    const check = snapshot.live.lastChecked
      ? `${copy.lastChecked} · ${exportDateTime(snapshot.live.lastChecked, snapshot.timeZone, snapshot.locale)}`
      : "";
    const zone = new Intl.DateTimeFormat(displayLocale(snapshot.locale), {
      timeZone: snapshot.timeZone, timeZoneName: "longGeneric",
    }).formatToParts(new Date(snapshot.updatedAt)).find((part) => part.type === "timeZoneName")?.value ?? snapshot.timeZone;
    const information = [
      `${copy.updated} · ${updated}`,
      state,
      check,
      `${copy.timeZone} · ${isolateMixedText(zone, snapshot.locale)}`,
      copy.localFlights,
    ].filter(Boolean).join("\n");
    drawRows(wrap(information, { size: 11.5, color: "muted" }, inner), pad);
    top += 13;
  }

  function itemRows(item: PublicItem): Row[] {
    const available = inner - 24;
    const details = exportDetails(snapshot, item, "graphic");
    return [
      ...wrap(`${itemTime(snapshot, item)} · ${itemState(snapshot, item)}`, {
        ...metaStyle,
        color: item.kind === "flight" || item.kind === "remote_work" ? "blue"
          : item.calendar.canceled || item.estimate?.state === "uncertain" ? "amber" : "muted",
      }, available),
      ...wrap(itemTitle(snapshot, item), itemStyle, available),
      ...details.flatMap((detail) => wrap(detail, { size: 13, color: "muted" }, available)),
    ];
  }

  function heading(caption: string, followingHeight: number) {
    const rows = wrap(caption, dateStyle, inner);
    const following = followingHeight > pageHeight - 145 ? 85 : followingHeight;
    if (!image && top + rowsHeight(rows) + following + 35 > pageHeight - 39) {
      newPage(false);
    }
    top += 7;
    drawRows(rows, pad);
    box(pad, top + 3, inner, 1, "line");
    top += 9;
  }

  function itemBlock(rows: Row[]) {
    if (!image && rowsHeight(rows) + 16 <= pageHeight - 105 && top + rowsHeight(rows) + 16 > pageHeight - 39) {
      newPage(false);
    }
    while (rows.length) {
      const block: Row[] = [];
      let blockHeight = 0;
      for (const row of rows) {
        if (!image && top + blockHeight + row.height + 16 > pageHeight - 39) break;
        block.push(row);
        blockHeight += row.height;
      }
      if (!block.length) {
        newPage(false);
        continue;
      }
      box(pad, top, inner, blockHeight + 16, "surface");
      top += 7;
      drawRows(block, pad + 12);
      top += 11;
      rows = rows.slice(block.length);
      if (rows.length) newPage(false);
    }
  }

  function agenda(items: PublicItem[]) {
    let currentDate: string | undefined;
    for (const item of items) {
      const rows = itemRows(item);
      if (item.date !== currentDate) {
        currentDate = item.date;
        heading(exportDate(item.date, snapshot.locale), rowsHeight(rows));
      }
      itemBlock(rows);
    }
  }

  newPage(true);
  const itinerary = snapshot.items.filter((item) => item.kind !== "trip" || !item.allDay);
  agenda(itinerary);
  if (!itinerary.length) {
    drawRows(wrap(copy.noSchedule, { size: 14, color: "muted" }, inner), pad);
  }
  if (snapshot.optional.length) {
    top += 9;
    heading(copy.optionalPlans, rowsHeight(itemRows(snapshot.optional[0])) + 39);
    agenda(snapshot.optional);
  }

  if (image) {
    page!.height = Math.ceil(top + pad);
    const background = page!.marks[0];
    if (background.kind === "box") background.height = page!.height;
  } else {
    const count = pages.length;
    for (let index = 0; index < count; index += 1) {
      page = pages[index];
      const [row] = wrap(`\u2066${index + 1} / ${count}\u2069`, { size: 9, color: "muted" }, inner);
      box(pad, pageHeight - 29, inner, 0.6, "line");
      drawRow(row, pageHeight - 23, pad);
    }
  }
  return pages;
}
