import { guideCopy } from '../src/stay/guide-copy.ts';
import { brandIcon as icon } from '../src/brand.ts';
import { localDate, nextDate } from '../src/dates.ts';
import { resolveContent } from '../src/i18n/content.ts';
import { localDateLabel, localTimeLabel } from '../src/i18n/format.ts';
import { packPresentation } from '../src/i18n/runtime.ts';
import { interactionCopy, interactionLocale, interactionMessageLocale } from '../src/i18n/trip-interaction.ts';
import type { Localized, Seed, SeedEvent, SeedFlight } from '../src/model.ts';
import type { TripStop } from '../src/store.ts';
import { localClockValue } from '../src/trip-collaboration.ts';
import { escapeHtml as e, inlineText } from '../src/view.ts';
import { uiCopy } from '../src/ui-copy.ts';
import { ownerMessages } from './owner-copy.ts';
import type { Fields, LinkReference } from './owner-records.ts';
import { translationField } from './owner-records.ts';
import { form, hidden, shell } from './owner-view.ts';
import type { OwnerView } from './owner-view.ts';
import { canEditTime, stopVersion } from './owner-trip.ts';
import type { TripEdit, currentOwnerInbox } from './owner-trip.ts';

type Inbox = Awaited<ReturnType<typeof currentOwnerInbox>>;

export const workbenchPath = (id: string) => '/owner/trip?kind=trip&id=' + encodeURIComponent(id);

function tripBack(view: OwnerView, trip: Seed, section: 'stops' | 'plan' | 'inbox') {
  return `<a class="owner-back" lang="${interactionMessageLocale(view.locale, 'backToTrip')}" href="${e(workbenchPath(trip.trip.id))}#${section}">${e(interactionCopy(view.locale).backToTrip)}</a>`;
}

function submit(label: string, action: string, primary = false) {
  return `<button class="control${primary ? ' owner-primary' : ''}" type="submit" name="action" value="${action}">${e(label)}</button>`;
}
function editPath(id: string, item?: string) {
  return '/owner/timing?kind=trip&id=' + encodeURIComponent(id) + (item ? '&item=' + encodeURIComponent(item) : '');
}
function copyValue(view: OwnerView, content: Localized, fallback = '') {
  const picked = resolveContent(content, view.locale, view.fallbackLocale);
  return inlineText(picked?.text ?? fallback, view.locale, picked?.locale);
}
function when(view: OwnerView, trip: Seed, instant: string, allDay = false) {
  const zone = trip.trip.timeZone;
  const day = allDay ? instant : localDate(instant, zone);
  return e(localDateLabel(day, view.locale)) + (allDay ? '' : ' · ' + e(localTimeLabel(instant, zone, view.locale)));
}
function flightRoute(flight: SeedFlight) {
  return `<bdi>${e(flight.flightNumber)} · ${e(flight.origin)} → ${e(flight.destination)}</bdi>`;
}
function flightTimes(view: OwnerView, flight: SeedFlight) {
  const { locale } = view;
  const copy = uiCopy(locale);
  const time = (instant: string, zone: string, code: string) => `<time datetime="${e(instant)}">${e(localDateLabel(localDate(instant, zone), locale))} · ${e(localTimeLabel(instant, zone, locale))}</time> <bdi>${e(code)}</bdi>`;
  return `<span>${e(copy.departure)} · ${time(flight.scheduledDeparture, flight.departureTimeZone, flight.origin)}</span>
    <span>${e(copy.scheduledArrival)} · ${time(flight.scheduledArrival, flight.arrivalTimeZone, flight.destination)}</span>`;
}
function localizedInputs(view: OwnerView, field: string, title: string, initial: Localized = {}) {
  return `<fieldset class="owner-fields"><legend>${e(title)}</legend>${view.enabledLocales.map(locale => {
    const { direction, nativeName } = packPresentation(locale);
    return `<label><span lang="${e(locale)}">${e(nativeName)}</span><input type="text" name="${e(translationField(field, locale))}"
      dir="${direction}" lang="${e(locale)}" maxlength="100" value="${e(initial[locale] ?? '')}"${!view.fallbackLocale || locale === view.fallbackLocale ? ' required' : ''}></label>`;
  }).join('')}</fieldset>`;
}
function planDetailsInput(view: OwnerView, input: Fields, previous?: SeedEvent) {
  if (input.proposal || previous && previous.kind !== 'trip') return '';
  const label = e(guideCopy(view.locale).planDetails);
  return `<fieldset class="owner-fields plan-details-fields"><legend>${label}</legend>${view.enabledLocales.map(locale => {
    const { direction, nativeName } = packPresentation(locale);
    const field = translationField('planDetails', locale);
    return `<label><span class="${view.enabledLocales.length === 1 ? 'sr-only' : ''}" lang="${e(locale)}">${view.enabledLocales.length === 1 ? label : e(nativeName)}</span><textarea name="${e(field)}" lang="${e(locale)}" dir="${direction}" maxlength="2000" rows="3">${e(input[field] ?? previous?.description?.[locale] ?? '')}</textarea></label>`;
  }).join('')}</fieldset>`;
}
function context(trip: Seed, revision: string) {
  return hidden('kind', 'trip') + hidden('id', trip.trip.id) + hidden('version', revision);
}
function audienceLabel(view: OwnerView, role: string) {
  if (role === 'friends') return interactionCopy(view.locale).friends;
  const key = { mom: 'pickup', sister: 'family', friends: 'observer', traveler: 'traveler', self: 'organizerView' }[role] as
    'pickup' | 'family' | 'observer' | 'traveler' | 'organizerView' | undefined;
  return key ? ownerMessages(view.locale)[key] : role;
}
function sharedLinks(view: OwnerView, csrf: string, stops: TripStop[], links: LinkReference[]) {
  if (!links.length) return '';
  return `<ul class="owner-list">${links.map(link => {
    const stop = stops.find(item => item.id === link.stopId);
    return `<li><div><strong>${stop ? copyValue(view, stop.title) : e(uiCopy(view.locale).schedule)}</strong>
      <p class="owner-subtitle">${e(audienceLabel(view, link.role ?? ''))} · ${view.copy.expires} <bdi>${e(link.expires.slice(0,10))}</bdi>
      ${link.revoked ? ' · ' + view.copy.inactive : ''}</p></div>
      ${link.revoked ? '' : form(csrf, hidden('kind','trip') + hidden('reference', link.reference) + submit(view.copy.revoke,'confirm-revoke'))}</li>`;
  }).join('')}</ul>`;
}

