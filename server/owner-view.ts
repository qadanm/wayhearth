import { homeKeys, type HomeKey } from '../src/stay/model.ts';
import { guidePhoto, maxGuideSteps } from '../src/stay/guide.ts';
import { guideCopy } from '../src/stay/guide-copy.ts';
import { stayCopy } from '../src/stay/copy.ts';
import { localClockValue } from '../src/trip-collaboration.ts';
import { localeFontLink } from '../src/i18n/font-assets.ts';
import { presentationAttributes } from '../src/presentation.ts';
import type { InstallationConfig } from '../src/installation.ts';
import type { Locale, Localized, PublicItem, Seed } from '../src/model.ts';
import type { HomeProfile, StayImport } from '../src/stay/model.ts';
import { brandIcon, brandIcons, brandIdentity, brandPicture, inviteImage } from '../src/brand.ts';
import { localDate } from '../src/dates.ts';
import { resolveContent } from '../src/i18n/content.ts';
import { localDateLabel, localTimeLabel } from '../src/i18n/format.ts';
import { interactionCopy, interactionLocale, interactionMessageLocale } from '../src/i18n/trip-interaction.ts';
import { packPresentation } from '../src/i18n/runtime.ts';
import { escapeHtml as escape, inlineText, interactionText, nextItem, tripDateFact } from '../src/view.ts';
import type { OwnerCopy } from './owner-copy.ts';
import type { organizerToday } from './owner-trip.ts';
import { translationField } from './owner-records.ts';
import type { Fields, library, linkList, Modules, RecipientPreview, RecordKind, RecordType } from './owner-records.ts';

type Library = Awaited<ReturnType<typeof library>>;
type Links = Awaited<ReturnType<typeof linkList>>;
export interface OwnerView {
  locale: Locale;
  copy: OwnerCopy;
  brand: string;
  modules: Modules;
  enabledLocales: readonly Locale[];
  fallbackLocale?: Locale;
  installation?: InstallationConfig;
  languageHref?: (locale: Locale) => string;
}
export interface EditorDraft {
  kind: RecordKind;
  content: string;
  version?: string;
  validated?: string;
  stay?: string;
}

function label(text: string, name: string, type = 'text', value = '', required = true, max = 170) {
  return `<label>${escape(text)}<input type="${type}" name="${name}" value="${escape(value)}"${required ? ' required' : ''} maxlength="${max}"></label>`;
}

export function hidden(name: string, value: string) {
  return `<input type="hidden" name="${name}" value="${escape(value)}">`;
}

export function form(csrf: string, content: string, className = '') {
  return `<form method="post" action="/owner"${className ? ` class="${className}"` : ''}>${hidden('csrf', csrf)}${content}</form>`;
}

function submit(text: string, action: string, primary = false) {
  return `<button class="control${primary ? ' owner-primary' : ''}" type="submit" name="action" value="${action}">${escape(text)}</button>`;
}

function ownerArt(view: OwnerView) {
  return view.installation?.brand.artwork === false ? '' : brandPicture('welcome');
}

export function shell(view: OwnerView, body: string, csrf?: string, feedback?: { kind: 'status' | 'alert'; text: string }) {
  const { locale, copy, brand, installation, languageHref, enabledLocales } = view;
  const switcher = languageHref && enabledLocales.length > 1 ? `<nav class="lang-switch owner-languages" aria-label="${escape(copy.title)}">${enabledLocales.map(tag => {
    const { nativeName, direction } = packPresentation(tag);
    return `<a href="${escape(languageHref(tag))}" lang="${escape(tag)}" dir="${direction}"${tag === locale ? ' aria-current="true"' : ''}>${escape(nativeName)}</a>`;
  }).join('')}</nav>` : '';
  const theme = installation?.brand.lightAccent || installation?.brand.darkAccent ? '<link rel="stylesheet" href="/ui/installation-theme.css">' : '';
  return `<!doctype html><html lang="${escape(locale)}" dir="${packPresentation(locale).direction}"${presentationAttributes(installation)}>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="color-scheme" content="light dark">
<title>${escape(copy.title)} · ${escape(brand)}</title><link rel="stylesheet" href="/ui/style.css"><link rel="stylesheet" href="/ui/owner.css"><link rel="stylesheet" href="/ui/interaction.css">${theme}${localeFontLink(locale)}${brandIcons(installation)}</head>
<body><header class="owner-header"><div class="owner-frame"><a class="owner-brand" href="/owner">${brandIdentity(brand, inlineText(brand, locale), installation)}</a><div class="owner-header-actions">${switcher}${csrf ? form(csrf, submit(copy.signOut, 'sign-out')) : ''}</div></div></header><main class="owner-frame">
${feedback ? `<p class="owner-feedback" role="${feedback.kind}">${escape(feedback.text)}</p>` : ''}${body}</main></body></html>`;
}

