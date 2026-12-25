import { guideCopy } from './guide-copy.ts';
import { resolveContent } from '../i18n/content.ts';
import { authoredFallbackLocale } from '../i18n/runtime.ts';
import { clockMinute } from '../../public/ui/stay-windows.js';
import { localDate, nextDate, zonedDateTime } from '../dates.ts';
import { installationCurrency, runtimePack } from '../i18n/runtime.ts';
import type { InstallationConfig } from '../installation.ts';
import { brandTitle, languageSwitch, presentationAttributes } from '../presentation.ts';
import { brandHead, brandIcon, brandIdentity, brandPicture, shareScene } from '../brand.ts';
import type { IconName } from '../brand.ts';
import { clockParts, displayDirection, displayLocale, isolateMixedText, localDateLabel, mixedRuns, moneyLabel } from '../i18n/format.ts';
import type { Locale, PublicItem, TripSnapshot } from '../model.ts';
import { uiCopy } from '../ui-copy.ts';
import { dateFact, escapeHtml as e, inlineText, interactionText, renderTripAgenda, renderTripArrival, renderTripNext, tripDateFact } from '../view.ts';
import type { ActivityView } from './catalog/index.ts';
import { stayCopy } from './copy.ts';
import type { GuestEntry, GuestWifi, HomeKey, PublicStayPlan, StayLinks, StaySnapshot, StayTab } from './model.ts';
import type { TodayIdea } from './today.ts';

type Copy = ReturnType<typeof stayCopy>;
const tabs = ['today', 'plan', 'explore', 'home'] as const;
function icon(name: IconName) {
  return brandIcon(name, `guest-icon guest-icon-${name}`);
}

function external(url: string) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? e(parsed.href) : '';
  } catch { return ''; }
}

function externalLink(url: string, label: string, cssClass = '') {
  const target = external(url);
  return target ? `<a ${cssClass ? `class="${cssClass}"` : ''} href="${target}" rel="noreferrer noopener">${e(label)}${icon('source')}</a>` : '';
}

function privateContactLink(url: string, label: string) {
  const phone = /^tel:(\+1)([2-9]\d{2})(\d{3})(\d{4})$/.exec(url);
  const email = /^mailto:([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})$/i.exec(url);
  if (phone || email) {
    const address = phone ? `${phone[1]} ${phone[2]} ${phone[3]} ${phone[4]}` : email![1];
    return `<a class="guest-text-link" href="${e(url)}">${e(label)} · <bdi dir="ltr">${e(address)}</bdi></a>`;
  }
  return externalLink(url, label, 'guest-text-link');
}