export function workbench(view: OwnerView, csrf: string, trip: Seed, stops: TripStop[], inbox: Inbox, links: LinkReference[], now: Date, feedback?: string) {
  const copy = interactionCopy(view.locale);
  const id = trip.trip.id;
  const zone = trip.trip.timeZone;
  const day = localDate(now, zone);
  const entries = [
    ...trip.events.filter(event => !(event.allDay && event.kind === 'trip' && event.calendarSemantics === 'transparent'))
      .map(event => ({ event, start: event.start, day: event.allDay ? event.start : localDate(event.start, zone) })),
    ...trip.flights.map(flight => ({ flight, start: flight.scheduledDeparture, day: flight.departureLocalDate })),
  ].sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
  const next = entries.find(entry => {
    if ('flight' in entry) return !entry.flight.optionalFor?.length && Date.parse(entry.flight.scheduledArrival) > +now;
    const { event } = entry;
    return !event.canceled && !event.optionalFor?.length && event.confidence !== 'proposed' &&
      (event.allDay ? (event.end ?? nextDate(event.start)) > day : Date.parse(event.end ?? event.start) > +now);
  });
  const groups = Map.groupBy(entries, entry => entry.day);
  const allItems = new Map([...trip.events, ...trip.flights].map(entry => [entry.id, entry]));
  const stopRows = stops.map(stop => {
    const roles = new Set(stop.itemIds.flatMap(item => allItems.get(item)?.visibility ?? []));
    const options = trip.audiences.filter(({ id: role }) => roles.has(role)).map(({ id: role }) =>
      `<option value="${e(role)}"${role === 'friends' ? ' selected' : ''}>${e(audienceLabel(view, role))}</option>`).join('');
    return `<li><div><strong>${copyValue(view, stop.title)}</strong>
      <a class="control" href="/owner/stop?kind=trip&amp;id=${e(id)}&amp;stop=${e(stop.id)}">${e(copy.editStop)}</a></div>
      ${options ? form(csrf, hidden('kind','trip')+hidden('id',id)+hidden('stop',stop.id)+
        `<label>${e(copy.linkAudience)}<select name="role">${options}</select></label>`
        + submit(copy.previewScope,'preview',true), 'stop-share-form') : `<p>${view.copy.noEvents}</p>`}</li>`;
  }).join('');
  const replyRows = inbox.replies.flatMap(reply => {
    if (!reply.item) return [];
    const response = reply.choice === 'going' ? 'guestGoing' : reply.choice === 'maybe' ? 'maybe' : 'guestDeclined';
    return [`<li><div><strong><bdi>${e(reply.name ?? copy.unnamed)}</bdi></strong>
      <p class="owner-subtitle"><span lang="${interactionMessageLocale(view.locale, response)}">${e(copy[response])}</span> · ${inlineText(reply.item.title, view.locale, reply.item.textLanguages?.title)}</p></div></li>`];
  });
  const proposalRows = inbox.proposals.map(proposal => `<li><div>
    <strong>${proposal.item ? inlineText(proposal.item.title,view.locale) : e(copy.replyConflict)}</strong>
    <p class="owner-subtitle"><bdi>${e(proposal.name ?? copy.unnamed)}</bdi> · ${when(view,trip,proposal.start)}</p></div><div class="owner-actions">
    ${proposal.item ? `<a class="control owner-primary" href="/owner/timing?kind=trip&amp;id=${e(id)}&amp;proposal=${e(proposal.id)}">${e(copy.approve)}</a>` : ''}
    ${form(csrf, hidden('kind','trip')+hidden('id',id)+hidden('proposal',proposal.id)+submit(copy.declineSuggestion,'dismiss-proposal'))}</div></li>`);
  const repliesSection = `<section id="inbox"><div class="owner-heading"><h2>${e(copy.inbox)}</h2><a class="owner-back" href="${e(workbenchPath(id))}#inbox">${e(copy.refreshInbox)}</a></div>
    ${proposalRows.length || replyRows.length ? `<ul class="owner-list">${[...proposalRows,...replyRows].join('')}</ul>` : `<p>${e(copy.noReplies)}</p>`}</section>`;
  const fullTripLinks = links.filter(link => !link.stopId);
  const otherAudiences = trip.audiences.filter(({ id: role }) => role !== 'friends');
  const shareContext = hidden('kind', 'trip') + hidden('id', id);
  const canShareWithFriends = trip.audiences.some(({ id: role }) => role === 'friends');
  const stopLinks = links.filter(link => link.stopId);
  const createStop = `<a class="control" href="/owner/stop?kind=trip&amp;id=${e(id)}">${e(guideCopy(view.locale).stopInvite)}</a>`;
  return shell(view, `<a class="owner-back" href="/owner">${view.copy.back}</a><div class="owner-workbench" lang="${e(interactionLocale(view.locale))}">
    <div class="workbench-title"><h1>${copyValue(view, trip.trip.title)}</h1>
      <div class="owner-actions">${canShareWithFriends ? form(csrf, shareContext + hidden('role', 'friends') + `<button class="control owner-primary" name="action" value="preview">${icon('share')}${e(guideCopy(view.locale).shareSchedule)}</button>`) : ''}
      <a class="owner-back" href="/owner/basics?kind=trip&amp;id=${e(id)}">${view.copy.tripDetails}</a></div>
    </div>
    ${stops.length || proposalRows.length || replyRows.length ? `<nav class="workbench-nav" aria-label="${e(copy.schedule)}"><a href="#plan">${e(copy.schedule)}</a>${stops.length ? `<a href="#stops">${e(copy.stops)}</a>` : ''}<a href="#inbox">${e(copy.inbox)}</a></nav>` : ''}
    ${next ? `<section class="workbench-next"><h2>${e(copy.upNext)}</h2>${'flight' in next
      ? `<strong>${flightRoute(next.flight)}</strong><p class="workbench-flight-times">${flightTimes(view,next.flight)}</p>`
      : `<strong>${copyValue(view,next.event.title)}</strong><p>${when(view,trip,next.start,next.event.allDay)}</p>`}</section>` : ''}
    ${proposalRows.length ? repliesSection : ''}
    <section id="plan"><div class="owner-heading"><h2>${e(copy.schedule)}</h2><a class="control owner-primary" href="${e(editPath(id))}">${e(copy.addPlan)}</a></div>
    ${entries.length ? [...groups].sort(([first], [second]) => first.localeCompare(second)).map(([date, dayEntries]) => `<div class="workbench-day">
      <h3 lang="${e(view.locale)}"><time datetime="${date}">${e(localDateLabel(date, view.locale))}</time></h3>
      <ul class="owner-list">${dayEntries.map(entry => {
        const display = uiCopy(view.locale);
        if ('flight' in entry) return `<li><div><strong>${flightRoute(entry.flight)}</strong>
          <p class="owner-subtitle workbench-flight-times" lang="${e(view.locale)}">${flightTimes(view, entry.flight)}${entry.flight.optionalFor?.length ? `<span>${e(display.optional)}</span>` : ''}</p></div></li>`;
        const { event } = entry;
        return `<li><div><strong id="workbench-item-${e(event.id)}">${copyValue(view,event.title)}</strong><p class="owner-subtitle" lang="${e(view.locale)}">${event.allDay ? e(display.allDay) : e(localTimeLabel(event.start, zone, view.locale))}${event.optionalFor?.length ? ' · ' + e(display.optional) : ''}</p></div>
          ${canEditTime(event) ? `<a class="control" aria-describedby="workbench-item-${e(event.id)}" href="${e(editPath(id,event.id))}">${e(copy.editTime)}</a>` : ''}</li>`;
      }).join('')}</ul></div>`).join('') : `<p>${e(copy.noEvents)}</p>`}
    </section>
    ${stopRows.length || stopLinks.length ? `<section id="stops"><div class="owner-heading"><h2>${e(copy.stops)}</h2>${createStop}</div>
      ${stopRows.length ? `<ul class="owner-list">${stopRows}</ul>` : ''}${sharedLinks(view,csrf,stops,stopLinks)}</section>`
      : `<details id="stops" class="owner-advanced"><summary>${e(copy.stops)}${icon('chevron')}</summary><p>${e(copy.noStops)}</p>${createStop}</details>`}
    ${!proposalRows.length && (stops.length || replyRows.length) ? repliesSection : ''}
    <details class="owner-advanced" id="trip-links"${canShareWithFriends ? '' : ' open'}>
      <summary lang="${interactionMessageLocale(view.locale, 'tripSettingsAndLinks')}">${e(copy.tripSettingsAndLinks)}${icon('chevron')}</summary>
      ${otherAudiences.length ? form(csrf, shareContext
        + `<label>${e(copy.linkAudience)}<select name="role" required><option value="" selected disabled>${e(view.copy.view)}</option>${otherAudiences.map(({ id: role }) => `<option value="${e(role)}">${e(audienceLabel(view, role))}</option>`).join('')}</select></label>`
        + submit(copy.previewScope, 'preview'), 'stop-share-form') : ''}
      ${sharedLinks(view,csrf,[],fullTripLinks)}
    </details>
  </div>`, csrf, feedback ? { kind: 'status', text: feedback } : undefined);
}

