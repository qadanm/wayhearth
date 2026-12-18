import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { URL as NodeURL } from "node:url";
import ICAL from "ical.js";
import type { Locale, PublicItem, TripSnapshot } from "../src/model.ts";
import { makeCalendar } from "../src/exports/calendar.ts";
import { layout } from "../src/exports/layout.ts";
import { loadTypefaces } from "../src/exports/typeface.ts";
import { createExportSvg, renderPdf } from "../src/exports/visual.ts";
import { buildLocalePack, translationTemplate } from "../src/i18n/pack-contract.ts";
import { withRenderPack } from "../src/i18n/runtime.ts";

const frenchPack = buildLocalePack({
  schemaVersion: 1, locale: "fr-FR", packId: "test-fr", nativeName: "Français", displayName: "French",
  direction: "ltr", messageFile: "messages.json", messageFormat: "named-placeholders-v1",
  coverage: "complete", reviewStatus: "unreviewed", license: "MIT",
}, translationTemplate("fr-FR"));

const createdAt = "2031-11-18T01:00:00.000Z";
const updatedAt = "2031-11-20T02:00:00.000Z";
const calendar = { createdAt, updatedAt, sequence: 3, canceled: false, transparent: true };

const route: PublicItem = {
  id: "e6eb17a73fc846b188212d094", kind: "flight", title: "Island arrival · QD842",
  description: "Gate A, then meet near the café; use the street entrance.\nBring a bag \\ tag.",
  location: "International terminal",
  date: "2031-11-24", start: "2031-11-24T12:30:00Z", end: "2031-11-24T22:30:00Z",
  allDay: false, confidence: "scheduled", calendar,
  flight: {
    number: "QD842", airline: "Fixture Airways", origin: "AKL", destination: "HNL",
    originCity: "Auckland", destinationCity: "Honolulu",
    departureTimeZone: "Pacific/Auckland", arrivalTimeZone: "Pacific/Honolulu",
    scheduledDeparture: "2031-11-24T12:30:00Z", scheduledArrival: "2031-11-24T22:30:00Z",
    durationMinutes: 600,
  },
};

export function fixture(locale: Locale): TripSnapshot {
  const french = locale === "fr-FR";
  return {
    locale,
    greeting: "",
    title: french ? "Itinéraire de l’île" : "Island itinerary",
    timeZone: "Pacific/Honolulu",
    today: "2031-11-23",
    now: "2031-11-23T14:00:00Z",
    startDate: "2031-11-24",
    endDate: "2031-12-01",
    phase: "before",
    focus: "traveler",
    revision: "synthetic",
    updatedAt,
    live: { lastChecked: updatedAt, state: "stale" },
    items: [
      french ? {
        ...route,
        title: "Arrivée sur l’île · \u2066QD842\u2069",
        location: "Terminal international",
        description: "À l’arrivée, récupérez les bagages. Retrouvez-nous près de la sortie si le vol est retardé.",
      } : route,
      {
        id: "ba406827095d47ecbd4f599a", kind: "availability",
        title: french ? "Journée libre" : "Free all day",
        date: "2031-11-25", start: "2031-11-25", end: "2031-11-26",
        allDay: true, confidence: "confirmed", calendar,
      },
    ],
    optional: [{
      id: "feda75e04915433c94431847", kind: "ground",
      title: french ? "Trajet facultatif" : "Alternate drive",
      date: "2031-11-24", start: "2031-11-25T01:00:00Z", end: null,
      allDay: false, confidence: "proposed", calendar: { ...calendar, canceled: true },
    }],
    optionalDate: "2031-11-24",
    freeDates: ["2031-11-25"],
    weather: [],
    nights: 7,
  };
}

function parsed(feed: string) {
  return new ICAL.Component(ICAL.parse(feed)).getAllSubcomponents("vevent");
}

export async function load(name: string) {
  return Uint8Array.from(await readFile(new NodeURL(`../public/export-fonts/${name}`, import.meta.url))).buffer;
}

function eventTime(item: ICAL.Component, name: string) {
  const value = item.getFirstPropertyValue(name);
  assert.ok(value instanceof ICAL.Time);
  return value;
}

function eventDescription(item: ICAL.Component) {
  const value = item.getFirstPropertyValue("description");
  assert.equal(typeof value, "string");
  return value as string;
}

test("calendar round-trips escaped text and date-line instants through ical.js", () => {
  const feed = makeCalendar(fixture("en"));
  const [flight, day] = parsed(feed);
  assert.equal(eventTime(flight, "dtstart").toJSDate().toISOString(), route.start.replace("Z", ".000Z"));
  assert.equal(eventTime(flight, "dtend").toJSDate().toISOString(), route.end!.replace("Z", ".000Z"));
  assert.match(eventDescription(flight), /November 25.*November 24/s);
  assert.ok(eventDescription(flight).includes(route.description!));
  assert.match(feed, /DESCRIPTION;LANGUAGE=en:/);
  assert.match(feed, /DTSTART;VALUE=DATE:20311125\r\nDTEND;VALUE=DATE:20311126/);
  assert.equal(eventTime(day, "dtend").toString(), "2031-11-26");
  assert.doesNotMatch(feed, /(?:ATTENDEE|ORGANIZER|VALARM|METHOD|Alternate drive)/);
});