function localizedPath(path: string, locale: Locale, hash = '') {
  const clean = path.split(/[?#]/, 1)[0];
  if (!clean.startsWith('/') || clean.startsWith('//')) return '#';
  return `${clean}?lang=${locale}${hash}`;
}

function navLink(path: string, label: string, locale: Locale, cssClass = '', hash = '') {
  return `<a class="${cssClass || 'guest-text-link'}" href="${e(localizedPath(path, locale, hash))}" data-guest-nav>${e(label)}${icon('arrow')}</a>`;
}

function mixed(value: string, locale: Locale): string {
  return displayDirection(locale) === 'ltr' ? e(value) : mixedRuns(value).map(({ text, ltr }) => ltr ? `<bdi dir="ltr">${e(text)}</bdi>` : e(text)).join('');
}

function dateTime(date: string, locale: Locale, full = true) {
  return `<time datetime="${e(date)}">${e(localDateLabel(date, locale, full ? 'day' : 'long'))}</time>`;
}

function priceLabel(activity: ActivityView, copy: Copy, locale: Locale) {
  const { admission, status } = activity.price;
  if (admission === null) return copy.unknownPrice;
  const amount = moneyLabel(admission, locale, installationCurrency());
  if (status === 'donation') return copy.donation(amount);
  if (status === 'estimate') return copy.estimatedPrice(amount);
  return admission === 0 ? copy.free : amount;
}

function partyLabel(activity: ActivityView, copy: Copy, locale: Locale) {
  return activity.price.totalForTwo === null ? copy.unknownTotal : copy.minimumTotal(moneyLabel(activity.price.totalForTwo, locale, installationCurrency()));
}

function durationLabel([min, max]: readonly [number, number], locale: Locale) {
  const range = stayCopy(locale).durationRange;
  const number = new Intl.NumberFormat(displayLocale(locale), { maximumFractionDigits: 1 });
  return max < 120 ? range(number.format(min), number.format(max), 'minutes')
    : range(number.format(min / 60), number.format(max / 60), 'hours');
}

function departureLabel(model: StaySnapshot, copy: Copy) {
  if (model.endStatus === 'unknown') return e(copy.departureUnknown);
  const label = model.endStatus === 'tentative' ? e(copy.tentative) : interactionText(model.locale, 'yourDeparture');
  return `${label} · ${dateTime(model.endDate, model.locale, false)}`;
}

function phaseCopy(phase: StaySnapshot['phase'], copy: Copy): [string, string] {
  switch (phase) {
    case 'before': return [copy.beforeTitle, copy.beforeDetail];
    case 'arrival': return [copy.arrivalTitle, copy.arrivalDetail];
    case 'away': return [copy.travelTitle, copy.travelDetail];
    case 'return': return [copy.returnTitle, copy.returnDetail];
    case 'departure': return [copy.departureTitle, copy.departureDetail];
    case 'after': return [copy.afterTitle, copy.afterDetail];
    default: return [copy.noPlans, copy.noPlansDetail];
  }
}

function phaseTrip(model: StaySnapshot): TripSnapshot | undefined {
  return (model.trips.find(trip => trip.key === model.featuredTrip) ?? model.trips[0])?.snapshot;
}

function hostContact(model: StaySnapshot, copy: Copy) {
  const contact = model.home.hostContact;
  if (!contact) return `<p>${copy.contact}</p>`;
  return privateContactLink(contact.url, contact.label) || `<p>${copy.contact}</p>`;
}

function activityUrl(links: StayLinks, item: ActivityView, locale: Locale) {
  return localizedPath(links.explore, locale, `&idea=${encodeURIComponent(item.id)}#activity-${item.id}`);
}

function activityMeta(item: ActivityView, copy: Copy, locale: Locale) {
  return `<span class="guest-activity-meta"><span>${mixed(item.area, locale)}</span><span>${mixed(durationLabel(item.duration, locale), locale)}</span><span>${mixed(priceLabel(item, copy, locale), locale)}</span></span>`;
}

function timeOfDay(item: PublicItem, model: StaySnapshot) {
  const { clock, period } = clockParts(item.start, model.timeZone, model.locale);
  return `<time datetime="${e(item.start)}"><bdi dir="ltr">${e(clock)}</bdi> ${e(period)}</time>`;
}

function timeLabel(item: PublicItem, model: StaySnapshot) {
  return `${dateTime(item.date, model.locale)}${item.allDay ? '' : ` · ${timeOfDay(item, model)}`}`;
}

function agendaStatus(item: PublicStayPlan, copy: Copy) {
  return copy[item.planStatus];
}

function todayPanel(title: string, body: string, action: string, glyph: IconName = 'plan') {
  return `<section class="guest-next guest-today-panel"><div class="guest-next-main">${icon(glyph)}<div><h2 class="guest-next-action">${title}</h2>${body}</div></div><div class="guest-next-buttons">${action}</div></section>`;
}

function todayIdea(suggestion: TodayIdea, model: StaySnapshot, links: StayLinks, copy: Copy, spotlight: boolean, index: number) {
  const { activity: item, evidence, needsHost } = suggestion;
  const { locale, todayGuide } = model;
  const hours = evidence === 'organizer' ? copy.organizerHours : evidence === 'regular' ? copy.regularHours : copy.checkHours;
  const time = `${mixed(durationLabel(item.totalDuration, locale), locale)} ${copy.timeWithTravel}`;
  const price = mixed(priceLabel(item, copy, locale), locale);
  const hostCheck = needsHost ? ` · ${e(copy.checkHost)}` : '';
  const shortHours = evidence === 'organizer' ? copy.dated : evidence === 'regular' ? copy.regular : copy.needsCheck;
  const url = activityUrl(links, item, locale);
  const point = spotlight ? todayPanel(mixed(item.title, locale), `
    ${todayGuide.laterDate ? `<p>${copy.nextOuting} ${dateTime(todayGuide.laterDate, locale, false)}</p>` : ''}
    <p class="guest-outing-pitch">${mixed(item.pitch, locale)}</p>
    <p class="guest-outing-facts"><span>${mixed(item.area, locale)}</span><span>${time}</span><span>${price}</span></p><p><span class="guest-idea-condition">${e(hours)}${hostCheck}</span></p>`,
  navLink(links.explore, copy.outingDetails, locale, 'guest-hero-link', `&idea=${encodeURIComponent(item.id)}#activity-${item.id}`), item.category) : '';
  return `<li data-guest-recommendation="${e(item.id)}"${spotlight && index === 0 ? ' data-guest-lead' : ''}${index >= 3 ? ' hidden' : ''}>${point}
    <a class="guest-idea-link" href="${e(url)}" data-guest-nav><span class="guest-activity-glyph" data-category="${e(item.category)}">${icon(item.category)}</span>
      <span class="guest-idea-text"><strong>${mixed(item.title, locale)}</strong><span class="guest-activity-meta"><span>${time}</span><span>${price}</span></span><span class="guest-idea-condition">${e(shortHours)}${hostCheck}</span></span>${icon('arrow')}
    </a></li>`;
}

function busyTimes(model: StaySnapshot, blocks: StaySnapshot['hostBusy'], showDate = false) {
  const copy = guideCopy(model.locale);
  const formatted = (instant: string) => {
    const { clock, period } = clockParts(instant, model.timeZone, model.locale);
    return `<time datetime="${e(instant)}"><bdi dir="ltr">${e(clock)}</bdi> ${e(period)}</time>`;
  };
  return `<ul class="guest-busy-times">${blocks.map(({ start, end, label }) =>
    `<li><span>${showDate ? dateTime(localDate(start, model.timeZone), model.locale, false) + ' · ' : ''}${mixed(label ?? copy.hostBusy, model.locale)}</span><span>${formatted(start)} – ${formatted(end)}</span></li>`,
  ).join('')}</ul>`;
}

function quickGuide(model: StaySnapshot, links: StayLinks, copy: Copy) {
  const labels = guideCopy(model.locale);
  const arrival = model.phase === 'before' || model.phase === 'arrival';
  const rows: [string, string, IconName, HomeKey][] = arrival
    ? [['arrival', labels.arrival, 'home', 'arrivalAndAccess'], ['transport', copy.transport, 'map', 'transportAndParking'], ['help', copy.help, 'message', 'hostContact']]
    : [['bathroomLaundry', labels.bathroom, 'laundry', 'bathroomLaundry'], ['foodAndKitchen', labels.kitchen, 'kitchen', 'foodAndKitchen'], ['wifi', copy.wifi, 'wifi', 'wifi'], ['help', copy.help, 'message', 'hostContact']];
  const shortcuts = rows.flatMap(([id, text, icon, key]) => {
    const section = model.home.sections.find(item => item.key === key || item.key === id);
    return arrival || section || id === 'wifi' && model.home.wifi || id === 'help' ? [{ id, text: section?.title ?? text, icon }] : [];
  });
  return `<section class="guest-quick-guide" aria-label="${e(labels.essentials)}"><h2>${e(labels.essentials)}</h2><ul>${shortcuts.map(({ id, text, icon: glyph }) =>
    `<li>${icon(glyph)}${navLink(links.home, text, model.locale, 'guest-guide-shortcut', '#guest-home-' + id)}</li>`,
  ).join('')}</ul></section>`;
}

function today(model: StaySnapshot, links: StayLinks, copy: Copy, installation?: InstallationConfig) {
  const { locale, phase } = model;
  const trip = phaseTrip(model);
  const canSeeHome = model.home.available && phase !== 'after';
  const planPath = localizedPath(links.plan, locale);
  const travelPrimary = trip && (phase === 'before' || phase === 'arrival') ? renderTripArrival(trip, planPath, model.startDate)
    : trip && phase === 'away' ? renderTripNext(trip, planPath) : '';
  const [action, detail] = phaseCopy(phase, copy);
  const { commitment, ideas, forecast, laterDate } = model.todayGuide;
  const local = phase === 'local' || phase === 'return';
  const spotlight = local && !commitment && ideas.length > 0 && (phase !== 'return' || !laterDate);
  const lead = commitment?.item;
  const primary = lead && commitment ? todayPanel(inlineText(lead.title, locale, lead.textLanguages?.title), `<p>${commitment.started ? copy.scheduledNow : copy.scheduledToday}${lead.allDay ? '' : ` · ${timeOfDay(lead, model)}`}</p>${lead.description ? `<p>${inlineText(lead.description, locale, lead.textLanguages?.description)}</p>` : ''}`,
    navLink(links.plan, copy.viewPlan, locale, 'guest-hero-link', `#stay-plan-${lead.id}`)) : travelPrimary || todayPanel(e(action), `
    ${phase === 'departure' ? `<p>${departureLabel(model, copy)}</p>` : ''}<p>${e(phase === 'departure' && model.endStatus === 'confirmed' ? copy.departureSetDetail : detail)}</p>`,
  navLink(local ? links.explore : links.plan, local ? copy.findIdeas : copy.viewPlan, locale, 'guest-hero-link'), phase === 'departure' ? 'travel' : 'plan');
  const hostWindow = model.availability.find(entry => entry.date === model.today);
  const guideLabels = guideCopy(locale);
  const busy = model.hostBusy.filter(block => localDate(block.start, model.timeZone) <= model.today && localDate(Date.parse(block.end) - 1, model.timeZone) >= model.today);
  const nowBusy = busy.some(block => Date.parse(block.start) <= Date.parse(model.now));
  const hostTiming = nowBusy ? guideLabels.hostBusy : hostWindow?.status === 'after-work' ? copy.afterWork : hostWindow?.status === 'available' ? copy.hostFree : hostWindow?.status === 'unavailable' ? copy.unavailable : copy.noAvailability;
  const headingDetail = phase === 'away' ? trip?.title ?? copy.travelDetail : phase === 'return' && spotlight ? copy.returnDetail
    : phase === 'arrival' && travelPrimary ? copy.arrivalDetail : copy.welcome(model.displayName);
  const area = phase === 'away' ? '' : model.area;
  const arrivalDate = phase === 'before' || phase === 'arrival';
  const leadDate = arrivalDate ? model.startDate : model.today;
  const cover = shareScene(phase === 'away' ? 'trips' : 'guest', 'shared-cover-scene', installation);
  return `<div class="guest-heading guest-today-heading shared-cover">${cover}<div class="shared-cover-copy"><h1>${inlineText(model.title || copy.title, locale, model.textLanguages?.title)}</h1>${dateFact(arrivalDate ? interactionText(locale, 'yourArrival') : e(uiCopy(locale).today), dateTime(leadDate, locale))}${area ? `<p class="guest-date-area">${inlineText(area, locale, model.textLanguages?.area)}</p>` : ''}
    <p>${mixed(headingDetail, locale)}</p></div></div>
    <div class="guest-today-layout guest-today-stack"><div class="guest-today-main">
      <div data-guest-today-fallback${spotlight ? ' hidden' : ''}>${primary}</div>
      ${!hostWindow && !busy.length && phase !== 'after' && (model.availability.length || model.hostBusy.length) ? navLink(links.plan, copy.hostAvailability, locale, 'guest-text-link', '#guest-availability-title') : ''}
      ${!spotlight && canSeeHome && phase !== 'away' ? quickGuide(model, links, copy) : ''}
      ${ideas.length ? `<section class="guest-today-recommendations" aria-label="${e(commitment ? copy.beforePlanIdeas : copy.recommendations)}" data-guest-today-picks>
        ${commitment ? `<h2>${copy.beforePlanIdeas}</h2>` : laterDate && !spotlight ? `<h2>${copy.nextOuting} ${dateTime(laterDate, locale, false)}</h2>` : ''}<ul class="guest-idea-list guest-today-ideas"${spotlight ? ' data-guest-spotlight' : ''}>${ideas.map((idea, index) => todayIdea(idea, model, links, copy, spotlight, index)).join('')}</ul>
        <div class="guest-today-links">${navLink(links.explore, copy.exploreOptions, locale)}${forecast ? externalLink(forecast.url, isolateMixedText(copy.rainForecast, locale), 'guest-text-link') : ''}</div>
      </section>` : ''}
      ${phase === 'away' && trip?.optional.length ? `<div class="guest-context-row">${navLink(links.plan, copy.viewOptional, locale, 'guest-text-link', '#optional')}</div>` : ''}
      ${spotlight && canSeeHome ? quickGuide(model, links, copy) : ''}
      ${hostWindow || busy.length ? `<div class="guest-host-note"><strong>${copy.hostAvailability}</strong>${hostWindow || nowBusy ? `<p>${e(hostTiming)}${!nowBusy && hostWindow?.note ? ` · ${mixed(hostWindow.note, locale)}` : ''}</p>` : ''}${busy.length ? busyTimes(model, busy.slice(0, 4)) : ''}${navLink(links.plan, copy.hostAvailability, locale, 'guest-text-link', '#guest-availability-title')}</div>` : ''}
    </div></div>`;
}

function drafts(copy: Copy) {
  return `<section class="guest-section guest-drafts-section" aria-labelledby="guest-drafts-title"><div class="guest-section-head"><h2 id="guest-drafts-title">${copy.drafts}</h2><button type="button" class="control" data-guest-start-draft data-guest-js hidden>${icon('plus')}${copy.startDraft}</button></div><p>${copy.draftsDetail}</p><p class="guest-draft-empty" data-guest-no-drafts>${copy.noDrafts}</p><div data-guest-drafts></div></section>`;
}

function calendar(model: StaySnapshot, links: StayLinks) {
  const copy = uiCopy(model.locale);
  const optional = links.trip?.optionalCalendar;
  if (!links.calendar && !optional) return '';
  return `<details class="guest-calendar" id="stay-calendar"><summary>${icon('plan')}<strong>${copy.calendar}</strong>${icon('chevron')}</summary><div class="guest-calendar-content">
    ${links.calendar ? `<p>${copy.calendarSubscribeDetail}</p><div class="guest-actions"><a class="control" href="${e(links.calendar)}" data-guest-subscribe>${e(guideCopy(model.locale).subscribeUpdates)}</a><button class="control" type="button" data-guest-copy-calendar="${e(links.calendar)}" data-guest-js hidden>${copy.calendarCopy}</button><a class="control" href="${e(links.calendarDownload)}">${e(guideCopy(model.locale).importOnce)}</a></div><input type="url" dir="ltr" spellcheck="false" autocomplete="off" aria-label="${e(copy.calendarCopy)}" data-guest-calendar-url readonly hidden>` : ''}
    ${optional ? `<div class="guest-calendar-optional"><a class="guest-text-link" href="${e(optional)}" data-guest-subscribe>${copy.calendarOptional}${icon('arrow')}</a><p>${copy.calendarOptionalDetail}</p></div>` : ''}
  </div></details>`;
}

function proposed(model: StaySnapshot, links: StayLinks, copy: Copy) {
  const { locale, excursion } = model;
  const windows = model.windows.filter(window => window.kind === 'suggestion' && window.date >= model.today && window.activityIds.length);
  const catalog = new Map(model.activities.map(item => [item.id, item]));
  const excursionDetails = excursion ? catalog.get(excursion.activityId) : undefined;
  if (model.phase === 'after' || (!windows.length && !excursionDetails)) return '';
  const items = windows.slice(0, 5).flatMap(window => {
    const matches = window.activityIds.flatMap(id => catalog.get(id) ?? []);
    if (!matches.length) return [];
    return [`<li><div><h3>${dateTime(window.date, locale)}</h3>${window.note ? `<p>${e(window.note)}</p>` : matches.length > 1 ? `<p>${copy.sameDay}</p>` : ''}</div><ul>${matches.map(item => `<li><a href="${e(activityUrl(links, item, locale))}" data-guest-nav>${mixed(item.title, locale)}</a></li>`).join('')}</ul></li>`];
  });
  const excursionHtml = excursionDetails && excursion ? `<div class="guest-proposed-note"><h3>${mixed(excursionDetails.title, locale)}</h3><p>${copy.tentativePlan} · ${copy.noDate}</p>${excursion.dates.length ? `<p>${copy.available} · ${excursion.dates.map(date => dateTime(date, locale, false)).join(' · ')}</p>` : ''}${navLink(links.explore, copy.activityDetails, locale, 'guest-text-link', `&idea=${encodeURIComponent(excursionDetails.id)}#activity-${excursionDetails.id}`)}</div>` : '';
  if (!excursionHtml && !items.length) return '';
  return `<section class="guest-section" aria-labelledby="guest-proposals-title"><div class="guest-section-head"><h2 id="guest-proposals-title">${copy.planIdeas}</h2></div>${excursionHtml}${items.length ? `<ul class="guest-plan-list">${items.join('')}</ul>` : ''}</section>`;
}

function availability(model: StaySnapshot, copy: Copy) {
  if (model.phase === 'after') return '';
  const dates = new Map<string, StaySnapshot['availability'][number] | undefined>(model.availability.map(entry => [entry.date, entry]));
  for (const block of model.hostBusy) {
    const start = localDate(block.start, model.timeZone);
    const end = localDate(Date.parse(block.end) - 1, model.timeZone);
    for (let date = start < model.today ? model.today : start; date <= end; date = nextDate(date)) {
      if (!dates.has(date)) dates.set(date, undefined);
    }
  }
  if (!dates.size) return '';
  const rows = [...dates].sort(([a], [b]) => a.localeCompare(b)).map(([date, published]) => {
    const blocks = model.hostBusy.filter(block => localDate(block.start, model.timeZone) <= date &&
      localDate(Date.parse(block.end) - 1, model.timeZone) >= date);
    return `<li><strong>${dateTime(date, model.locale)}</strong>
      ${published ? `<span>${published.status === 'after-work' ? copy.afterWork : published.status === 'available' ? copy.hostFree : copy.unavailable}${published.note ? ` · ${mixed(published.note, model.locale)}` : ''}</span>` : ''}
      ${blocks.length ? busyTimes(model, blocks) : ''}</li>`;
  });
  return `<details class="guest-calendar guest-availability" id="guest-availability-title"><summary>${icon('plan')}<strong>${copy.hostAvailability}</strong>${icon('chevron')}</summary>
    <div class="guest-calendar-content"><ul class="guest-host-dates">${rows.join('')}</ul></div></details>`;
}

function plan(model: StaySnapshot, links: StayLinks, copy: Copy, installation?: InstallationConfig) {
  const trip = phaseTrip(model);
  const hasTrip = !!trip;
  const { locale } = model;
  const departure = departureLabel(model, copy);
  const calendarTools = calendar(model, links);
  const confirmed = model.confirmed.length ? `<section class="guest-section" aria-labelledby="guest-confirmed-title"><div class="guest-section-head"><h2 id="guest-confirmed-title">${copy.plannedOutings}</h2></div><ul class="guest-plan-list">${model.confirmed.map(item => `<li id="stay-plan-${e(item.id)}"><div><h3>${mixed(item.title, locale)}</h3><p>${timeLabel(item, model)} · ${agendaStatus(item, copy)}</p>${item.description ? `<p>${mixed(item.description, locale)}</p>` : ''}</div></li>`).join('')}</ul></section>` : '';
  const tripLinks = hasTrip ? `<section class="guest-trip-summary" aria-label="${copy.travel}"><div class="guest-section-head"><h2>${mixed(trip.title, locale)}</h2></div>${tripDateFact(trip)}<div class="guest-actions">${links.trips.map(link => `<a class="control" href="${e(localizedPath(link.page, locale))}">${icon('travel')}${mixed(model.trips.length === 1 ? copy.viewTravel : model.trips.find(item => item.key === link.key)?.snapshot.title ?? copy.viewTravel, locale)}</a>`).join('')}</div></section>` : '';
  const past = trip?.phase === 'after';
  const tripAgenda = !trip ? '' : past
    ? `<details class="guest-calendar guest-trip-archive" id="guest-trip-archive"><summary>${icon('travel')}<strong>${copy.pastTravel}</strong>${icon('chevron')}</summary><div class="guest-calendar-content">${tripLinks}${renderTripAgenda(trip, installation, !model.availability.length && !model.hostBusy.length)}</div></details>`
    : `${tripLinks}${renderTripAgenda(trip, installation, !model.availability.length && !model.hostBusy.length)}`;
  return `<div class="guest-heading"><h1>${copy.planHeading}</h1></div>
    <div class="guest-plan-tools"><div class="guest-stay-summary"><p>${interactionText(locale, 'yourArrival')} · ${dateTime(model.startDate, locale, false)}</p><p>${departure}</p></div>
      <div class="guest-plan-controls">${availability(model, copy)}${calendarTools}</div></div>
    <div class="guest-plan-main">${past ? '' : tripAgenda}${confirmed}${model.phase === 'away' ? '' : proposed(model, links, copy)}</div>
    ${model.phase === 'after' ? '' : drafts(copy)}${past ? tripAgenda : ''}`;
}

function selectField(name: string, title: string, values: readonly [string, string][]) {
  return `<label>${title}<select data-guest-filter name="${name}">${values.map(([value, label]) => `<option value="${e(value)}">${e(label)}</option>`).join('')}</select></label>`;
}

function quickFilters(copy: Copy, model: StaySnapshot, installation?: InstallationConfig) {
  const cards = [
    model.activities.some(item => item.category === 'cars') ? ['garage', 'mood:cars', copy.category.cars] as const : undefined,
    model.activities.some(item => item.indoor) ? ['evening', 'setting:indoor', copy.indoor] as const : undefined,
  ].flatMap(card => card ? [card] : []);
  return cards.length ? `<div class="guest-themed-filters" data-guest-js hidden>${cards.map(([art, action, label]) => `<button type="button" data-guest-quick-filter="${action}" class="guest-themed-filter${installation?.brand.artwork === false ? ' guest-filter-text' : ''}">${installation?.brand.artwork === false ? '' : brandPicture(art, 'filter')}<span>${label}</span></button>`).join('')}</div>` : '';
}

function filters(copy: Copy) {
  return `<details class="guest-filters" id="stay-explore-filters"><summary><span>${copy.filterDetails} <bdi data-guest-filter-count></bdi></span>${icon('chevron')}</summary><noscript><p class="guest-filter-hint">${copy.filtersNeedScript}</p></noscript><div class="guest-filter-fields" data-guest-js hidden>
    ${selectField('mood', copy.mood, [['any', copy.all], ...Object.entries(copy.category)])}
    ${selectField('budget', copy.budget, [['any', copy.all], ['free', copy.free], ['15', copy.under15], ['30', copy.under30], ['splurge', copy.splurge]])}
    ${selectField('duration', copy.duration, [['any', copy.all], ['quick', copy.quick], ['half', copy.half], ['full', copy.full]])}
    ${selectField('date', copy.dateFilter, [['any', copy.all], ['today', copy.tabs.today], ['upcoming', copy.upcoming], ['weekend', copy.weekend]])}
    ${selectField('company', copy.company, [['any', copy.all], ['solo', copy.solo], ['together', copy.together]])}
    ${selectField('setting', copy.setting, [['any', copy.all], ['indoor', copy.indoor], ['outdoor', copy.outdoor], ['after-work', copy.afterWork]])}
    ${selectField('access', copy.access, [['any', copy.all], ['step-free', copy.stepFree]])}
    ${selectField('scope', copy.scope, [['all', copy.allIdeas], ['saved', copy.saved], ['done', copy.done], ['skipped', copy.skipped]])}
    </div></details>`;
}

function activityRow(item: ActivityView, copy: Copy, locale: Locale, links: StayLinks, full = false) {
  const status = item.status === 'published_date' ? copy.dated : item.status === 'regular_hours' ? copy.regular : item.status === 'tentative' ? copy.tentativePlan : copy.needsCheck;
  const needsEvidenceRecheck = !item.fresh && (item.status === 'published_date' || item.status === 'regular_hours');
  const sources = item.sources.map((url, index) => externalLink(url, copy.source(index + 1), 'guest-text-link')).filter(Boolean);
  const evidence = item.priceCheckedOn !== item.hoursCheckedOn
    ? [[copy.priceChecked, item.priceCheckedOn], [copy.hoursChecked, item.hoursCheckedOn]] : [[copy.checked, item.checkedOn]];
  const travelTime = item.totalDuration[1] > item.duration[1] ? `<div><dt>${copy.withTravel}</dt><dd>${mixed(durationLabel(item.totalDuration, locale), locale)}</dd></div>` : '';
  const action = (kind: string, label: string) => `<button type="button" class="control" data-activity-action="${kind}" data-activity-id="${e(item.id)}" data-guest-js hidden${kind === 'draft' ? '' : ' aria-pressed="false"'}>${label}</button>`;
  return `<li class="guest-activity" id="activity-${e(item.id)}" data-activity="${e(item.id)}" tabindex="-1">
    <div class="guest-activity-intro"><span class="guest-activity-glyph" data-category="${e(item.category)}">${icon(item.category)}</span><div>
      <h2>${mixed(item.title, locale)}</h2>${activityMeta(item, copy, locale)}</div></div>
    <p class="guest-activity-pitch">${mixed(item.pitch, locale)}</p>
    <div class="guest-activity-status"><span>${status}${item.primaryDate ? ` · ${dateTime(item.primaryDate, locale, false)}` : ''}</span>${needsEvidenceRecheck ? `<span>${copy.recheckEvidence}</span>` : ''}</div>
    <div class="guest-actions guest-activity-actions">${action('draft', guideCopy(locale).planForDay)}${action('save', copy.save)}</div>
    ${!full ? `<a class="guest-text-link" href="${e(activityUrl(links, item, locale))}" data-guest-nav>${copy.activityDetails}${icon('arrow')}</a>` : `<div class="guest-activity-detail" id="activity-detail-${e(item.id)}">
      <dl class="guest-activity-facts"><div><dt>${copy.pricePerPerson}</dt><dd>${mixed(priceLabel(item, copy, locale), locale)}</dd></div><div><dt>${copy.partyPrice}</dt><dd>${mixed(partyLabel(item, copy, locale), locale)}</dd></div>
      ${item.price.sharedParking === null ? '' : `<div><dt>${copy.sharedParking}</dt><dd>${mixed(moneyLabel(item.price.sharedParking, locale, installationCurrency()), locale)}</dd></div>`}
      <div><dt>${copy.duration}</dt><dd>${mixed(durationLabel(item.duration, locale), locale)}</dd></div>${travelTime}</dl>
      ${item.priceNote ? `<p>${mixed(item.priceNote, locale)}</p>` : ''}${item.hours ? `<p>${mixed(item.hours, locale)}</p>` : ''}${item.travel ? `<p>${mixed(item.travel, locale)}</p>` : `<p>${copy.detailsTimeTravel}</p>`}
      ${item.location ? `<p>${mixed(item.location, locale)}</p>` : ''}${item.checks ? `<p>${mixed(item.checks, locale)}</p>` : `<p>${copy.recheck}</p>`}
      ${evidence.flatMap(([label, day]) => day ? [`<p>${label} · ${dateTime(day, locale, false)}</p>`] : []).join('')}
      <div class="guest-actions">${externalLink(item.mapUrl, copy.directions, 'control')}${sources.join('')}</div>
      <div class="guest-actions">${action('done', copy.doneActivity)}${action('skip', copy.skipActivity)}</div>
    </div>`}
  </li>`;
}

function explore(model: StaySnapshot, links: StayLinks, copy: Copy, installation?: InstallationConfig, idea?: string) {
  const local = model.phase !== 'away' && model.phase !== 'after';
  const activities = local ? model.activities : [];
  const selected = idea && activities.find(activity => activity.id === idea);
  if (selected) return `<div class="guest-heading" data-guest-focused-idea><h1>${copy.exploreHeading}</h1>
    ${navLink(links.explore, copy.exploreOptions, model.locale)}</div>
    <ul class="guest-activities guest-single-activity">${activityRow(selected, copy, model.locale, links, true)}</ul>${drafts(copy)}`;
  const labels = guideCopy(model.locale);
  return `<div class="guest-heading"><h1>${copy.exploreHeading}</h1></div>
    ${activities.length ? `<div class="guest-discovery"><label class="guest-search" data-guest-js hidden>${e(labels.activitySearch)}<input type="search" data-guest-search autocomplete="off"></label>${quickFilters(copy, model, installation)}${filters(copy)}
      <div class="guest-results-head"><output data-guest-result-count aria-live="polite">${e(copy.resultCount(activities.length))}</output><div class="guest-actions">
        <button type="button" class="control" data-guest-reset-filters hidden>${copy.reset}</button>
        </div></div>
      <p data-guest-empty hidden>${copy.noMatches} ${copy.noMatchesDetail}</p><ul class="guest-activities">${activities.map(item => activityRow(item, copy, model.locale, links)).join('')}</ul>
      <button type="button" class="control guest-more-ideas" data-guest-more-ideas hidden>${e(labels.showMoreIdeas)}</button></div>` : `<section class="guest-section guest-empty"><h2>${copy.noIdeas}</h2><p>${copy.noIdeasDetail}</p>${navLink(links.plan, copy.viewPlan, model.locale)}</section>`}
    ${model.phase === 'after' ? '' : drafts(copy)}
    ${activities.length ? `<details class="guest-device-choices" id="guest-device-choices" data-guest-js hidden>
      <summary>${copy.shortlist}${icon('chevron')}</summary><button type="button" class="control" data-guest-reset-local>${copy.clearLocal}</button></details>` : ''}`;
}

function home(model: StaySnapshot, links: StayLinks, copy: Copy, installation?: InstallationConfig) {
  if (!model.home.available || model.phase === 'after') return `<div class="guest-heading"><h1>${copy.afterTitle}</h1><p>${copy.afterDetail}</p>${navLink(links.plan, copy.viewPlan, model.locale)}</div>`;
  const sections = model.home.sections;
  const labels = guideCopy(model.locale);
  const sectionHtml = (section: typeof sections[number]) => `<p>${inlineText(section.body, model.locale, section.textLanguages?.body)}</p>${section.steps?.length ? `<ol class="guest-guide-steps">${section.steps.map((step, index) =>
    `<li><figure>${step.photo ? `<img src="${e(links.home)}/photos/${section.key}/${index}" alt="" loading="lazy" decoding="async">` : ''}<figcaption>${inlineText(step.text, model.locale, step.locale)}</figcaption></figure></li>`,
  ).join('')}</ol>` : ''}${section.links?.length ? `<div class="guest-actions">${section.links.map(link => ['hostContact', 'emergencyAndExit'].includes(section.key) ? privateContactLink(link.url, link.label) : externalLink(link.url, link.label, 'guest-text-link')).join('')}</div>` : ''}`;
  const consumed = new Set<string>();
  const findSection = (...keys: string[]) => {
    const section = sections.find(item => keys.includes(item.key));
    if (section) consumed.add(section.key);
    return section;
  };
  const primary = [
    { id: 'arrival', key: 'arrivalAndAccess', title: labels.arrival, glyph: 'home', fallback: `<p>${copy.arrivalHelp}</p>` },
    { id: 'bathroomLaundry', key: 'bathroomLaundry', title: labels.bathroom, glyph: 'laundry', fallback: `<p>${e(labels.checkWithHost)}</p>` },
    { id: 'foodAndKitchen', key: 'foodAndKitchen', title: labels.kitchen, glyph: 'kitchen', fallback: `<p>${e(labels.checkWithHost)}</p>` },
    { id: 'wifi', key: 'wifi', title: copy.wifi, glyph: 'wifi', fallback: `<p>${copy.wifiHelp}</p>` },
    { id: 'transport', key: 'transportAndParking', title: copy.transport, glyph: 'map', fallback: `<p>${copy.transportHelp}</p>` },
    { id: 'help', key: 'hostContact', title: copy.help, glyph: 'message', fallback: '' },
  ] as const;
  const published = primary.flatMap(row => {
    const section = findSection(row.key, row.id);
    return section || row.id === 'wifi' && model.home.wifi || row.id === 'arrival' || row.id === 'transport' || row.id === 'help' ? [{ row, section }] : [];
  });
  const primaryRows = published.map(({ row, section }) => {
    const entry = row.id === 'arrival' ? model.home.entry : undefined;
    const entryDate = entry && localDate(entry.from, model.timeZone);
    const entryTime = entry && clockParts(entry.from, model.timeZone, model.locale);
    const extra = row.id === 'wifi' && model.home.wifi
      ? `<a class="control guest-entry-link" href="${e(localizedPath(links.home + '/wifi', model.locale))}">${e(model.home.wifi.label)}${icon('arrow')}</a>`
      : row.id === 'help' ? hostContact(model, copy) : entry?.open
      ? `<a class="control guest-entry-link" href="${e(localizedPath(links.home + '/entry', model.locale))}">${e(labels.entryCode)}${icon('arrow')}</a>`
      : entryDate && entryTime ? `<p class="guest-muted">${e(labels.codeAvailableFrom)} ${dateTime(entryDate, model.locale, false)} · <bdi dir="ltr">${e(entryTime.clock)}</bdi> ${e(entryTime.period)}</p>` : '';
    const metro = row.id === 'transport' && model.services.laMetro ? externalLink('https://www.metro.net/riding/', copy.laMetro, 'guest-text-link') : '';
    const local = row.id === 'transport' && model.area ? `<div class="guest-actions">${['groceries', 'pharmacies'].map(kind => externalLink(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${kind} ${model.area}`)}`, kind === 'groceries' ? copy.groceries : copy.pharmacies, 'guest-text-link')).join('')}</div>` : '';
    return `<section class="guest-guide-row" id="guest-home-${row.id}" tabindex="-1"><span class="guest-guide-icon">${icon(row.glyph)}</span><div><h2>${e(section?.title ?? row.title)}</h2>${section ? sectionHtml(section) : row.fallback}${extra}${metro}${local}</div></section>`;
  }).join('');
  const departure = findSection('checkout', 'departure');
  const emergency = findSection('emergencyAndExit', 'emergency');
  const hasUsEmergency = model.services.usEmergency;
  return `<div class="guest-heading guest-home-heading shared-cover">${shareScene('guest', 'shared-cover-scene', installation)}<div class="shared-cover-copy"><h1>${copy.homeHeading}</h1><p>${inlineText(model.area || copy.homeDetail, model.locale, model.textLanguages?.area)}</p></div></div>
    <nav class="guest-home-index" aria-label="${e(copy.confirmedHome)}">${published.map(({ row, section }) => `<a href="#guest-home-${row.id}">${icon(row.glyph)}${e(section?.title ?? row.title)}</a>`).join('')}${emergency || hasUsEmergency ? `<a href="#guest-home-emergency">${icon('message')}${e(copy.emergency)}</a>` : ''}</nav>
    <div class="guest-guide" aria-label="${copy.confirmedHome}">${primaryRows}
    ${sections.filter(section => !consumed.has(section.key)).map(section => `<section class="guest-guide-row"><span class="guest-guide-icon">${icon('home')}</span><div><h2>${e(section.title)}</h2>${sectionHtml(section)}</div></section>`).join('')}
    ${emergency || hasUsEmergency ? `<section class="guest-guide-row" id="guest-home-emergency" tabindex="-1"><span class="guest-guide-icon">${icon('message')}</span><div><h2>${e(emergency?.title ?? copy.emergency)}</h2>${emergency ? sectionHtml(emergency) : ''}${hasUsEmergency ? `<p>${copy.emergencyHelp}</p><div class="guest-actions"><a class="control" href="tel:911">${copy.emergencyCall}</a>${externalLink('https://www.911.gov/calling-911/', copy.emergencySource, 'guest-text-link')}</div>` : ''}</div></section>` : ''}
    <section class="guest-guide-row guest-departure"><span class="guest-guide-icon">${icon('travel')}</span><div><h2>${e(departure?.title ?? copy.departureChecklist)}</h2><p>${departureLabel(model, copy)}</p>${departure ? sectionHtml(departure) : ''}<ul>${copy.departureTasks.map(task => `<li>${e(task)}</li>`).join('')}</ul></div></section>
  </div>`;
}