export function signIn(view: OwnerView, error?: string) {
  const { copy } = view;
  return shell(view, `<section class="owner-sign-in"><div class="owner-sign-in-intro brand-heading"><div class="brand-heading-copy"><h1>${copy.setup}</h1><p>${copy.credentialHelp}</p></div>${ownerArt(view)}</div>
  <form method="post" action="/owner"><label>${copy.credential}<input type="password" autocomplete="current-password" name="key" required maxlength="256"></label>${submit(copy.signIn, 'sign-in', true)}</form></section>`,
  undefined, error ? { kind: 'alert', text: error } : undefined);
}

function translations(view: OwnerView, title: string, input: string, required = true, values: Fields = {}, multiline = false) {
  const { copy, enabledLocales } = view;
  const fields = enabledLocales.map((locale) => {
    const name = translationField(input, locale);
    const { nativeName, direction } = packPresentation(locale);
    const caption = enabledLocales.length === 1 ? escape(title) : locale === 'en' ? escape(copy.english)
      : `<bdi lang="${escape(locale)}" dir="${direction}">${escape(nativeName)}</bdi>`;
    const isRequired = required && (!view.fallbackLocale || view.fallbackLocale === locale);
    const attributes = `name="${escape(name)}" lang="${escape(locale)}" dir="${direction}"${isRequired ? ' required' : ''}`;
    const value = escape(values[name] ?? '');
    return `<label>${caption}${multiline ? `<textarea ${attributes} rows="4" maxlength="1100">${value}</textarea>`
      : `<input type="text" ${attributes} value="${value}" maxlength="170">`}</label>`;
  }).join('');
  return enabledLocales.length === 1 ? fields : `<fieldset><legend>${escape(title)}</legend><div class="owner-fields">${fields}</div></fieldset>`;
}

export function startForm(view: OwnerView, csrf: string, kind: 'trip' | 'stay', zone: string, values: Fields = {}) {
  const { copy } = view;
  return `<section><h1>${kind === 'trip' ? copy.newTrip : copy.newStay}</h1><p>${copy.privacy}</p>${form(csrf,
    hidden('kind', kind) + translations(view, kind === 'trip' ? copy.planName : copy.stayName, 'title', true, values)
    + (kind === 'stay' ? translations(view, copy.guestName, 'guest', true, values) + translations(view, copy.area, 'area', true, values) : '')
    + `<div class="owner-fields">${label(copy.firstDay, 'start', 'date', values.start)}${label(copy.lastDay, 'end', 'date', values.end)}</div>`
    + label(copy.zone, 'zone', 'text', values.zone ?? zone) + (kind === 'trip' ? translations(view, copy.firstEvent, 'event', false, values) + `<p>${copy.firstEventHelp}</p>` : '')
    + submit(copy.save, 'create', true))}</section>`;
}

type EditorFeedback = { kind: 'status' | 'alert'; text: string };

export function stayGuidePath(id: string, locale: Locale, topic?: string) {
  return '/owner/stay-guide?' + new URLSearchParams({ kind: 'stay', id, lang: locale, ...(topic ? { section: topic } : {}) });
}