export function stopEditor(view: OwnerView, csrf: string, trip: Seed, revision: string, stop?: TripStop) {
  const copy = interactionCopy(view.locale);
  const elements = [
    ...trip.events.map(event => ({ id:event.id, text:copyValue(view,event.title), moment:when(view,trip,event.start,event.allDay) })),
    ...trip.flights.map(flight => ({ id:flight.id, text:flightRoute(flight), moment:flightTimes(view,flight) })),
  ];
  return shell(view,`${tripBack(view, trip, 'stops')}
  <section lang="${e(interactionLocale(view.locale))}"><h1>${e(stop ? copy.editStop : copy.createStop)}</h1><p>${e(copy.stopHelp)}</p>
  ${form(csrf, context(trip,revision)+(stop ? hidden('stop',stop.id)+hidden('stopVersion',stopVersion(stop)) : '')+
    localizedInputs(view,'stopTitle',copy.stopName,stop?.title)+
    `<fieldset><legend>${e(copy.stopItems)}</legend><ul class="owner-list stop-entries">${elements.map(entry=>
      `<li><label class="owner-checkbox"><input name="entry.${e(entry.id)}" type="checkbox"${stop?.itemIds.includes(entry.id)? ' checked' : ''}><span>${entry.text}<small>${entry.moment}</small></span></label></li>`).join('')}</ul></fieldset>`
    +hidden('includeTripPlan','no')+`<label class="owner-checkbox" lang="${interactionMessageLocale(view.locale,'includeTripPlan')}"><input name="includeTripPlan" type="checkbox" value="yes"${stop?.includeTripPlan ? ' checked' : ''}>${e(copy.includeTripPlan)}</label>`
    +submit(copy.saveStop,'save-stop',true))}</section>`,csrf);
}