export function renderEntry(entry: GuestEntry | undefined, base: string, locale: Locale, origin?: string, installation?: InstallationConfig) {
  const copy = guideCopy(locale);
  const title = resolveContent(entry?.label, locale, authoredFallbackLocale());
  const brand = brandTitle(locale, 'guest', installation);
  return `<!doctype html><html lang="${e(locale)}" dir="${displayDirection(locale)}"${presentationAttributes(installation)}><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="color-scheme" content="light dark">
  <title>${e(copy.entryCode)} · ${e(brand)}</title>${brandHead(locale, origin, 'guest', installation)}<link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/stay.css"></head>
  <body><main class="guest-frame guest-main guest-entry"><a class="guest-text-link" href="${e(localizedPath(base + '/home', locale, '#guest-home-arrival'))}">${e(copy.backToGuide)}</a>
  <h1>${title ? inlineText(title.text, locale, title.locale) : e(copy.entryCode)}</h1><p>${e(entry ? copy.entryHelp : copy.entryClosed)}</p>
  ${entry ? `<p class="guest-access-code" dir="ltr"><code>${e(entry.code)}</code></p>` : ''}</main><script src="/ui/guest-entry.js" type="module"></script></body></html>`;
}

export function renderWifi(wifi: GuestWifi, base: string, locale: Locale, origin?: string, installation?: InstallationConfig) {
  const copy = guideCopy(locale);
  const brand = brandTitle(locale, 'guest', installation);
  const label = resolveContent(wifi.label, locale, authoredFallbackLocale());
  const instructions = resolveContent(wifi.instructions, locale, authoredFallbackLocale());
  return `<!doctype html><html lang="${e(locale)}" dir="${displayDirection(locale)}"${presentationAttributes(installation)}><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="color-scheme" content="light dark">
  <title>${e(label?.text ?? stayCopy(locale).wifi)} · ${e(brand)}</title>${brandHead(locale, origin, 'guest', installation)}<link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/stay.css"></head>
  <body><main class="guest-frame guest-main guest-entry"><a class="guest-text-link" href="${e(localizedPath(base + '/home', locale, '#guest-home-wifi'))}">${e(copy.backToGuide)}</a>
  <h1>${icon('wifi')} <bdi dir="auto">${e(wifi.network)}</bdi></h1>
  <p>${instructions ? inlineText(instructions.text, locale, instructions.locale) : ''}</p>
  <p class="guest-access-code guest-wifi-password" dir="ltr"><input type="text" readonly spellcheck="false" autocomplete="off" aria-label="${e(label?.text ?? stayCopy(locale).wifi)}" value="${e(wifi.password)}" data-guest-wifi-password></p></main><script src="/ui/guest-entry.js" type="module"></script></body></html>`;
}