export function newGuidePage(view: OwnerView, csrf: string, saved?: { guide: HomeProfile; revision: string; guest?: boolean }, chosen?: string,
  input?: Fields, feedback?: EditorFeedback) {
  const { copy } = view;
  const labels = guideCopy(view.locale);
  const stayLabels = stayCopy(view.locale);
  const sectionLabels: Record<HomeKey, string> = {
    arrivalAndAccess: labels.arrival, wifi: stayLabels.wifi, sleepAndAmenities: stayLabels.sleep, bathroomLaundry: labels.bathroom,
    foodAndKitchen: labels.kitchen, transportAndParking: stayLabels.transport, dayToDay: labels.everyDay,
    hostContact: stayLabels.help, emergencyAndExit: stayLabels.emergency, checkout: stayLabels.departureChecklist,
  };
  const key = homeKeys.find(value => value === chosen) ?? 'arrivalAndAccess';
  const savedSection = saved?.guide.sections.find(({ key: section }) => key === section);
  const identity = saved ? hidden('id', saved.guide.id) + hidden('version', saved.revision) : '';
  const guest = saved?.guest === true;
  const submitted = (prefix: string, previous?: Localized) => input ?? (previous ? valueFields(prefix, previous) : undefined);
  const tabs = saved ? `<nav class="owner-guide-topics" aria-label="${escape(labels.guideSection)}">${homeKeys.map(topic => {
    const existing = saved.guide.sections.find(section => section.key === topic);
    const title = existing && resolveContent(existing.title, view.locale, view.fallbackLocale)?.text;
    return `<a href="${escape(guest ? stayGuidePath(saved.guide.id, view.locale, topic) : '/owner/basics?' + new URLSearchParams({kind:'guide', id:saved.guide.id, section:topic, lang:view.locale}))}"${topic === key ? ' aria-current="page"' : ''}>${escape(title ?? sectionLabels[topic])}</a>`;
  }).join('')}</nav>` : '';
  const steps = Array.from({ length: maxGuideSteps }, (_, index) => {
    const step = savedSection?.steps?.[index];
    const title = `${labels.step} ${new Intl.NumberFormat(view.locale).format(index + 1)}`;
    const photo = input?.['photo' + index] ?? '';
    const validPhoto = photo && guidePhoto(photo) ? photo : '';
    const open = input && (validPhoto || view.enabledLocales.some(locale => input[translationField('step' + index, locale)]));
    return `<details class="owner-guide-step"${open ? ' open' : ''}><summary>${escape(title)}${step?.photo ? ` · ${escape(labels.savedPhoto)}` : ''}</summary>
      ${translations(view, title, 'step' + index, false, submitted('step' + index, step?.text), true)}
      <label>${escape(labels.photo)}<input type="file" accept="image/*" data-guide-file></label>
      ${hidden('photo' + index, validPhoto)}
      ${step?.photo ? `<label class="owner-checkbox"><input type="checkbox" name="removePhoto${index}"${input?.['removePhoto' + index] === 'on' ? ' checked' : ''}>${escape(labels.removePhoto)}</label>` : ''}
      </details>`;
  }).join('');
  return shell(view, `<a class="owner-back" href="/owner">${copy.back}</a><section><h1>${guest ? escape(labels.editGuestGuide) : saved ? copy.guide : copy.newGuide}</h1>
    <p>${escape(guest ? labels.privateGuideHelp : labels.arrivalGuide)}</p>${tabs}
    ${form(csrf, hidden('kind', guest ? 'stay' : 'guide') + hidden('section', key) + hidden('editSteps', 'on') + identity
    + translations(view, copy.guideTitle, 'title', true, submitted('title', savedSection?.title))
    + translations(view, sectionLabels[key], 'notes', true, submitted('notes', savedSection?.body), true)
    + `<p>${escape(labels.guidePhotoHelp)}</p>` + steps + `<p role="alert" data-guide-photo-error hidden>${escape(labels.photoFailed)}</p>`
    + submit(copy.save, guest ? 'save-guest-guide' : 'create-guide', true), 'owner-guide-form')}</section>
     ${saved && !guest ? `<p><a href="/owner/edit?kind=guide&amp;id=${encodeURIComponent(saved.guide.id)}">${copy.advanced}</a></p>` : ''}
    <script src="/ui/guide-editor.js" type="module"></script>`, csrf, feedback);
}

function valueFields(prefix: string, value: Localized): Fields {
  return Object.fromEntries(Object.entries(value).map(([locale, text]) => [translationField(prefix, locale), text]));
}

const translationAttribute = (locale?: Locale) => locale ? ` lang="${escape(locale)}" dir="${packPresentation(locale).direction}"` : '';