export function timingEditor(view: OwnerView, csrf: string, trip: Seed, revision: string, item: string, stops: TripStop[],
  previous?: SeedEvent, input: Fields = {}, error?: string) {
  const copy = interactionCopy(view.locale);
  const zone = trip.trip.timeZone;
  const start = input.start ?? (previous ? localClockValue(previous.start,zone) : '');
  const end = input.end ?? '';
  const details = previous ? hidden('mode','move') + (input.proposal ? hidden('proposal',input.proposal) : '') :
    hidden('mode','new') + localizedInputs(view,'planTitle',copy.eventTitle,Object.fromEntries(view.enabledLocales.map(locale => [locale,input[translationField('planTitle',locale)] ?? ''])));
  const audience = previous ? '' : `<fieldset><legend>${e(copy.chooseAudience)}</legend>${trip.audiences.map(({ id }) => `<label class="owner-checkbox"><input type="checkbox" name="audience.${id}"${input['audience.'+id] === 'on' || (!input.mode && id === 'self') ? ' checked' : ''}>${e(audienceLabel(view,id))}</label>`).join('')}</fieldset>`;
  const editableStops = stops.filter(stop => !stop.includeTripPlan);
  const stop = !previous && editableStops.length ? `<label>${e(copy.chooseStop)}<select name="stop"><option value="">${e(copy.none)}</option>${editableStops.map(stop => `<option value="${stop.id}"${stop.id===input.stop?' selected':''}>${e(resolveContent(stop.title,view.locale,view.fallbackLocale)?.text ?? stop.id)}</option>`).join('')}</select></label>` : '';
  return shell(view,`${tripBack(view, trip, input.proposal ? 'inbox' : 'plan')}
    <section lang="${e(interactionLocale(view.locale))}"><h1>${e(previous ? copy.editTime : copy.addPlan)}</h1>
    ${previous ? `<p>${copyValue(view,previous.title)}</p>` : ''}
    ${form(csrf,context(trip,revision)+hidden('item',item)+details+
      `<label>${e(previous ? copy.newStart : copy.startTime)}<input type="datetime-local" name="start" value="${e(start)}" required></label>
      ${previous ? '' : `<label>${e(copy.endTime)}<input type="datetime-local" name="end" value="${e(end)}"></label>`}
      <p class="owner-subtitle">${e(copy.tripTime)} · <bdi>${e(zone)}</bdi></p>`+planDetailsInput(view,input,previous)+audience+stop+submit(copy.reviewChange,'plan-review',true))}</section>`,csrf,error ? { kind:'alert', text:error } : undefined);
}