function documentData(model: StaySnapshot, copy: Copy, tab: StayTab) {
  const activities = tab === 'home' ? [] : model.activities;
  const localizedText = (value: string) => isolateMixedText(value, model.locale);
  const pack = runtimePack(model.locale);
  const planner = pack ? Object.fromEntries(Object.entries(pack.messages)
    .filter(([key]) => key.startsWith('planner.')).map(([key, value]) => [key.slice('planner.'.length), value])) : undefined;
  const guide = guideCopy(model.locale);
  const availabilityDates = model.hostBusy.flatMap(block => {
    const first = localDate(block.start, model.timeZone);
    const last = localDate(Date.parse(block.end) - 1, model.timeZone);
    const windows = [];
    for (let date = first < model.today ? model.today : first; date <= last; date = nextDate(date)) {
      windows.push({ date,
        start: date === first ? clockMinute(zonedDateTime(block.start, model.timeZone).slice(11, 16)) ?? 0 : 0,
        end: date === last ? clockMinute(zonedDateTime(block.end, model.timeZone).slice(11, 16)) || 1440 : 1440,
      });
    }
    return windows;
  });
  return JSON.stringify({ planner, labels: { deviceDraft: guide.deviceDraft, settleTime: guide.settleTime, optionalTime: guide.optionalTime, timeConflict: guide.timeConflict }, busy: availabilityDates, displayLocale: displayLocale(model.locale), activities: activities.map(activity => ({
    id: activity.id,
    title: activity.title,
    draftTitle: localizedText(activity.title),
    search: [activity.title, activity.pitch, activity.area].join(' '),
    tags: [activity.category, ...activity.tags],
    amount: activity.price.admission,
    minutes: activity.duration[1],
    totalMinutes: activity.totalDuration[1],
    effort: activity.effort === 'half_day' ? 'half' : activity.effort === 'full_day' ? 'full' : 'quick',
    indoor: activity.indoor,
    solo: activity.solo,
    accessible: activity.accessible === true,
    afterWork: activity.afterWorkDates.length > 0,
    afterWorkDates: activity.afterWorkDates,
    hostCheckDates: activity.hostCheckDates,
    dates: activity.dates,
    window: activity.hours && localizedText(activity.hours),
    cost: localizedText(priceLabel(activity, copy, model.locale)),
    addOns: activity.priceNote ? [localizedText(activity.priceNote)] : [],
    partyTotal: localizedText(partyLabel(activity, copy, model.locale)),
    returnNote: activity.travel && localizedText(activity.travel),
  })), confirmed: model.confirmed.flatMap(item => item.activityId ? [{ id: item.activityId, date: item.date, status: item.planStatus }] : []),
  away: model.trips.map(trip => ({ start: trip.snapshot.startDate, end: trip.snapshot.endDate })),
  availability: model.availability.map(({ date, status }) => ({ date, state: status })),
  }).replaceAll('<', '\\u003c');
}