export function basicsPage(view: OwnerView, csrf: string, kind: 'trip' | 'stay', id: string, version: string, data: RecordType, guides: Library, input?: Fields, feedback?: EditorFeedback) {
  const { copy, locale, fallbackLocale } = view;
  const info = hidden('kind', kind) + hidden('id', id) + hidden('version', version);
  const headings = `<a class="owner-back" href="/owner">${copy.back}</a><h1>${kind === 'trip' ? copy.tripDetails : copy.stayDetails}</h1>`;
  const advanced = `<p><a class="control" href="/owner/edit?kind=${kind}&amp;id=${encodeURIComponent(id)}">${copy.advanced}</a></p>`;
  if (kind === 'trip') {
    const trip = data as Seed;
    const dateFields = trip.audiences.map(({ id, greeting, travelDatesLabel }) => {
      const name = id === 'friends' ? interactionCopy(locale).friends : resolveContent(greeting, locale, fallbackLocale)?.text ?? id;
      const prefix = 'travelDatesLabel.' + id;
      return translations(view, name, prefix, false, input ?? valueFields(prefix, travelDatesLabel ?? {}));
    }).join('');
    const selected = `<label>${copy.view}<select name="role">${trip.audiences.map(({ id, greeting }) => {
      const value = resolveContent(greeting, locale, fallbackLocale);
      return `<option value="${escape(id)}"${id === 'traveler' ? ' selected' : ''}${translationAttribute(value?.locale)}>${escape(value?.text ?? id)}</option>`;
    }).join('')}</select></label>`;
    return shell(view, headings + `<section>${form(csrf, info + translations(view, copy.planName, 'title', true, input ?? valueFields('title', trip.trip.title))
    + translations(view, guideCopy(locale).friendsTitle, 'friendsTitle', false, input ?? (trip.trip.friendsTitle && valueFields('friendsTitle', trip.trip.friendsTitle)))
    + `<details class="owner-date-labels"${input ? ' open' : ''}><summary>${interactionText(locale, 'dateLabels')}</summary><p>${interactionText(locale, 'dateLabelsHelp')}</p>${dateFields}</details>`
    + submit(copy.save, 'basics', true))}</section>
    <section><h2>${copy.addPlan}</h2>${form(csrf, info + translations(view, copy.firstEvent, 'event')
    + label(copy.activityDate, 'day', 'date', trip.trip.travelStartLocalDate) + selected
    + `<label class="owner-checkbox"><input type="checkbox" name="optional">${copy.optionalDay}</label>` + submit(copy.addPlan, 'new-day-plan', true))}</section>` + advanced, csrf, feedback);
  }
  const { stay, member } = data as StayImport;
  const guide = guideCopy(locale);
  const entry = member.entry;
  const entryForm = `<details class="owner-guide-step"><summary>${escape(guide.entryTitle)}</summary>${form(csrf, info
    + translations(view, guide.entryName, 'entryLabel', true, entry && valueFields('entryLabel', entry.label))
    + label(guide.entryCode, 'entryCode', 'password', '', !entry, 24)
    + (entry ? `<p>${escape(guide.existingEntry)}</p>` : '')
    + label(guide.revealFrom, 'entryFrom', 'datetime-local', entry && localClockValue(entry.from, stay.timeZone))
    + label(guide.revealUntil, 'entryUntil', 'datetime-local', entry && localClockValue(entry.until, stay.timeZone))
    + `<p><bdi>${escape(stay.timeZone)}</bdi></p>`
    + (entry ? `<label class="owner-checkbox"><input type="checkbox" name="clearEntry">${escape(guide.clearEntry)}</label>` : '')
    + submit(copy.save, 'save-entry'))}</details>`;
  const busyRow = (row: string, block?: NonNullable<typeof stay.busy>[number]) => {
    const submitted = input?.row === row;
    const start = submitted ? input?.busyStart : block && localClockValue(block.start, stay.timeZone);
    const end = submitted ? input?.busyEnd : block && localClockValue(block.end, stay.timeZone);
    const summary = block ? `${localDateLabel(localDate(block.start, stay.timeZone), locale, 'long')} · ${localTimeLabel(block.start, stay.timeZone, locale)} – ${localTimeLabel(block.end, stay.timeZone, locale)}` : guide.addBusy;
    return `<details class="owner-busy-row"${submitted ? ' open' : ''}><summary>${escape(summary)}${block?.label ? ` · ${escape(resolveContent(block.label, locale, view.fallbackLocale)?.text ?? '')}` : ''}</summary>
      ${form(csrf, info + hidden('row', row)
        + label(guide.busyStart, 'busyStart', 'datetime-local', start)
        + label(guide.busyEnd, 'busyEnd', 'datetime-local', end)
        + `<div class="owner-actions">${submit(copy.save, 'save-busy-row', true)}${block ? `<button class="control" type="submit" name="action" value="remove-busy-row" formnovalidate>${escape(guide.removeBusy)}</button>` : ''}</div>`)}
      </details>`;
  };
  const busyForm = `<details class="owner-guide-step" id="host-busy"${input?.action?.includes('busy') ? ' open' : ''}><summary>${escape(guide.busyWindows)}</summary>
    <p><bdi>${escape(stay.timeZone)}</bdi></p>${(stay.busy ?? []).map((block, index) => busyRow(String(index), block)).join('')}${busyRow('new')}
    <details class="owner-busy-row"${input?.busy !== undefined ? ' open' : ''}><summary>${escape(guide.importBusy)}</summary>
      <p>${escape(guide.busyImport)}</p>${form(csrf, info
        + `<label>${escape(guide.busyIntervals)}<textarea name="busy" rows="6" required dir="ltr" spellcheck="false">${escape(input?.busy ?? JSON.stringify(stay.busy ?? [], null, 2))}</textarea></label>`
        + submit(copy.save, 'save-busy'))}</details></details>`;
  const selected = `<label>${copy.chooseGuide}<select name="guide"><option value="">${copy.noGuide}</option>${guides.filter((guide) => guide.kind === 'guide').map((guide) =>
    `<option value="${escape(guide.id)}"${guide.id === stay.homeProfileId ? ' selected' : ''}${translationAttribute(guide.nameLocale)}>${escape(guide.name)}</option>`).join('')}</select></label>`;
  return shell(view, headings + `<section>${form(csrf, info
    + translations(view, copy.stayName, 'title', true, valueFields('title', stay.title))
    + translations(view, copy.guestName, 'guest', true, valueFields('guest', member.displayName))
    + translations(view, copy.area, 'area', true, valueFields('area', stay.area))
    + label(guide.countryCode, 'countryCode', 'text', stay.countryCode ?? '', false, 2)
    + `<label>${escape(guide.transitGuide)}<select name="transitGuide"><option value="">${escape(guide.autoTransit)}</option><option value="la-metro"${stay.transitGuide === 'la-metro' ? ' selected' : ''}>${escape(stayCopy(locale).laMetro)}</option><option value="none"${stay.transitGuide === 'none' ? ' selected' : ''}>${escape(guide.noTransit)}</option></select></label>`
    + selected + submit(copy.save, 'basics', true))}
    <p><a class="control" href="${escape(stayGuidePath(id, locale))}">${escape(guide.editGuestGuide)}</a></p></section>` + entryForm + busyForm + advanced, csrf, feedback);
}

