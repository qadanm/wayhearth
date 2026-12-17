import type { PublicItem, TripSnapshot } from "../model.ts";
import { nextDate } from "../dates.ts";
import { isolateMixedText } from "../i18n/format.ts";
import { exportDetails, exportLabels, itemTitle } from "./copy.ts";

const utf8 = new TextEncoder();

function plainText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\x00-\x08\x0B-\x1F\x7F]/g, "")
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/[,;]/g, "\\$&");
}

export function foldContentLine(line: string): string {
  let folded = "";
  let octets = 0;
  for (const character of line) {
    const bytes = utf8.encode(character).length;
    if (octets + bytes > 75) {
      folded += "\r\n ";
      octets = 1;
    }
    folded += character;
    octets += bytes;
  }
  return folded;
}

function instant(value: string): string {
  return new Date(value).toISOString().replace(/[-:]|\.\d{3}/g, "");
}

function calendarDate(value: string): string {
  return value.replaceAll("-", "");
}

function currentTimes(item: PublicItem): [string, string | null] {
  if (item.calendar.canceled) return [item.start, item.end];
  const status = item.status;
  if (status?.state === "confirmed" || item.kind === "arrival") return [status?.actualArrival ?? status?.estimatedArrival ?? item.start, null];
  if (item.kind === "departure") return [status?.actualDeparture ?? status?.estimatedDeparture ?? item.start, null];
  let start = item.start;
  let end = item.end;
  if (item.flight && status) {
    start = status.actualDeparture ?? status.estimatedDeparture ?? start;
    end = status.actualArrival ?? status.estimatedArrival ?? end;
  } else if (item.confidence === "estimate" && item.estimate?.state === "estimated") {
    start = item.estimate.start ?? start;
    end = item.estimate.end ?? end;
  }
  return [start, end && end > start ? end : null];
}

export function makeCalendar(snapshot: TripSnapshot, { optional = false, uidNamespace }: { optional?: boolean; uidNamespace?: string } = {}): string {
  const labels = exportLabels(snapshot.locale);
  const title = optional ? `${snapshot.title} · ${labels.optional}` : snapshot.title;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    uidNamespace ? "PRODID:-//Wayhearth//Itinerary//EN" : "PRODID:-//Wayhearth Trips//Itinerary//EN",
    "CALSCALE:GREGORIAN",
    `NAME;LANGUAGE=${optional ? snapshot.locale : snapshot.textLanguages?.title ?? snapshot.locale}:${plainText(isolateMixedText(title, snapshot.locale))}`,
    `X-WR-CALNAME:${plainText(isolateMixedText(title, snapshot.locale))}`,
  ];

  const items = optional ? snapshot.optional : snapshot.items;
  const itinerary = items.filter((item) => item.kind !== "trip" || !item.allDay);
  // When detailed items exist, the date-range summary belongs in the itinerary
  // header rather than another all-day block on the subscriber's calendar.
  for (const item of itinerary.length ? itinerary : items) {
    const { calendar } = item;
    lines.push(
      "BEGIN:VEVENT",
      `UID:${plainText(item.id)}@${uidNamespace ?? "wayhearth.invalid"}`,
      `DTSTAMP:${instant(calendar.updatedAt)}`,
      `CREATED:${instant(calendar.createdAt)}`,
      `LAST-MODIFIED:${instant(calendar.updatedAt)}`,
      `SEQUENCE:${calendar.sequence}`,
      `SUMMARY;LANGUAGE=${item.textLanguages?.title ?? snapshot.locale}:${plainText(itemTitle(snapshot, item))}`,
      `TRANSP:${calendar.transparent ? "TRANSPARENT" : "OPAQUE"}`,
    );

    if (item.allDay) {
      lines.push(
        `DTSTART;VALUE=DATE:${calendarDate(item.start)}`,
        `DTEND;VALUE=DATE:${calendarDate(item.end ?? nextDate(item.start))}`,
      );
    } else {
      const [start, end] = currentTimes(item);
      lines.push(`DTSTART:${instant(start)}`);
      if (end && end !== start) lines.push(`DTEND:${instant(end)}`);
    }

    if (calendar.canceled) lines.push("STATUS:CANCELLED");
    if (item.location) lines.push(`LOCATION;LANGUAGE=${snapshot.locale}:${plainText(isolateMixedText(item.location, snapshot.locale))}`);
    const description = exportDetails(snapshot, item, "calendar").join("\n");
    if (description) lines.push(`DESCRIPTION;LANGUAGE=${snapshot.locale}:${plainText(description)}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldContentLine).join("\r\n") + "\r\n";
}
