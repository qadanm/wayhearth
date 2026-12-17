import { localDate } from "../dates.ts";
import type { Locale, PublicItem, TripSnapshot } from "../model.ts";
import { uiCopy } from "../ui-copy.ts";

import { clockParts, displayDirection, isolateLtr, isolateMixedText, localDateLabel } from "../i18n/format.ts";
import { exportCopy } from "../i18n/export-messages.ts";
import { spokenRoute } from "../i18n/public-terms.ts";

export function exportDate(value: string, locale: Locale, weekday = true): string {
  return localDateLabel(value, locale, weekday ? "day" : "long");
}

function time(value: string, zone: string, locale: Locale): string {
  const { clock, period } = clockParts(value, zone, locale);
  const isolated = displayDirection(locale) === 'rtl' ? isolateLtr(clock) : clock;
  return period ? `${isolated} ${period}` : isolated;
}

export function exportDateTime(value: string, zone: string, locale: Locale): string {
  return `${exportDate(localDate(value, zone), locale, false)} · ${time(value, zone, locale)}`;
}

export function exportLabels(locale: Locale) {
  return { ...uiCopy(locale), ...exportCopy(locale) };
}

export function itemTitle(snapshot: TripSnapshot, item: PublicItem): string {
  const { locale } = snapshot;
  if (!item.flight) return isolateMixedText(item.title, locale);
  const [from, to] = item.title.split(/\s+[→←]\s+/);
  const title = to ? spokenRoute(from, to, locale) : item.title;
  const value = title.includes(item.flight.number) ? title : `${title} · ${item.flight.number}`;
  return isolateMixedText(value, locale);
}

export function itemTime(snapshot: TripSnapshot, item: PublicItem): string {
  const { locale, timeZone } = snapshot;
  const copy = uiCopy(locale);
  if (item.flight) return copy.airportLocal;
  if (item.allDay) return copy.allDay;
  if (!item.end || item.start === item.end) return time(item.start, timeZone, locale);
  const from = time(item.start, timeZone, locale);
  const to = time(item.end, timeZone, locale);
  const endDate = localDate(item.end, timeZone);
  return copy.timeRange(from, endDate === item.date ? to : `${exportDate(endDate, locale, false)} · ${to}`);
}

export function itemState(snapshot: TripSnapshot, item: PublicItem): string {
  const copy = uiCopy(snapshot.locale);
  if (item.calendar.canceled) return copy.cancelled;
  if (item.status && item.status.state !== "scheduled") {
    if (item.status.freshness === "stale") return copy.stale;
    if (item.status.state === "estimated") return copy.estimate;
    return copy[item.status.state];
  }
  return copy[item.confidence];
}

function estimateTime(start: string, end: string | undefined, zone: string, locale: Locale): string {
  const first = exportDateTime(start, zone, locale);
  if (!end || start === end) return first;
  const last = localDate(start, zone) === localDate(end, zone)
    ? time(end, zone, locale)
    : exportDateTime(end, zone, locale);
  return uiCopy(locale).timeRange(first, last);
}

export function exportDetails(snapshot: TripSnapshot, item: PublicItem, mode: "calendar" | "graphic"): string[] {
  const { locale, timeZone } = snapshot;
  const copy = exportLabels(locale);
  const details: string[] = [];
  const add = (label: string, value?: string) => {
    if (value) details.push(`${label} · ${value}`);
  };
  const status = item.status;
  const hasNewTiming = Boolean(status?.estimatedDeparture || status?.estimatedArrival || status?.actualDeparture ||
    status?.actualArrival || status?.actualTouchdown || item.estimate?.start || item.estimate?.arrivalEarliest);
  if (mode === "calendar") {
    details.push(itemState(snapshot, item));
    if (!item.allDay && !item.flight && hasNewTiming) {
      add(copy.original, `${exportDate(item.date, locale, false)} · ${itemTime(snapshot, item)}`);
    }
  }
  if (item.flight) {
    const { flight } = item;
    details.push(flight.airline);
    if (hasNewTiming) details.push(copy.original);
    const terminal = (name?: string) => name ? ` · ${name}` : "";
    add(copy.departure, `${flight.origin} · ${exportDateTime(flight.scheduledDeparture, flight.departureTimeZone, locale)}${terminal(flight.departureTerminal)}`);
    add(copy.arrival, `${flight.destination} · ${exportDateTime(flight.scheduledArrival, flight.arrivalTimeZone, locale)}${terminal(flight.arrivalTerminal)}`);
  }
  if (item.description) details.push(item.description);
  if (mode === "graphic" && item.location) details.push(item.location);
  if (item.note) details.push(item.note);
  if (item.estimate) {
    const estimate = item.estimate;
    if (estimate.start && estimate.state === "estimated") {
      add(item.kind === "pickup" ? copy.pickupRange : copy.eventRange, estimateTime(estimate.start, estimate.end, timeZone, locale));
    }
    if (estimate.arrivalEarliest && estimate.state === "estimated") {
      add(copy.onwardRange, estimateTime(estimate.arrivalEarliest, estimate.arrivalLatest, timeZone, locale));
    }
    if (estimate.text) details.push(estimate.text);
    if (estimate.stale) details.push(copy.stale);
  }
  if (status) {
    const arrivalZone = item.flight?.arrivalTimeZone ?? timeZone;
    const departureZone = item.flight?.departureTimeZone ?? timeZone;
    if (status.estimatedDeparture) add(copy.departureEstimate, exportDateTime(status.estimatedDeparture, departureZone, locale));
    if (status.estimatedArrival) add(copy.arrivalEstimate, exportDateTime(status.estimatedArrival, arrivalZone, locale));
    if (status.previousEstimatedArrival && status.previousEstimatedArrival !== status.estimatedArrival) {
      add(copy.earlierArrival, exportDateTime(status.previousEstimatedArrival, arrivalZone, locale));
    }
    if (status.actualTouchdown && !status.actualArrival) add(copy.touchdown, exportDateTime(status.actualTouchdown, arrivalZone, locale));
    if (status.actualDeparture) add(copy.actualDeparture, exportDateTime(status.actualDeparture, departureZone, locale));
    if (status.actualArrival) add(copy.actualArrival, exportDateTime(status.actualArrival, arrivalZone, locale));
    if (status.text) details.push(status.text);
    if (status.source) add(copy.source, status.source);
    if (status.checkedAt) add(copy.lastChecked, exportDateTime(status.checkedAt, timeZone, locale));
  }
  if (item.connection) {
    const { minutes, state } = item.connection;
    if (state === "tight") details.push(copy.connectionRisk);
    else if (state === "uncertain") details.push(copy.connectionUncertain);
    else if (minutes !== undefined) add(state === "estimated" ? copy.estimatedConnection : copy.scheduledConnection, copy.duration(Math.floor(minutes / 60), minutes % 60));
  }
  return [...new Set(details)].map((detail) => isolateMixedText(detail, locale));
}