function displayKind(copy: OwnerCopy, kind: RecordKind) {
  if (kind === 'activities') return copy.venueNotes;
  return copy[kind];
}

export function libraryPage(view: OwnerView, csrf: string, records: Library, links: Links, feedback?: string, today?: Awaited<ReturnType<typeof organizerToday>>) {
  const { copy, modules } = view;
  const interaction = interactionCopy(view.locale);
  const row = ({ kind, id, name, nameLocale }: Library[number]) => {
    const edit = `<a class="control" href="/owner/basics?kind=${kind}&amp;id=${encodeURIComponent(id)}">${kind === 'trip' ? copy.tripDetails : copy.edit}</a>`;
    const title = `<div><span class="owner-subtitle">${displayKind(copy, kind)}</span><strong>${inlineText(name, view.locale, nameLocale)}</strong></div>`;
    return kind === 'trip' ? `<li class="owner-trip-row">${title}
      <a class="control owner-primary" href="/owner/trip?kind=trip&amp;id=${encodeURIComponent(id)}" lang="${interactionLocale(view.locale)}">${escape(interaction.tripPlan)}</a></li>` :
      `<li>${title}<div class="owner-actions">${edit}${kind === 'stay' ? form(csrf, hidden('kind', kind) + hidden('id', id) + submit(copy.preview, 'preview')) : ''}</div></li>`;
  };
  const linkRows = links.map((link) => {
    const target = records.find((item) => item.kind === link.kind && item.id === link.target);
    const audience = target?.audiences.find((entry) => entry.id === link.role);
    return `<li><div><strong><bdi${translationAttribute(target?.nameLocale)}>${escape(target?.name ?? displayKind(copy, link.kind))}</bdi>${audience ? ` · <bdi${translationAttribute(audience.labelLocale)}>${escape(audience.label)}</bdi>` : ''}</strong><span class="owner-subtitle">${escape(copy.ref)} <bdi>${link.reference}</bdi> · ${copy.expires} <bdi>${escape(link.expires.slice(0, 10))}</bdi>${link.revoked ? ` · ${copy.inactive}` : ''}</span></div>
      ${link.revoked ? '' : form(csrf, hidden('kind', link.kind) + hidden('reference', link.reference) + submit(copy.revoke, 'confirm-revoke'))}</li>`;
  }).join('');
  const next = today?.next;
  const entry = next ? resolveContent(next.title, view.locale, view.fallbackLocale) : undefined;
  const active = next ? resolveContent(next.trip, view.locale, view.fallbackLocale) : undefined;
  const lead = next && entry ? `<section class="workbench-next owner-today" lang="${interactionLocale(view.locale)}">
    <h2>${escape(interaction.upNext)}</h2><strong>${inlineText(entry.text, view.locale, entry.locale)}</strong>
    <p>${escape(localDateLabel(localDate(next.start,next.zone),view.locale))} · ${escape(localTimeLabel(next.start,next.zone,view.locale))}
    ${active ? ' · ' + inlineText(active.text,view.locale,active.locale) : ''}</p>
    <a class="control" href="/owner/trip?kind=trip&amp;id=${encodeURIComponent(next.tripId)}">${escape(interaction.goToTrip)}</a></section>` : '';
  const inbox = today?.requests.length ? `<section><h2 lang="${interactionLocale(view.locale)}">${escape(interaction.attention)}</h2>
    <ul class="owner-list">${today.requests.map(request => {
      const trip = records.find(record => record.kind === 'trip' && record.id === request.tripId);
      return trip ? `<li><div><strong>${inlineText(trip.name,view.locale,trip.nameLocale)}</strong></div>
        <a class="control" href="/owner/trip?kind=trip&amp;id=${encodeURIComponent(trip.id)}#inbox">${escape(interaction.inbox)} · ${request.total}</a></li>` : '';
    }).join('')}</ul></section>` : '';
  const create = `<div class="owner-actions owner-create">
    ${modules.trips ? `<a class="control${records.length ? '' : ' owner-primary'}" href="/owner/new?kind=trip">${copy.newTrip}</a>` : ''}
    ${modules.stays ? `<a class="control${records.length ? '' : ' owner-primary'}" href="/owner/new?kind=stay">${copy.newStay}</a>` : ''}
    ${modules.stays ? `<a class="control" href="/owner/new?kind=guide">${copy.newGuide}</a>` : ''}
    </div>`;
  return shell(view, `<div class="owner-masthead brand-heading"><div class="brand-heading-copy"><h1>${copy.title}</h1>
    ${records.length ? '' : `<p>${copy.empty}</p>${create}`}</div>${ownerArt(view)}</div>
    ${lead}${inbox}
    ${records.length ? `<section class="owner-library"><div class="owner-heading"><h2>${copy.library}</h2>${create}</div><ul class="owner-list">${records.map(row).join('')}</ul></section>` : ''}
    <section><h2>${copy.links}</h2>${links.length ? `<p>${copy.revokeWarning}</p><ul class="owner-list">${linkRows}</ul>` : `<p>${copy.noLinks}</p>`}</section>
    <details class="owner-advanced"><summary>${copy.expert}${brandIcon('chevron')}</summary><div class="owner-actions">
    ${(Object.keys({ trip: 1, stay: 1, guide: 1, activities: 1, outing: 1 }) as RecordKind[]).filter(kind => kind === 'trip' ? modules.trips : modules.stays)
      .map(kind => `<a class="control" href="/owner/edit?kind=${kind}">${displayKind(copy, kind)}</a>`).join('')}</div></details>`,
    csrf, feedback ? { kind: 'status', text: feedback } : undefined);
}