export function reviewTiming(view: OwnerView, csrf: string, trip: Seed, revision: string, edit: TripEdit, input: Fields, proof: string) {
  const copy = interactionCopy(view.locale);
  const { event, previous, conflict, firstOpen } = edit;
  const submitted = Object.entries(input).filter(([key, value]) => key !== 'csrf' && key !== 'action' && key !== 'proof'
    && key !== 'start' && typeof value === 'string').map(([key,value]) => hidden(key,value!)).join('');
  return shell(view,`${tripBack(view, trip, input.proposal ? 'inbox' : 'plan')}
    <section lang="${e(interactionLocale(view.locale))}"><h1>${e(copy.reviewChange)}</h1><p>${copyValue(view,event.title)}</p>
    <dl class="workbench-changes">${previous ? `<div><dt>${e(copy.currentTime)}</dt><dd>${when(view,trip,previous.start)}</dd></div>` : ''}
    <div><dt>${e(copy.proposedTime)}</dt><dd>${when(view,trip,event.start)}</dd></div>
    <div><dt>${e(copy.linkAudience)}</dt><dd>${event.visibility.map(role => e(audienceLabel(view,role))).join(' · ')}</dd></div>${event.description ? `<div><dt>${e(guideCopy(view.locale).planDetails)}</dt><dd>${copyValue(view,event.description)}</dd></div>` : ''}${edit.stop ? `<div><dt>${e(copy.stops)}</dt><dd>${copyValue(view,edit.stop.title)}</dd></div>` : ''}</dl>
    ${conflict ? `<p class="notice" role="status">${e(copy.clash)} ${'flightNumber' in conflict ? flightRoute(conflict) : copyValue(view,conflict.title)}.</p>` : ''}
    ${conflict && firstOpen ? `<p lang="${interactionMessageLocale(view.locale, 'nextOpenTime')}">${e(copy.nextOpenTime)} · ${when(view,trip,firstOpen)}</p>` : ''}
    ${!conflict ? `<p>${e(copy.existingLinks)}</p>` : ''}
    ${form(csrf, submitted+hidden('proof',proof)+(conflict ?
    `<label>${e(copy.newStart)}<input type="datetime-local" name="start" value="${e(firstOpen ? localClockValue(firstOpen,trip.trip.timeZone) : input.start ?? '')}" required></label>`
    : hidden('start', input.start ?? ''))+`<div class="owner-actions">${conflict ? submit(copy.reviewChange,'plan-review',true) : submit(copy.publishChange,'plan-publish',true)}</div>`)}</section>`,csrf);
}