export function renderStay(model: StaySnapshot, links: StayLinks, tab: StayTab, origin?: string, installation?: InstallationConfig, idea?: string) {
  const { locale } = model;
  const copy = stayCopy(locale);
  const displayed = model.phase === 'after' ? tabs.filter(tab => tab === 'today' || tab === 'plan') : tabs;
  const renderTab = { today, plan, explore, home }[tab];
  const checked = model.trips.map(({ snapshot }) => snapshot.live.lastChecked).filter(Boolean).sort().at(-1) ?? '';
  const body = renderTab(model, links, copy, installation, idea);
  const brand = brandTitle(locale, 'guest', installation);
  return `<!doctype html><html lang="${locale}" dir="${displayDirection(locale)}"${presentationAttributes(installation)}><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="robots" content="noindex, nofollow, noarchive"><meta name="referrer" content="no-referrer"><meta name="color-scheme" content="light dark"><meta name="theme-color" content="#f7f5ee" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#141d18" media="(prefers-color-scheme: dark)">${brandHead(locale, origin, 'guest', installation)}<title>${copy.tabs[tab]} · ${e(brand)}</title>
    <link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/stay.css"><script type="module" src="/ui/stay.js"></script></head><body>
    <div class="guest-hub" data-guest-hub data-preference-key="${e(model.preferenceKey)}" data-today="${e(model.today)}" data-start="${e(model.startDate)}" data-end="${e(model.endDate)}" data-phase="${e(model.phase)}" data-tab="${tab}" data-revision="${e(model.revision)}" data-checked="${e(checked)}">
      <a class="skip" href="#guest-main">${copy.skip}</a>
      <header class="site-header guest-header"><div class="guest-frame guest-header-inner">
        <a class="wordmark guest-brand" href="${e(localizedPath(links.today, locale))}" data-guest-nav>${brandIdentity(brand, inlineText(brand, locale), installation)}</a>
        <nav class="guest-nav" aria-label="${copy.stayNav}" data-tab-count="${displayed.length}">${displayed.map(id => `<a href="${e(localizedPath(links[id], locale))}" data-guest-nav${tab === id ? ' aria-current="page"' : ''}>${icon(id)}<span>${copy.tabs[id]}</span></a>`).join('')}</nav>
        ${languageSwitch({ locale, label: copy.language, href: (selected) => localizedPath(links[tab], selected, idea ? `&idea=${encodeURIComponent(idea)}` : ''), control: 'guest-language', className: 'guest-language', installation })}
      </div></header>
      <main class="guest-frame guest-main" id="guest-main" tabindex="-1"><div class="guest-network" data-guest-offline hidden><p>${copy.offline}</p><a href="${e(localizedPath(links[tab], locale))}" data-guest-nav>${copy.retry}</a></div><p class="guest-network" data-guest-ephemeral hidden>${copy.storage}</p><span class="sr-only" data-guest-feedback role="status"></span>${body}</main>
      <script type="application/json" id="guest-interaction">${documentData(model, copy, tab)}</script>
    </div></body></html>`;
}