export function editor(view: OwnerView, csrf: string, draft: EditorDraft, feedback?: { kind: 'status' | 'alert'; text: string }) {
  const { copy } = view;
  const operational = draft.kind === 'activities' || draft.kind === 'outing';
  const action = operational ? submit(copy.publish, 'operational', true) : submit(copy.inspect, 'validate', !draft.version);
  return shell(view, `<a class="owner-back" href="/owner">${copy.back}</a><h1>${displayKind(copy, draft.kind)}</h1><p>${copy.editHelp}</p><p>${copy.privacy}</p>${form(csrf,
    hidden('kind', draft.kind) + (draft.version ? hidden('version', draft.version) : '') + (draft.validated ? hidden('validated', draft.validated) : '')
    + (draft.kind === 'outing' ? label(copy.stay, 'stay', 'text', draft.stay) : '')
    + `<label>${copy.data}<textarea dir="ltr" name="content" rows="16" spellcheck="false" maxlength="900000" required>${escape(draft.content)}</textarea></label><div class="owner-actions">`
    + action + (draft.validated ? submit(copy.publish, 'apply', true) : '') + '</div>')}`, csrf, feedback);
}

function dayOrClock(item: PublicItem, timeZone: string, locale: Locale) {
  if (item.allDay) {
    const end = item.end ? new Date(Date.parse(item.end) - 86_400_000).toISOString().slice(0, 10) : item.start;
    const start = localDateLabel(item.start, locale);
    return end === item.start ? start : `${start} – ${localDateLabel(end, locale)}`;
  }
  const zone = item.flight?.departureTimeZone ?? timeZone;
  const date = localDateLabel(localDate(item.start, zone), locale);
  return `${date} · ${localTimeLabel(item.start, zone, locale)}`;
}