test("language feeds share identifiers and fold complete UTF-8 characters into 75-octet lines", () => {
  const english = parsed(makeCalendar(fixture("en")));
  const frenchFeed = withRenderPack(frenchPack, () => makeCalendar(fixture("fr-FR")));
  const french = parsed(frenchFeed);
  assert.ok(frenchFeed.endsWith("\r\n"));
  for (const line of frenchFeed.split("\r\n")) {
    assert.ok(Buffer.byteLength(line) <= 75, line);
  }
  assert.equal(french[0].getFirstPropertyValue("summary"), fixture("fr-FR").items[0].title);
  assert.ok(eventDescription(french[0]).includes(fixture("fr-FR").items[0].description!));
  assert.deepEqual(english.map((item) => item.getFirstPropertyValue("uid")), french.map((item) => item.getFirstPropertyValue("uid")));
  assert.equal(french[0].getFirstPropertyValue("sequence"), 3);
  assert.equal(eventTime(french[0], "dtstamp").toJSDate().toISOString(), updatedAt);
});

test("optional feed omits default events and preserves cancellation identity", () => {
  const snapshot = fixture("en");
  const [event, ...rest] = parsed(makeCalendar(snapshot, { optional: true }));
  assert.equal(rest.length, 0);
  assert.equal(event.getFirstPropertyValue("status"), "CANCELLED");
  assert.equal(event.getFirstPropertyValue("summary"), "Alternate drive");
  assert.equal(event.getFirstPropertyValue("uid"), `${snapshot.optional[0].id}@wayhearth.invalid`);
  assert.equal(event.getFirstProperty("dtend"), null);
});

test("a changed estimate updates the feed timing and preserves the original schedule and UID", () => {
  const snapshot = fixture("en");
  const [before] = parsed(makeCalendar(snapshot));
  const updated = "2031-11-24T20:00:00.000Z";
  snapshot.items[0] = {
    ...snapshot.items[0],
    status: { state: "delayed", freshness: "current", estimatedArrival: "2031-11-24T23:30:00Z" },
    calendar: { ...calendar, updatedAt: updated, sequence: 4 },
  };
  const [after] = parsed(makeCalendar(snapshot));
  assert.equal(after.getFirstPropertyValue("uid"), before.getFirstPropertyValue("uid"));
  assert.equal(after.getFirstPropertyValue("sequence"), 4);
  assert.equal(eventTime(after, "dtstamp").toJSDate().toISOString(), updated);
  assert.equal(eventTime(after, "dtend").toString(), "2031-11-24T23:30:00Z");
  assert.match(eventDescription(after), /12:30/);
  assert.match(eventDescription(after), /Estimated arrival.*1:30/);
});

test("localized visual layout remains within margins and includes only projected rows", async () => {
  const snapshot = fixture("fr-FR");
  snapshot.travelDatesLabel = 'Dates du séjour des hôtes';
  snapshot.items[0].title = "Auckland → Honolulu";
  const fonts = await loadTypefaces(load);
  const [page] = withRenderPack(frenchPack, () => layout(snapshot, fonts, "image"));
  const lines = page.marks.filter((mark) => mark.kind === "text");
  assert.ok(lines.some((line) => /Auckland.*Honolulu.*QD842/.test(line.logical)));
  assert.ok(lines.some((line) => line.logical.includes("novembre")));
  assert.ok(lines.some((line) => line.logical.includes("décembre")));
  assert.ok(lines.some((line) => line.logical === snapshot.travelDatesLabel));
  assert.ok(lines.some((line) => line.logical.includes("Itinerary updated")));
  for (const { x, y, width, shape, logical } of lines) {
    assert.ok(x >= 22 && y > 0 && x + width <= page.width - 21 && y <= page.height, logical);
    assert.ok(shape.glyphs.every((glyph) => !glyph.id.endsWith("-0")), `Missing glyph in ${logical}`);
  }
  const { svg, width, height } = await createExportSvg({ ...snapshot, localePack: frenchPack }, load);
  assert.equal(width, 840);
  assert.ok(height > 700);
  assert.match(svg, /^<svg /);
  assert.doesNotMatch(svg, /<script|<text|\bhttps?:\/\/(?!www\.w3\.org\/)/);
});

test("PDF visual download is a binary paginated document with localized marked text", async () => {
  const snapshot = fixture("en");
  snapshot.items = Array.from({ length: 12 }, (_, i) => ({ ...route, id: `synthetic-${i}` }));
  const pdf = Buffer.from(await renderPdf(snapshot, load));
  const source = pdf.toString("latin1");
  assert.equal(source.slice(0, 8), "%PDF-1.7");
  assert.match(source, /\/Lang \(en\)/);
  assert.match(source, /\/ToUnicode/);
  assert.match(source, /\/FontFile2/);
  assert.match(source, /beginbfchar/);
  assert.match(source, /\/MediaBox \[0 0 552 762\]/);
  assert.match(source, /\/Count [2-9]/);
  assert.doesNotMatch(source, /\/JavaScript|\/Launch|\/OpenAction|<script/);
  assert.equal(source.endsWith("%%EOF\n"), true);
  const stamp = source.match(/startxref\n(\d+)/)![1];
  assert.equal(source.slice(Number(stamp), Number(stamp) + 4), "xref");
});
