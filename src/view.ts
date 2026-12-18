import { guideCopy } from './stay/guide-copy.ts';
import { interactionCopy, interactionLocale, interactionMessageLocale } from './i18n/trip-interaction.ts';
import { localClockInstant, replyChoices } from './trip-collaboration.ts';
import type { ReplyControl, TripReplyView } from './trip-collaboration.ts';
import type { InstallationConfig } from './installation.ts';
import { brandTitle, escapeHtml, languageSwitch, presentationAttributes } from './presentation.ts';
import { brandHead, brandIcon as icon, brandIdentity, invitationHref, shareScene } from './brand.ts';
import type { IconName } from './brand.ts';
import { localDate, zonedDateTime } from "./dates.ts";
import type { Locale, PublicItem, TripLinks, TripSnapshot } from "./model.ts";
import { uiCopy, type UiCopy } from "./ui-copy.ts";
import { clockParts, displayDirection, localDateLabel as dateLabel, localTimeLabel as timeLabel, mixedRuns } from "./i18n/format.ts";

type Icon = IconName;


export { escapeHtml } from './presentation.ts';

function safeLink(value: string, allowAnchor = false): string {
  return (/^\/(?!\/)/.test(value) || /^https:\/\//i.test(value) || allowAnchor && /^#[a-z0-9-]+$/i.test(value)) ? escapeHtml(value) : "#";
}

function isolated(value: string | number): string {
  const lang = /[A-Za-z]/.test(String(value)) ? ' lang="en"' : "";
  return `<bdi dir="ltr"${lang}>${escapeHtml(value)}</bdi>`;
}

export function inlineText(value: string, locale: Locale, original?: Locale): string {
  if (original && original !== locale) return `<bdi lang="${escapeHtml(original)}" dir="auto">${escapeHtml(value)}</bdi>`;
  if (displayDirection(locale) === 'ltr') return escapeHtml(value);
  return mixedRuns(value).map(({ text, ltr }) => ltr ? isolated(text) : escapeHtml(text)).join("");
}

function dayLabel(date: string, locale: Locale): string {
  return dateLabel(date, locale, "day");
}

function renderTime(instant: string, timeZone: string, locale: Locale): string {
  const { clock, period } = clockParts(instant, timeZone, locale);
  const text = displayDirection(locale) === 'rtl' ? isolated(clock) : escapeHtml(clock);
  const value = period ? `${text} ${escapeHtml(period)}` : text;
  return `<time datetime="${escapeHtml(instant)}">${value}</time>`;
}

function renderDateTime(instant: string, timeZone: string, locale: Locale): string {
  return `${escapeHtml(dateLabel(localDate(instant, timeZone), locale))} · ${renderTime(instant, timeZone, locale)}`;
}

function range(start: string, end: string | null, timeZone: string, locale: Locale): string {
  if (!end || start === end) return renderTime(start, timeZone, locale);
  const startDate = localDate(start, timeZone);
  const endDate = localDate(end, timeZone);
  return startDate === endDate
    ? uiCopy(locale).timeRange(renderTime(start, timeZone, locale), renderTime(end, timeZone, locale))
    : uiCopy(locale).timeRange(renderDateTime(start, timeZone, locale), renderDateTime(end, timeZone, locale));
}

function itemWhen(item: PublicItem, model: TripSnapshot): string {
  const { locale, timeZone } = model;
  if (item.allDay) return uiCopy(locale).allDay;
  if (item.estimate?.state === "uncertain") return uiCopy(locale).uncertain;
  const observed = item.kind === "arrival" ? item.status?.actualArrival ?? item.status?.estimatedArrival
    : item.kind === "departure" ? item.status?.actualDeparture ?? item.status?.estimatedDeparture : undefined;
  const start = item.status?.state === "confirmed" ? item.status.actualArrival ?? item.start : observed ?? item.estimate?.start ?? item.start;
  const end = item.status?.state === "confirmed" ? null : item.estimate?.end ?? item.end;
  return range(start, end, timeZone, locale);
}

function duration(total: number, copy: UiCopy): string {
  return copy.duration(Math.floor(total / 60), total % 60);
}

function itemIcon(kind: PublicItem["kind"]): Icon {
  switch (kind) {
    case "flight":
    case "arrival":
    case "departure":
      return "flight";
    case "ground":
      return "ground";
    case "pickup":
      return "pickup";
    case "remote_work":
      return "work";
    case "pto":
    case "availability":
      return "free";
    default:
      return "clock";
  }
}

function flag(item: PublicItem, copy: UiCopy): string {
  const state = item.estimate?.state === "uncertain" ? "uncertain" : item.status?.state ?? item.confidence;
  const label = state === "estimated" ? copy.estimate : copy[state];
  const stale = item.status?.freshness === "stale" || item.estimate?.stale;
  return `<span class="flag" data-kind="${state}">${label}${stale ? ` · ${copy.stale}` : ""}</span>`;
}

function external(label: string, url: string): string {
  const href = safeLink(url);
  return href === "#" ? "" : `<a class="flight-source" href="${href}" target="_blank" rel="noreferrer noopener">${escapeHtml(label)} ${icon("external")}</a>`;
}

export function interactionText(locale: Locale, key: keyof ReturnType<typeof interactionCopy>): string {
  return `<span lang="${interactionMessageLocale(locale, key)}" dir="auto">${escapeHtml(interactionCopy(locale)[key])}</span>`;
}

export function dateFact(caption: string, value: string): string {
  return `<dl class="date-fact"><dt>${icon('calendar')}<span>${caption}</span></dt><dd>${value}</dd></dl>`;
}

export function tripDateFact(model: TripSnapshot): string {
  const { locale, startDate, endDate } = model;
  const crossYear = startDate.slice(0, 4) !== endDate.slice(0, 4);
  const date = (value: string) => `<time datetime="${value}">${escapeHtml(dateLabel(value, locale, crossYear ? 'full' : 'short'))}</time>`;
  const caption = inlineText(model.travelDatesLabel ?? uiCopy(locale).travelDates, locale, model.textLanguages?.travelDatesLabel);
  return dateFact(caption, startDate === endDate ? date(startDate) : `${date(startDate)} – ${date(endDate)}`);
}

function flightDetails(item: PublicItem, model: TripSnapshot): string {
  const flight = item.flight!;
  const { locale } = model;
  const copy = uiCopy(locale);
  const scheduledMinutes = Date.parse(flight.scheduledArrival) - Date.parse(flight.scheduledDeparture);
  const clockMinutes = Date.parse(`${zonedDateTime(flight.scheduledArrival, flight.arrivalTimeZone)}Z`) - Date.parse(`${zonedDateTime(flight.scheduledDeparture, flight.departureTimeZone)}Z`);
  const dateLine = Math.abs(clockMinutes - scheduledMinutes) >= 18 * 3_600_000;
  const route = `${isolated(flight.origin)}${icon("next", "route-arrow")}${isolated(flight.destination)}`;
  const status = item.status;
  const estimateRows = [
    [copy.departureEstimate, status?.estimatedDeparture, flight.departureTimeZone],
    [copy.arrivalEstimate, status?.estimatedArrival, flight.arrivalTimeZone],
    [copy.actualDeparture, status?.actualDeparture, flight.departureTimeZone],
    [copy.actualArrival, status?.actualArrival, flight.arrivalTimeZone],
  ];
  const connection = item.connection;
  const connectionCopy = connection?.state === "scheduled" ? copy.scheduledConnection : copy.connection;
  const changedArrival = status?.previousEstimatedArrival && status.estimatedArrival
    ? `<p class="flight-context">${copy.arrivalEstimate} · <s>${renderDateTime(status.previousEstimatedArrival, flight.arrivalTimeZone, locale)}</s> → ${renderDateTime(status.estimatedArrival, flight.arrivalTimeZone, locale)}</p>`
    : "";
  return `<details class="flight-card" id="flight-${escapeHtml(item.id)}">
    <summary><span class="flight-route">${route}<span class="sr-only"> · ${copy.openDate}</span></span>${icon("chevron")}</summary>
    <div class="airports">
      ${airport(copy.departure, flight.origin, flight.originCity, flight.scheduledDeparture, flight.departureTimeZone, flight.departureTerminal, locale)}
      ${airport(copy.arrival, flight.destination, flight.destinationCity, flight.scheduledArrival, flight.arrivalTimeZone, flight.arrivalTerminal, locale)}
    </div>
    <p class="flight-context">${copy.original} · ${copy.airportLocal} · ${duration(flight.durationMinutes, copy)}</p>
    ${flight.aircraft ? `<p class="flight-context">${isolated(flight.aircraft)}</p>` : ""}
    ${dateLine ? `<p class="flight-context">${copy.crossDateLine}</p>` : ""}
    ${connection?.minutes !== undefined ? `<p class="flight-context"><strong>${connectionCopy}</strong> · ${duration(connection.minutes, copy)}${connection.totalMinutes !== undefined ? ` · ${copy.totalJourney} ${duration(connection.totalMinutes, copy)}` : ""}</p>` : ""}
    ${connection?.state === "tight" ? `<p class="flight-alert">${copy.connectionRisk}</p>` : ""}
    ${connection?.state === "uncertain" ? `<p class="flight-alert">${copy.connectionUncertain}</p>` : ""}
    ${changedArrival}
    ${estimateRows.some(([, instant]) => !!instant) ? `<dl class="item-facts">${estimateRows.map(([label, instant, zone]) => instant && zone ? `<div><dt>${label}</dt><dd>${renderDateTime(instant, zone, locale)}</dd></div>` : "").join("")}</dl>` : ""}
    ${status?.source ? `<p class="flight-context">${copy.source} · ${inlineText(status.source, locale)}${status.checkedAt ? ` · ${renderDateTime(status.checkedAt, model.timeZone, locale)}` : ""}</p>` : ""}
    ${status?.text ? `<p class="flight-context">${inlineText(status.text, locale)}</p>` : ""}
    ${flight.officialUrl ? external(copy.airStatus, flight.officialUrl) : ""}
  </details>`;
}

function airport(label: string, code: string, city: string, value: string, timeZone: string, terminal: string | undefined, locale: Locale): string {
  return `<div class="airport">
    <h5>${label} · ${isolated(code)}</h5>
    <p><strong>${renderTime(value, timeZone, locale)}</strong></p>
    <p>${escapeHtml(dateLabel(localDate(value, timeZone), locale))}</p>
    <p>${inlineText(city, locale)}</p>
    ${terminal ? `<p>${inlineText(terminal, locale)}</p>` : ""}
  </div>`;
}

function responseControls(item: PublicItem, model: TripSnapshot, reply: ReplyControl) {
  const copy = interactionCopy(model.locale);
  const locale = interactionLocale(model.locale);
  const prior = reply.choice === 'going' ? copy.goingSaved : reply.choice === 'maybe' ? copy.maybeSaved : reply.choice === 'declined' ? copy.declinedSaved : '';
  return `<details class="trip-response" id="reply-${escapeHtml(item.id)}" lang="${escapeHtml(locale)}" data-js-only hidden>
    <summary>${icon('message')}${escapeHtml(reply.needsReply ? copy.replyAgain : prior || copy.reply)}${icon('chevron')}</summary>
    <form data-trip-reply="respond" data-item="${escapeHtml(item.id)}" data-version="${reply.revision}">
      <label>${escapeHtml(copy.yourName)}<input name="name" type="text" maxlength="60" autocomplete="nickname" dir="auto" value="${escapeHtml(reply.name ?? '')}"></label>
      <div class="tool-actions">${replyChoices.map(choice => `<button class="control" type="submit" name="choice" value="${choice}" aria-pressed="${reply.choice === choice}">${escapeHtml(copy[choice])}</button>`).join('')}</div>
      <p class="reply-feedback" role="status"></p>
    </form>
    ${reply.time ? `<details id="proposal-${escapeHtml(item.id)}"><summary>${escapeHtml(copy.suggest)}</summary>
    <form data-trip-reply="suggest" data-item="${escapeHtml(item.id)}" data-version="${reply.revision}">
      <label>${escapeHtml(copy.suggestedStart)}<input name="start" type="datetime-local" value="${reply.time}" required></label>
      <p class="section-note">${escapeHtml(copy.tripTime)} · <bdi>${escapeHtml(model.timeZone)}</bdi></p>
      <button class="control" type="submit">${escapeHtml(copy.send)}</button><p class="reply-feedback" role="status"></p>
    </form></details>` : ''}
  </details>`;
}

function timelineItem(item: PublicItem, model: TripSnapshot, replies?: TripReplyView): string {
  const { locale, timeZone } = model;
  const copy = uiCopy(locale);
  const flight = item.flight;
  const estimate = item.estimate;
  const observed = item.kind === "arrival" ? item.status?.actualArrival ?? item.status?.estimatedArrival
    : item.kind === "departure" ? item.status?.actualDeparture ?? item.status?.estimatedDeparture : undefined;
  return `<li class="timeline-item ${item.kind}" id="item-${escapeHtml(item.id)}" tabindex="-1">
    <span class="item-icon">${icon(itemIcon(item.kind))}</span>
    <div class="item-body">
      <div class="item-heading"><h4>${inlineText(item.title, locale, item.textLanguages?.title)}</h4>${item.contextOnly ? `<span class="item-context">${interactionText(locale, 'tripContext')}</span>` : ''}${flag(item, copy)}</div>
      <div class="item-meta">${flight
        ? `<span>${renderTime(flight.scheduledDeparture, flight.departureTimeZone, locale)} · ${isolated(flight.origin)}</span><span>${icon("next", "route-arrow")}</span><span>${renderTime(flight.scheduledArrival, flight.arrivalTimeZone, locale)} · ${isolated(flight.destination)}</span>`
        : `<span>${itemWhen(item, model)}</span>`}
      </div>
      ${flight ? `<p class="flight-context">${isolated(flight.number)} · ${inlineText(flight.airline, locale)}</p>` : ""}
      ${observed && observed !== item.start ? `<p class="flight-context">${copy.original} · ${renderDateTime(item.start, timeZone, locale)}</p>` : ""}
      ${!flight && item.status?.text ? `<p class="flight-context">${inlineText(item.status.text, locale)}</p>` : ""}
      ${item.location ? `<p class="item-detail">${inlineText(item.location, locale)}</p>` : ""}
      ${item.description ? `<p class="item-detail">${inlineText(item.description, locale, item.textLanguages?.description)}</p>` : ""}
      ${item.note ? `<p class="flight-alert">${inlineText(item.note, locale)}</p>` : ""}
      ${flight ? flightDetails(item, model) : ""}
      ${estimate?.arrivalEarliest && estimate.arrivalLatest ? `<p class="item-detail"><strong>${copy.arrivalEstimate}</strong> · ${range(estimate.arrivalEarliest, estimate.arrivalLatest, timeZone, locale)}</p>` : ""}
      ${estimate ? `<details class="flight-card" id="estimate-${escapeHtml(item.id)}"><summary>${copy.estimateBasis}${icon("chevron")}</summary><p class="item-detail">${inlineText(estimate.text, locale)}</p>${estimate.start && estimate.start !== item.start ? `<p class="item-detail">${copy.original} · ${range(item.start, item.end, timeZone, locale)}</p>` : ""}</details>` : ""}
      ${item.links?.filter(link => link.url !== flight?.officialUrl).map(link => external(link.label, link.url)).join("") ?? ""}
      ${replies?.items[item.id] ? responseControls(item, model, replies.items[item.id]) : ''}
    </div>
  </li>`;
}

function mainItems(model: TripSnapshot): PublicItem[] {
  return model.items.filter(item => item.kind !== "trip" || !item.allDay);
}

export function nextItem(model: TripSnapshot, items = mainItems(model)): PublicItem | undefined {
  if (model.phase === 'after') return undefined;
  const now = Date.parse(model.now);
  const disrupted = items.filter(item => item.status?.state === 'cancelled' || item.status?.state === 'diverted');
  const affectedPickups = new Set(disrupted.map(item => item.relatedPickupId));
  const relevant = items.filter(item => {
    if (item.contextOnly || affectedPickups.has(item.id) || ['pto', 'availability', 'remote_work'].includes(item.kind)) return false;
    if (item.flight && item.relatedPickupId && disrupted.includes(item)) {
      return Date.parse(item.flight.scheduledArrival) >= now;
    }
    if (item.calendar.canceled) return false;
    if (item.status?.state === "confirmed" || item.status?.state === "arrived" || item.status?.state === "cancelled") return false;
    if (item.kind === "reminder" && model.focus !== "overview") return false;
    if (item.flight) return Date.parse(item.status?.actualArrival ?? item.status?.estimatedArrival ?? item.flight.scheduledArrival) >= now;
    if (item.allDay) return item.end ? item.end > model.today : item.date >= model.today;
    if (item.date < model.today) return false;
    if (item.date > model.today || item.estimate?.state === "uncertain") return true;
    const end = item.estimate?.end ?? item.end;
    if (end) return Date.parse(end) >= now;
    const actual = item.kind === "arrival" ? item.status?.actualArrival : item.kind === "departure" ? item.status?.actualDeparture : undefined;
    if (actual) return false;
    const forecast = item.kind === "arrival" ? item.status?.estimatedArrival : item.kind === "departure" ? item.status?.estimatedDeparture : undefined;
    if (forecast) return Date.parse(forecast) + 45 * 60_000 >= now;
    return Date.parse(item.estimate?.start ?? item.start) + 45 * 60_000 >= now;
  });
  // An actionable flight starts at its origin clock; use instants for priority across time zones.
  const queue = relevant.map(item => ({ item, start: Date.parse(item.allDay
    ? localClockInstant(`${item.date}T00:00`, model.timeZone) ?? item.date
    : item.status?.estimatedDeparture ?? item.estimate?.start ?? item.start) }));
  queue.sort((a, b) => a.start - b.start);
  const first = queue[0]?.item;
  if (first?.kind === 'pickup') return relevant.find(item => item.relatedPickupId === first.id) ?? first;
  return first;
}

function nextSummary(item: PublicItem, model: TripSnapshot, showArrival = false): string {
  const { locale } = model;
  const copy = uiCopy(locale);
  const parts = item.date === model.today ? [] : [escapeHtml(dayLabel(item.date, locale))];
  if (item.flight) {
    const { flight, status } = item;
    const isDeparted = status?.state === "departed" || status?.state === "landed";
    const departure = status?.estimatedDeparture ?? flight.scheduledDeparture;
    const isDisrupted = status?.state === "diverted" || status?.state === "cancelled";
    if (showArrival || isDeparted || Date.parse(departure) <= Date.parse(model.now)) {
      const actual = isDisrupted ? undefined : status?.actualArrival;
      const estimated = isDisrupted ? undefined : status?.estimatedArrival;
      const arrival = actual ?? estimated ?? flight.scheduledArrival;
      const label = actual ? copy.actualArrival : estimated ? copy.arrivalEstimate : copy.scheduledArrival;
      const day = localDate(arrival, flight.arrivalTimeZone);
      const date = day === localDate(model.now, flight.arrivalTimeZone) ? "" : `${escapeHtml(dayLabel(day, locale))} · `;
      return [isolated(flight.number), `${label} ${date}${renderTime(arrival, flight.arrivalTimeZone, locale)} ${isolated(flight.destination)}`].join(" · ");
    }
    const day = localDate(departure, flight.departureTimeZone);
    const date = day === localDate(model.now, flight.departureTimeZone) ? "" : `${escapeHtml(dayLabel(day, locale))} · `;
    const label = status?.estimatedDeparture ? copy.departureEstimate : copy.departure;
    return [isolated(flight.number), `${label} ${date}${renderTime(departure, flight.departureTimeZone, locale)} ${isolated(flight.origin)}`].join(' · ');
  } else if (item.estimate?.arrivalEarliest && item.estimate.arrivalLatest) {
    parts.push(`${copy.arrivalEstimate} ${range(item.estimate.arrivalEarliest, item.estimate.arrivalLatest, model.timeZone, locale)}`);
  } else {
    parts.push(itemWhen(item, model));
  }
  return parts.join(" · ");
}

function heroPanel(model: TripSnapshot, item: PublicItem | undefined, dayLink: (day: string) => string, { showDate = true, showArrival = false, showStatus = false, replyAction = '', jumpText = '', focusedLinks = false } = {}): string {
  const { locale } = model;
  const copy = uiCopy(locale);
  const after = model.phase === "after";
  const itemTitle = after ? copy.recap : item?.title ?? copy.noNext;
  const itemDetails = after ? copy.recapDetail : item ? nextSummary(item, model, showArrival) : copy.noNextDetail;
  const follow = item && (item.kind === "milestone" || item.kind === "pickup")
    ? model.items.find(candidate => candidate.date === item.date && candidate.start > item.start && !candidate.calendar.canceled &&
      (item.kind === "pickup" ? !!candidate.estimate?.arrivalEarliest : candidate.kind === "milestone" || candidate.kind === "ground"))
    : undefined;
  const liveLabel = item?.status?.freshness === 'stale' ? copy.liveStale : copy.liveCurrent;
  const pickup = focusedLinks && item?.relatedPickupId && model.items.find(candidate => candidate.id === item.relatedPickupId && candidate.status?.state !== 'confirmed');
  const pickupLink = pickup && (item.status?.state !== 'cancelled' && item.status?.state !== 'diverted') ? pickup : undefined;
  const precise = focusedLinks && item && (item.flight || item.kind === 'pickup');
  const jump = precise ? `#${item.flight ? 'flight' : 'item'}-${item.id}` : item ? dayLink(item.date) : '';
  const jumpLabel = jumpText || (precise ? interactionText(locale, item.flight ? 'flightDetails' : 'pickupDetails') : copy.viewDay);
  const heading = after ? copy.schedule : showArrival ? copy.arrival : pickupLink ? interactionText(locale, item?.recipientFlight ? 'yourFlightAndPickup' : 'flightAndPickup')
    : item && !item.flight && item.date < model.startDate ? guideCopy(locale).beforeTrip : copy.next;
  return `<div class="hero">
      <div class="hero-top"><h2 id="next-label">${heading}</h2>
        ${showDate && !item?.flight && item?.date === model.today ? `<p class="hero-today">${copy.today} · <time datetime="${model.today}">${escapeHtml(dayLabel(model.today, locale))}</time></p>` : ""}</div>
      <div class="hero-main">
        <span class="hero-glyph">${icon(item && !after ? itemIcon(item.kind) : "calendar")}</span>
        <div><p class="hero-title">${inlineText(itemTitle, locale)}</p>
          <p class="hero-detail">${itemDetails}${item && !after && !showArrival ? ` · ${flag(item, copy)}` : ""}</p></div>
      </div>
      ${follow ? `<p class="hero-follow"><strong>${copy.then}</strong> · ${inlineText(follow.title, locale)} · ${follow.estimate?.arrivalEarliest && follow.estimate.arrivalLatest ? range(follow.estimate.arrivalEarliest, follow.estimate.arrivalLatest, model.timeZone, locale) : itemWhen(follow, model)}${follow.confidence === "estimate" ? ` · ${copy.estimate}` : ""}</p>` : ""}
      ${after || !(showStatus || item || replyAction) ? "" : `<div class="hero-status">
        ${showStatus ? `<p>${icon(item?.status?.freshness === 'stale' ? 'clock' : 'signal')}${liveLabel}</p>` : ''}
        ${replyAction || (item ? `<a class="hero-jump" href="${safeLink(jump, true)}">${jumpLabel}${icon("next")}</a>` : "")}
        ${pickupLink && !replyAction ? `<a class="hero-jump" href="#item-${escapeHtml(pickupLink.id)}">${icon('pickup')}${interactionText(locale, 'pickupDetails')}${icon('next')}</a>` : ''}
      </div>`}
    </div>`;
}

function hero(model: TripSnapshot, item: PublicItem | undefined, links: TripLinks, replies?: TripReplyView): string {
  const copy = uiCopy(model.locale);
  const interaction = replies ? interactionCopy(model.locale) : undefined;
  const eligible = replies ? model.items.filter(entry => replies.items[entry.id]) : [];
  const target = eligible.find(entry => replies?.items[entry.id]?.needsReply)
    ?? eligible.find(entry => !replies?.items[entry.id]?.choice) ?? eligible[0];
  const reply = target && replies?.items[target.id];
  const label = reply?.needsReply ? 'replyToUpdatedPlan' : reply?.choice ? 'viewReply' : 'replyToPlan';
  const replyAction = target && interaction ? `<a class="hero-jump hero-reply" href="#reply-${escapeHtml(target.id)}" data-reply-jump data-js-only hidden>${icon("message")}
      <span><span data-reply-jump-label lang="${interactionMessageLocale(model.locale, label)}">${escapeHtml(interaction[label])}</span>${target.id !== item?.id ? `<span class="hero-reply-context">${inlineText(target.title, model.locale, target.textLanguages?.title)}</span>` : ''}</span>${icon("next")}</a>
      ${item ? `<noscript><a class="hero-jump" href="#day-${item.date}">${copy.viewDay}${icon("next")}</a></noscript>` : ''}` : '';
  const showHero = Boolean(item || replyAction || model.phase === 'after');
  return `<section class="next-region${showHero ? '' : ' next-region-empty'}" ${showHero ? 'aria-labelledby="next-label"' : ''} id="next">
    ${showHero ? heroPanel(model, item, day => `#day-${day}`, { replyAction, showStatus: Boolean(item?.status?.source), focusedLinks: true }) : ''}
    <p class="notice" data-network hidden></p>
    <p class="sr-only" role="status" data-global-message></p>
    <input hidden type="hidden" value="${escapeHtml(links.page)}" data-trip-url>
  </section>`;
}

function availability(model: TripSnapshot, items: PublicItem[]): string {
  const { locale } = model;
  const copy = uiCopy(locale);
  const workItems = items.filter(item => item.kind === "remote_work" && !item.contextOnly && !item.calendar.canceled && item.end && item.date !== model.endDate && !items.some(other => !other.contextOnly && !other.calendar.canceled && other.date === item.date && ["flight", "departure"].includes(other.kind)));
  if (!model.freeDates.length && !workItems.length) return "";
  const knownDates = new Set(items.map(item => item.date));
  const freeDates = [...model.freeDates].sort().map(date => {
    const time = `<time datetime="${date}"><span>${escapeHtml(dateLabel(date, locale, 'weekday'))}</span><strong>${escapeHtml(dateLabel(date, locale, 'short'))}</strong></time>`;
    const label = escapeHtml(`${dayLabel(date, locale)} · ${copy.allDayFree}`);
    return `<li>${knownDates.has(date) ? `<a href="#day-${date}" aria-label="${label}">${time}</a>` : `<span>${time}</span>`}</li>`;
  });
  return `<section class="availability" id="availability" aria-labelledby="availability-heading">
    <div class="section-heading"><h2 id="availability-heading">${copy.availability}</h2></div>
    ${freeDates.length ? `<div class="availability-free"><h3>${icon('free')}${copy.freeDays(freeDates.length)}</h3><ul class="free-dates">${freeDates.join('')}</ul></div>` : ''}
    ${workItems.length ? `<div class="work-windows"><h3>${icon('clock')}${copy.evenings}</h3><ul>${workItems.map(item => `<li><a href="#day-${item.date}"><time datetime="${item.date}">${escapeHtml(dateLabel(item.date, locale, 'short'))}</time><span>${inlineText(copy.fromTime(timeLabel(item.end!, model.timeZone, locale)), locale)}</span>${icon('next')}</a></li>`).join('')}</ul></div>` : ''}
  </section>`;
}

function itinerary(model: TripSnapshot, items: PublicItem[], next: PublicItem | undefined, replies?: TripReplyView, overview = false, showCalendar = false): string {
  const copy = uiCopy(model.locale);
  const groups = Map.groupBy(items, item => item.date);
  const dates = [...groups.keys()].sort();
  const showScheduleNote = !overview || items.some(item => item.flight);
  let zone: string | undefined;
  if (overview && !showScheduleNote && items.some(item => !item.allDay)) {
    zone = model.timeZone === 'Etc/UTC' || model.timeZone === 'UTC' ? 'UTC'
      : new Intl.DateTimeFormat(model.locale, { timeZone: model.timeZone, timeZoneName: 'longGeneric' })
        .formatToParts(new Date(model.now)).find(part => part.type === 'timeZoneName')?.value;
  }
  return `<section class="itinerary" id="itinerary" aria-labelledby="itinerary-heading" tabindex="-1">
    <div class="section-heading schedule-header"><h2 id="itinerary-heading">${copy.schedule}</h2>
      ${showCalendar || replies ? `<div class="itinerary-actions">
        ${showCalendar ? `<a href="#calendar-panel">${icon('calendar')}${copy.calendar}</a>` : ''}
        ${replies ? `<button type="button" id="refresh-button" class="tool-button scoped-refresh" data-refresh data-js-only hidden>${icon('refresh')}${copy.refresh}</button>` : ''}
      </div>` : ''}</div>
    ${showScheduleNote ? `<p class="section-note"${replies ? ` lang="${interactionLocale(model.locale)}"` : ''}>${replies ? escapeHtml(interactionCopy(model.locale).sharedScheduleDetail) : copy.scheduleDetail}</p>` : zone ? `<p class="section-note">${copy.localDate} · ${inlineText(zone, model.locale)}</p>` : ''}
    ${dates.length > 1 ? `<details class="date-picker" id="date-picker"><summary>${icon("calendar")}${copy.jump}${icon("chevron")}</summary>
      <ul class="date-list">${dates.map(date => `<li><a href="#day-${date}">${escapeHtml(dateLabel(date, model.locale, "short"))}</a></li>`).join("")}</ul></details>` : ""}
    <div class="days">${dates.map(date => {
      const dayItems = groups.get(date)!;
      const open = model.phase !== "after" && (date === model.today || date === next?.date);
      const highlight = dayItems.find(item => item.id === next?.id) ?? dayItems.find(item => !item.contextOnly && !item.calendar.canceled && item.kind !== 'pto') ?? dayItems[0]!;
      return `<details class="day" id="day-${date}" ${open ? "open" : ""}>
        <summary><div class="day-heading"><h3><time datetime="${date}">${escapeHtml(dayLabel(date, model.locale))}</time></h3>
        <span class="day-highlight">${inlineText(highlight.title, model.locale)}</span></div>${icon("chevron")}</summary>
        <ol class="timeline">${dayItems.map(item => timelineItem(item, model, replies)).join("")}</ol>
      </details>`;
    }).join("")}</div>
    ${dates.length || model.optional.length ? "" : `<p>${copy.noSchedule}</p>`}
  </section>`;
}

function optionalTrip(model: TripSnapshot, installation?: InstallationConfig): string {
  const { locale, optional, optionalDate, timeZone } = model;
  const copy = uiCopy(locale);
  if (!optional.length || !optionalDate) return "";
  const stay = model.items.find(item => item.date === optionalDate && item.kind === "availability");
  const departure = optional.find(item => item.kind === "ground");
  const flight = optional.find(item => item.kind === "flight");
  const returnTrip = optional.findLast(item => item.kind === "ground" && item.id !== departure?.id);
  const returnTime = returnTrip?.estimate?.state === "uncertain" ? null : returnTrip?.estimate?.arrivalLatest ?? returnTrip?.end;
  const flightTime = flight?.flight ? flight.status?.actualArrival ?? flight.status?.estimatedArrival ?? flight.flight.scheduledArrival : null;
  return `<section class="optional" id="optional" aria-labelledby="optional-heading">
    <div class="section-heading"><h2 id="optional-heading">${(installation ? copy.alternateHeading : copy.optionalHeading)}</h2><time datetime="${optionalDate}">${escapeHtml(dateLabel(optionalDate, locale))}</time></div>
    <div class="optional-choices">
      <article class="choice"><h3>${(installation ? copy.alternateGo : copy.optionalGo)}</h3>
        ${departure ? `<p>${copy.leaveTime} · ${renderTime(departure.start, timeZone, locale)}</p>` : ""}
        ${flightTime && flight?.flight ? `<p>${copy.arrival} · ${renderTime(flightTime, flight.flight.arrivalTimeZone, locale)}</p>` : ""}
        ${returnTrip ? `<p>${copy.returnTrip} · ${itemWhen(returnTrip, model)}</p>` : ""}
        <details class="flight-card" id="optional-schedule">
          <summary>${(installation ? copy.alternateSchedule : copy.optionalSchedule)}${icon("chevron")}</summary>
          <ol class="timeline">${optional.map(item => timelineItem(item, model)).join("")}</ol>
        </details>
      </article>
      <article class="choice"><h3>${copy.optionalStay}</h3>
        <p>${inlineText(stay?.description ?? (installation ? copy.alternateStayDetail : copy.optionalStayDetail), locale)}</p>
        ${returnTime ? `<p class="item-detail">${copy.meetAfter} ${renderTime(returnTime, timeZone, locale)}.</p>` : ""}
      </article>
    </div>
  </section>`;
}

function conditions(model: TripSnapshot, links: TripLinks, scoped = false): string {
  const { locale, live, weather, timeZone } = model;
  const copy = uiCopy(locale);
  return `<section class="conditions" id="conditions" aria-labelledby="conditions-title">
    <div class="section-heading"><h2 id="conditions-title">${copy.updates}</h2></div>
    <div class="source-state">
      <p>${model.phase === "after" ? copy.afterDetail : live.state === "stale" ? copy.staleDetail : live.state === "current" ? copy.updatesDetail : copy.liveDetail}</p>
      <dl><dt>${copy.lastChecked}</dt><dd>${live.lastChecked ? renderDateTime(live.lastChecked, timeZone, locale) : copy.noSuccessfulCheck}</dd></dl>
      ${scoped ? '' : `<div class="refresh-area"><a class="control" id="refresh-button" href="${safeLink(languageUrl(links.page, locale))}" data-refresh>${copy.refresh}</a></div>`}
    </div>
    ${weather.length ? `<div class="forecast"><h3>${copy.forecast}</h3><ul class="forecast-list">${weather.map(entry => {
      const period = entry.periods.find(candidate => Date.parse(candidate.end) >= Date.parse(model.now)) ?? entry.periods.at(-1);
      return `<li><strong>${inlineText(entry.city, locale)} · ${isolated(entry.airportCode)}</strong>
        ${period ? `<p>${renderDateTime(period.start, timeZone, locale)} · ${isolated(`${period.temperature}°${period.unit}`)}${period.precipitationProbability !== undefined ? ` · ${copy.precipitation} ${isolated(`${period.precipitationProbability}%`)}` : ""}</p>` : ""}
        <p class="flight-context">${copy.lastChecked} · ${renderDateTime(entry.checkedAt, timeZone, locale)}</p>
        ${external(copy.forecastSource, entry.forecastUrl)}
      </li>`;
    }).join("")}</ul></div>` : ""}
  </section>`;
}

function copyControl(id: string, url: string, label: string, copy: UiCopy): string {
  return `<button type="button" class="tool-button" data-copy-control data-url="${safeLink(url)}" data-output="${id}" data-js-only hidden>${label}</button>
    <div id="${id}" class="manual-area" hidden><label for="${id}-value">${copy.copyFallback}</label><input id="${id}-value" type="url" readonly dir="ltr" spellcheck="false" autocomplete="off"></div>`;
}

function tools(model: TripSnapshot, links: TripLinks, installation?: InstallationConfig, hasPlans = true): string {
  const copy = uiCopy(model.locale);
  const shareUrl = invitationHref(links.stayPage ? 'guest' : 'trips', links.stayPage ?? links.pickupPage ?? links.page, model.locale);
  const guide = guideCopy(model.locale);
  return `<section class="trip-tools" aria-label="${copy.tripActions}">
    ${hasPlans ? `<details class="tool-panel" id="calendar-panel">
      <summary><h3>${copy.calendar}</h3>${icon("chevron")}</summary>
      <div class="tool-content">
        <div class="tool-group">
          <h4>${copy.calendarSubscribe}</h4>
          <p>${copy.calendarSubscribeDetail}</p>
          <div class="tool-actions">
            <a class="control" href="${safeLink(links.calendar)}" data-webcal>${escapeHtml(guide.subscribeUpdates)}</a>
            ${copyControl("calendar-link", links.calendar, copy.calendarCopy, copy)}
          </div>
          <p>${copy.calendarPaste}</p>
        </div>
        <div class="tool-group"><div class="tool-actions"><a class="control" href="${safeLink(links.calendarDownload)}">${escapeHtml(guide.importOnce)}</a></div><p>${copy.calendarDownloadDetail}</p></div>
        ${links.optionalCalendar && links.optionalCalendarDownload ? `<div class="tool-group">
          <h4>${installation ? copy.alternateCalendar : copy.calendarOptional}</h4><p>${installation ? copy.alternateCalendarDetail : copy.calendarOptionalDetail}</p>
          <div class="tool-actions">
            <a class="control" href="${safeLink(links.optionalCalendar)}" data-webcal>${escapeHtml(guide.subscribeUpdates)}</a>
            ${copyControl("optional-calendar-link", links.optionalCalendar, copy.calendarCopy, copy)}
            <a class="control" href="${safeLink(links.optionalCalendarDownload)}">${installation ? copy.alternateDownload : copy.calendarOptionalDownload}</a>
          </div>
        </div>` : ""}
        <p class="tool-feedback" role="status" data-tool-feedback></p>
      </div>
    </details>` : ''}
    <details class="tool-panel" id="share-panel">
      <summary><h3>${copy.shareTitle}</h3>${icon("chevron")}</summary>
      <div class="tool-content">
        <p>${copy.shareDetail}</p>
        <div class="tool-actions">
          <button type="button" class="tool-button" data-share-link data-invitation-url="${safeLink(shareUrl)}" hidden>${copy.shareNative}</button>
          ${copyControl("share-link", shareUrl, copy.copyLink, copy)}
          <noscript><p>${copy.shareManual}</p></noscript>
        </div>
        <p class="tool-feedback" role="status" data-tool-feedback></p>
      </div>
    </details>
    ${hasPlans ? `<details class="tool-panel" id="download-panel">
      <summary><h3>${copy.downloads}</h3>${icon("chevron")}</summary>
      <div class="tool-content">
        <div class="tool-actions">
          <a class="control" href="${safeLink(links.pdf)}" data-download="pdf">${icon("download")}${copy.downloadPDF}</a>
          <a class="control" href="${safeLink(links.png)}" data-download="png">${icon("download")}${copy.downloadPNG}</a>
        </div>
        <p class="tool-feedback" role="status" data-download-feedback></p>
        <div class="tool-group" data-file-actions hidden>
          <h4>${copy.prepareFile}</h4>
          <div class="tool-actions">
            <button type="button" class="tool-button" data-prepare-file="pdf" data-url="${safeLink(links.pdf)}">${copy.sharePDF}</button>
            <button type="button" class="tool-button" data-prepare-file="png" data-url="${safeLink(links.png)}">${copy.sharePNG}</button>
            <button type="button" class="tool-button" data-share-file hidden>${copy.shareFile}</button>
          </div>
          <p class="tool-feedback" role="status" data-tool-feedback></p>
        </div>
      </div>
    </details>` : ''}
  </section>`;
}

function languageUrl(page: string, locale: Locale): string {
  return `${page.split(/[?#]/)[0]}?lang=${locale}`;
}

function header(locale: Locale, page: string, available: boolean, installation?: InstallationConfig): string {
  const copy = uiCopy(locale);
  const title = brandTitle(locale, 'trips', installation);
  return `${available ? `<a class="skip" href="#itinerary">${copy.skip}</a>` : ""}
    <header class="site-header" id="top">
      <div class="frame header-inner">
        <div class="wordmark">${brandIdentity(title, inlineText(title, locale), installation)}</div>
        ${languageSwitch({ locale, label: copy.language, href: (selected) => languageUrl(page, selected), control: 'language', installation })}
      </div>
    </header>`;
}

const feedbackKeys = [
  "offline", "refreshFailed", "refreshing", "refreshed", "changed", "copyReady", "copyFallback",
  "filePending", "fileReady", "fileSaved", "fileFailed", "fileUnsupported", "shareFile", "preparation",
] as const;

function documentPage(locale: Locale, page: string, attributes: string, body: string, available: boolean, origin?: string, installation?: InstallationConfig, replies?: TripReplyView): string {
  const copy = uiCopy(locale);
  const feedback = feedbackKeys.map(key => `<span data-copy-key="${key}">${escapeHtml(copy[key])}</span>`).join("");
  return `<!doctype html>
<html lang="${locale}" dir="${displayDirection(locale)}"${presentationAttributes(installation)}>
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#f7f5ee" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#141d18" media="(prefers-color-scheme: dark)">
  ${brandHead(locale, origin, 'trips', installation)}
  <title>${escapeHtml(brandTitle(locale, 'trips', installation))}</title>

  <link rel="stylesheet" href="/ui/style.css">
  ${replies ? '<link rel="stylesheet" href="/ui/interaction.css">' : ''}
  <script type="module" src="/ui/app.js"></script>
</head>
<body>
  <div id="trip-shell" ${attributes}>
    ${header(locale, page, available, installation)}
    ${body}
    ${available ? `<footer class="site-footer"><div class="frame footer-inner"><span>${inlineText(brandTitle(locale, 'trips', installation), locale)}</span><a href="#top">${copy.backTop}</a></div></footer>` : ""}
    <div hidden>${feedback}${replies ? Object.entries(interactionCopy(locale)).map(([key, value]) => `<span data-interaction-copy="${key}" lang="${interactionMessageLocale(locale, key as keyof ReturnType<typeof interactionCopy>)}">${escapeHtml(value)}</span>`).join('') : ''}</div>
  </div>
</body>
</html>`;
}

export function renderTripAgenda(model: TripSnapshot, installation?: InstallationConfig, showAvailability = true): string {
  const items = mainItems(model);
  return `${showAvailability ? availability(model, items) : ""}${optionalTrip(model, installation)}${itinerary(model, items, model.phase === "after" ? undefined : nextItem(model, items))}`;
}

export function renderTripNext(model: TripSnapshot, plan: string): string {
  const next = nextItem(model, mainItems(model));
  if (!next) return "";
  return `<section class="next-region" aria-labelledby="next-label">${heroPanel(model, next, day => `${plan}#day-${day}`, { showDate: false })}</section>`;
}

export function renderTripArrival(model: TripSnapshot, plan: string, arrivalDate: string): string {
  const arrival = model.items.flatMap(item => item.flight && !item.contextOnly && localDate(item.flight.scheduledArrival, model.timeZone) === arrivalDate
    ? [{ item, time: Date.parse(item.flight.scheduledArrival) }]
    : []).sort((a, b) => b.time - a.time)[0]?.item;
  if (!arrival) return "";
  return `<section class="next-region" aria-labelledby="next-label">${heroPanel(model, arrival, day => `${plan}#day-${day}`, { showDate: false, showArrival: true, jumpText: escapeHtml(guideCopy(model.locale).arrivalPickup) })}</section>`;
}

function tripOverview(model: TripSnapshot, items: PublicItem[], next: PublicItem | undefined, links: TripLinks, installation?: InstallationConfig) {
  const { locale } = model;
  const copy = uiCopy(locale);
  const timeTogether = availability(model, items);
  const optional = optionalTrip(model, installation);
  const hasPlans = Boolean(items.length || optional);
  return `<div class="overview-content">
    <p class="notice" data-network hidden></p><p class="sr-only" role="status" data-global-message></p>
    ${next ? `<a class="overview-next" href="#day-${next.date}">
      <span><span class="overview-next-label">${copy.next}</span>
      <strong>${inlineText(next.title, locale, next.textLanguages?.title)}</strong>
      <span class="overview-next-date">${next.date === model.today ? `${copy.today} · ` : ''}${nextSummary(next, model)}</span></span>
      ${icon('next')}</a>` : ''}
    <div class="layout"><div class="primary">
      ${timeTogether}
      ${itinerary(model, items, next, undefined, true, hasPlans)}
      ${optional}
    </div><div class="secondary">
      ${model.weather.length || [...items, ...model.optional].some(item => item.flight) ? conditions(model, links) : ''}
      ${tools(model, links, installation, hasPlans)}
    </div></div>
  </div>`;
}

function renderPickup(model: TripSnapshot, pickup: PublicItem, flight: PublicItem, links: TripLinks, origin?: string, installation?: InstallationConfig) {
  const { locale, timeZone } = model;
  const copy = uiCopy(locale);
  const inbound = flight.flight!;
  const observation = flight.status;
  const disrupted = observation?.state === 'cancelled' || observation?.state === 'diverted';
  const usable = !disrupted && observation?.freshness !== 'stale';
  const reported = usable ? observation?.actualArrival : undefined;
  const estimated = usable ? observation?.estimatedArrival : undefined;
  const arrival = reported ?? estimated ?? inbound.scheduledArrival;
  const arrivalLabel = reported ? copy.actualArrival : estimated ? copy.arrivalEstimate : copy.scheduledArrival;
  const zoneName = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'longGeneric' })
    .formatToParts(new Date(model.now)).find(part => part.type === 'timeZoneName')?.value ?? timeZone;
  const timeChangedDay = localDate(arrival, inbound.arrivalTimeZone) !== pickup.date;
  const pickupTiming = pickup.calendar.canceled || disrupted && pickup.status?.state !== 'confirmed' ? copy.uncertain : itemWhen(pickup, model);
  const planLink = links.fullPlan ? `<a class="pickup-trip-link control" href="${safeLink(languageUrl(links.fullPlan, locale))}" lang="${interactionMessageLocale(locale, 'linkedTripPlan')}">${icon('calendar')}<span>${escapeHtml(interactionCopy(locale).linkedTripPlan)}</span>${icon('next')}</a>` : '';
  const arrivalDay = model.today === pickup.date || model.today === localDate(arrival, inbound.arrivalTimeZone);
  const planFirst = !arrivalDay || pickup.status?.state === 'confirmed';
  const body = `<main class="frame pickup-page" id="itinerary" tabindex="-1">
    <div class="shared-cover pickup-cover">${shareScene('trips', 'shared-cover-scene', installation)}<div class="shared-cover-copy">
      <h1>${inlineText(model.title, locale, model.textLanguages?.title)}</h1>
      ${dateFact(interactionText(locale, 'pickupDate'), `<time datetime="${pickup.date}">${escapeHtml(dayLabel(pickup.date, locale))}</time> · ${inlineText(zoneName, locale)}`)}
    </div></div>
    ${planFirst ? planLink : ''}
    <section class="pickup-plan" aria-labelledby="pickup-title">
      <h2 id="pickup-title">${inlineText(pickup.title, locale, pickup.textLanguages?.title)}</h2>
      ${pickup.location ? `<p class="pickup-location">${icon('pickup')}${inlineText(pickup.location, locale)}</p>` : ''}
      ${pickup.description ? `<p class="pickup-instructions">${inlineText(pickup.description, locale, pickup.textLanguages?.description)}</p>` : ''}
      <p class="pickup-time">${icon('clock')}<span>${pickupTiming}</span>${flag(pickup, copy)}</p>
      ${pickup.links?.length ? `<div class="pickup-links">${pickup.links.map(link => external(link.label, link.url)).join('')}</div>` : ''}
    </section>
    ${planFirst ? '' : planLink}
    <section class="pickup-flight" aria-labelledby="pickup-flight-title">
      <div><h2 id="pickup-flight-title">${icon('flight')}${arrivalLabel}</h2>
        <p>${timeChangedDay ? renderDateTime(arrival, inbound.arrivalTimeZone, locale) : renderTime(arrival, inbound.arrivalTimeZone, locale)} · ${isolated(inbound.number)}</p>
      </div>
      ${observation?.state !== 'scheduled' || model.live.state === 'unavailable' ? `<p class="pickup-flight-status">
        ${observation?.state !== 'scheduled' ? flag(flight, copy) : ''}${model.live.state === 'unavailable' ? `<span>${copy.liveUnavailable}</span>` : ''}</p>` : ''}
      <div class="pickup-links">
        ${inbound.officialUrl ? external(copy.airStatus, inbound.officialUrl) : ''}
        <button type="button" id="refresh-button" class="tool-button" data-refresh data-js-only hidden>${icon('refresh')}${copy.refresh}</button>
      </div>
      <p class="notice" data-network hidden></p><p class="sr-only" role="status" data-global-message></p>
    </section>
    ${tools(model, links, installation)}
  </main>`;
  return documentPage(locale, links.page, `data-revision="${escapeHtml(model.revision)}" data-today="${model.today}" data-next="${escapeHtml(pickup.id)}" data-checked="${escapeHtml(model.live.lastChecked ?? '')}" data-live="${model.live.state}" data-snapshot="${safeLink(links.snapshot)}" data-available="true" data-watch-trip${links.fullPlan ? ' data-full-plan="true"' : ''}`, body, true, origin, installation);
}

export function renderTrip(model: TripSnapshot, links: TripLinks, origin?: string, installation?: InstallationConfig, replies?: TripReplyView): string {
  const copy = uiCopy(model.locale);
  const items = replies ? model.items : mainItems(model);
  const pickup = model.focus === 'pickup' && items.length === 2 && !model.optional.length && items.find(item => item.kind === 'pickup');
  const inbound = pickup && items.find(item => item.flight);
  if (pickup && inbound && !links.pickupPage) return renderPickup(model, pickup, inbound, links, origin, installation);
  const overview = model.focus === 'availability' && !links.stayPage && !replies;
  const next = nextItem(model, items);
  const art = shareScene('trips', 'shared-cover-scene', installation);
  const body = `<main class="frame main-content${overview ? ' trip-overview' : ''}">
    ${links.stayPage ? `<a class="control" href="${safeLink(languageUrl(`${links.stayPage}/plan`, model.locale))}">${copy.backToStay}</a>` : ""}
    ${links.pickupPage ? `<a class="control linked-pickup-return" href="${safeLink(languageUrl(links.pickupPage, model.locale))}">${icon('pickup')}${escapeHtml(guideCopy(model.locale).arrivalPickup)}</a>` : ''}
    <div class="trip-heading shared-cover${replies ? ' shared-cover-stop' : ''}" id="trip-heading">${art}<div class="shared-cover-copy">
      <h1>${inlineText(model.title, model.locale, model.textLanguages?.title)}</h1>
      ${tripDateFact(model)}
      ${model.greeting && !overview ? `<p class="recipient">${inlineText(model.greeting, model.locale, model.textLanguages?.greeting)}</p>` : ""}
    </div></div>
    ${overview ? tripOverview(model, items, next, links, installation) : `<div class="layout">
      <div class="primary">
        ${hero(model, next, links, replies)}
        ${availability(model, items)}
        ${itinerary(model, items, next, replies, false, Boolean(items.length || model.optional.length))}
        ${optionalTrip(model, installation)}
      </div>
      <div class="secondary">${!replies || model.weather.length || items.some(item => item.flight) ? conditions(model, links, Boolean(replies)) : ''}${tools(model, links, installation)}</div>
    </div>`}
  </main>`;
  return documentPage(model.locale, links.page, `data-revision="${escapeHtml(model.revision)}" data-today="${model.today}" data-next="${escapeHtml(next?.id ?? "")}" data-checked="${escapeHtml(model.live.lastChecked ?? "")}" data-live="${model.live.state}" data-snapshot="${safeLink(links.snapshot)}" data-available="true"${links.pickupPage ? ' data-watch-trip' : ''}${replies ? ` data-reply-api="${safeLink(links.page + '/api/reply?lang=' + model.locale)}" data-reply-proof="${replies.proof}" data-response-revision="${escapeHtml(JSON.stringify(Object.values(replies.items).map(reply => [reply.revision, reply.choice ?? '', reply.needsReply ?? false])))}"` : ''}`, body, true, origin, installation, replies);
}

export function renderUnavailable(locale: Locale, page = "/", origin?: string, installation?: InstallationConfig): string {
  const copy = uiCopy(locale);
  return documentPage(locale, page, 'data-available="false"', `<main class="frame" id="itinerary">
    <section class="unavailable"><span class="mark">${icon("calendar")}</span>
      <h1>${copy.unavailable}</h1><p>${escapeHtml(guideCopy(locale).askForLink)}</p>
      <a class="control" href="${safeLink(languageUrl(page, locale))}" data-retry>${copy.retry}</a>
    </section>
  </main>`, false, origin, installation);
}