function events(items: PublicItem[], timeZone: string, view: OwnerView) {
  const { copy, locale } = view;
  return items.length ? `<ul class="owner-list">${items.map((item) => `<li><div><strong>${inlineText(item.title, locale)}</strong><p>${inlineText(dayOrClock(item, timeZone, locale), locale)}</p>
  ${item.contextOnly ? `<p lang="${interactionMessageLocale(locale, 'tripContext')}">${escape(interactionCopy(locale).tripContext)}</p>` : ''}
  ${item.description ? `<p>${inlineText(item.description, locale)}</p>` : ''}${item.location ? `<p>${inlineText(item.location, locale)}</p>` : ''}</div></li>`).join('')}</ul>` : `<p>${copy.noEvents}</p>`;
}

export function previewPage(view: OwnerView, csrf: string, preview: RecipientPreview, defaultExpiry: string, actionKey: string) {
  const { copy, locale } = view;
  const home = 'home' in preview.data ? preview.data.home : undefined;
  const audienceLabel = preview.role === 'friends' ? interactionCopy(locale).friends
    : 'greeting' in preview.data ? preview.data.greeting : preview.data.displayName;
  const trip = 'focus' in preview.data ? preview.data : undefined;
  const next = trip && !preview.stopId ? nextItem(trip) : undefined;
  const back = preview.kind === 'trip' ? `/owner/trip?kind=trip&amp;id=${encodeURIComponent(preview.id)}` : '/owner';
  const heading = `<a class="owner-back" href="${back}">${preview.kind === 'trip' ? escape(interactionCopy(locale).backToTrip) : copy.back}</a><h1>${copy.scopedPreview}</h1><p class="owner-preview-title">${inlineText(preview.heading, locale)}</p><p>${inlineText(audienceLabel, locale)}</p>`;
  const shareForm = form(csrf, hidden('kind', preview.kind) + hidden('id', preview.id) + hidden('role', preview.role ?? '')
    + hidden('preview', actionKey) + (preview.stopId ? hidden('stop', preview.stopId) : '') + label(copy.expires, 'expires', 'date', defaultExpiry) + `<p>${copy.expiresHelp}</p>` + submit(copy.confirm, 'issue', true));
  return shell(view, `${heading}${trip ? tripDateFact(trip) : ''}${next ? `<section><h2 lang="${interactionMessageLocale(locale, 'upNext')}">${escape(interactionCopy(locale).upNext)}</h2>${events([next], preview.data.timeZone, view)}</section>` : ''}<section><h2>${copy.scheduled}</h2>${events(preview.schedule, preview.data.timeZone, view)}</section>
    ${preview.optional.length ? `<section><h2>${copy.optional}</h2>${events(preview.optional, preview.data.timeZone, view)}</section>` : ''}
    ${preview.linkedPlan ? `<details open><summary lang="${interactionMessageLocale(locale, 'linkedTripPlan')}">${escape(interactionCopy(locale).linkedTripPlan)}</summary>
      ${tripDateFact(preview.linkedPlan)}${events(preview.linkedPlan.items, preview.linkedPlan.timeZone, view)}${preview.linkedPlan.optional.length ? `<h2>${copy.optional}</h2>${events(preview.linkedPlan.optional, preview.linkedPlan.timeZone, view)}` : ''}</details>` : ''}
    ${home ? `<section><div class="owner-heading"><h2>${copy.home}</h2><a class="control" href="${escape(stayGuidePath(preview.id, locale))}">${escape(guideCopy(locale).editGuestGuide)}</a></div>${home.sections.length ? `<ul class="owner-list">${home.sections.map(section => `<li><div><strong>${escape(section.title)}</strong><p>${escape(section.body)}</p></div></li>`).join('')}</ul>` : `<p>${copy.noDetails}</p>`}</section>` : ''}
    <section class="owner-share"><h2>${copy.choose}</h2><p>${copy.forwarding}</p>${preview.stopId && (!('focus' in preview.data) || preview.data.focus !== 'pickup') ? `<p lang="${interactionLocale(locale)}">${escape(interactionCopy(locale).groupHelp)}</p>` : ''}${shareForm}</section>
    <details><summary>${copy.data}</summary><pre dir="ltr">${escape(JSON.stringify(preview.data, null, 2))}</pre></details>`, csrf);
}

export function issuedPage(view: OwnerView, csrf: string, invitation: string, product: 'trips' | 'guest') {
  const { copy } = view;
  const share = interactionCopy(view.locale);
  const locale = interactionLocale(view.locale);
  const stay = product === 'guest';
  return shell(view, `<section class="issued-invitation">
      <h1>${escape(copy.done)}</h1><p>${escape(copy.linkNote)}</p>${stay ? `<p>${escape(copy.forwarding)}</p>` : ''}
      <figure class="chat-preview" lang="${locale}"><img src="${inviteImage(product,view.installation)}" alt="" width="1200" height="630">
      <figcaption><strong>${escape(stay ? share.stayInviteTitle : share.inviteTitle)}</strong><p>${escape(stay ? share.stayInviteSummary : share.inviteSummary)}</p><bdi>${escape(new URL(invitation).host)}</bdi></figcaption></figure>
      <div class="owner-actions issued-actions" lang="${locale}">
      <button class="control owner-primary" type="button" data-native-invitation hidden>${brandIcon('share')}${escape(share.shareInvitation)}</button>
      <button class="control" type="button" data-copy-invitation hidden>${escape(share.copyInvitation)}</button>
      <a class="owner-back" rel="noreferrer" href="${escape(invitation)}">${escape(stay ? share.openStay : share.openTrip)}</a></div>
      <details class="invitation-address" lang="${locale}"><summary>${escape(share.showInvitation)}</summary>
        <label>${escape(share.invitationAddress)}<input id="invitation-url" type="url" dir="ltr" readonly value="${escape(invitation)}"></label>
      </details>
      <p role="status" data-share-feedback data-copied="${escape(share.linkCopied)}" data-manual="${escape(share.copyManually)}"></p>
      <script src="/ui/share-invitation.js" type="module"></script></section>`, csrf);
}

export function revokePage(view: OwnerView, csrf: string, link: Links[number]) {
  const { copy } = view;
  return shell(view, `<a class="owner-back" href="/owner">${copy.back}</a><section><h1>${copy.revoke}</h1><p>${copy.revokeWarning}</p>
    <p>${copy.ref} <bdi>${escape(link.reference)}</bdi></p>${form(csrf,
    hidden('kind', link.kind) + hidden('reference', link.reference) + submit(copy.revoke, 'revoke', true))}</section>`, csrf);
}
