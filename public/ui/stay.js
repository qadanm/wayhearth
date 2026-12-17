import { activityMatches, canonicalConfirmation, draftIssue, hasPublishedDate, hostAvailability, readLocal } from './stay-local.js';

import { stayMessages as words } from './stay-messages.js';

import { applyDocumentLanguage, rememberLanguage, storedLanguage, supportedLocale } from './language.js';
let hub = document.querySelector('[data-guest-hub]');
let model;
let state;
let storageKey;
let memoryOnly = false;
let activeRequest;
let currentUrl = location.href;
let lastLoadedAt = Date.now();
const refreshInterval = 60_000;
let ideaSearch = '';
const exploreBatch = 8;
let exploreLimit = exploreBatch;
const dateFormatters = new Map();
let editor;
let activeLocale;
let copy;

function element(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function button(label, action, type = 'button') {
  const control = element('button', 'control', label);
  control.type = type;
  if (action) control.addEventListener('click', action);
  return control;
}

function payload(next) {
  let data;
  try { data = JSON.parse(next.querySelector('#guest-interaction')?.textContent ?? '{}'); }
  catch { data = {}; }
  const { today, start, end } = next.dataset;
  return {
    today, start, end, labels: data.labels, busy: data.busy ?? [], planner: data.planner, displayLocale: data.displayLocale,
    away: data.away ?? [], availability: (data.availability ?? []).map((block) => ({ ...block, status: block.status ?? block.state })),
    confirmed: (data.confirmed ?? []).map((item) => ({ ...item, activityId: item.activityId ?? item.id })),
    activities: new Map((data.activities ?? []).map((record) => [record.id, record])),
  };
}

function getState(key) {
  if (!key) return readLocal();
  let serialized;
  try { serialized = localStorage.getItem(key); }
  catch { memoryOnly = true; return readLocal(); }
  try { return readLocal(JSON.parse(serialized ?? 'null')); }
  catch { return readLocal(); }
}

function storageStatus() {
  for (const notice of hub.querySelectorAll('[data-guest-ephemeral]')) {
    notice.hidden = !memoryOnly;
    if (memoryOnly) notice.textContent = copy.memoryOnly;
  }
}

function persist() {
  if (storageKey && !memoryOnly) {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); }
    catch { memoryOnly = true; }
  }
  storageStatus();
}

function message(text) {
  const node = hub.querySelector('[data-guest-feedback]');
  if (node) node.textContent = text;
}

function network(text) {
  const node = hub.querySelector('[data-guest-offline]');
  if (node) {
    const detail = node.querySelector('p') ?? node;
    detail.textContent = text;
    node.hidden = !text;
  }
}

function localDate(date) {
  const language = model.displayLocale ?? activeLocale;
  let formatter = dateFormatters.get(language);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(language, {
      timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric',
    });
    dateFormatters.set(language, formatter);
  }
  return formatter.format(new Date(`${date}T12:00:00Z`));
}

function controls() {
  for (const control of hub.querySelectorAll('[data-activity-action]')) {
    const choice = state.choices[control.dataset.activityId];
    const action = control.dataset.activityAction;
    if (action === 'draft') {
      control.disabled = !model.activities.get(control.dataset.activityId)?.dates?.length;
      continue;
    }
    const selected = action === 'save' ? choice?.saved : choice?.status === (action === 'skip' ? 'skipped' : 'done');
    control.setAttribute('aria-pressed', String(Boolean(selected)));
    control.textContent = action === 'save' ? (selected ? copy.unsave : copy.save)
      : action === 'skip' ? (selected ? copy.undoSkip : copy.skip) : (selected ? copy.undoSeen : copy.seen);
  }
}

function syncFilters() {
  let selected = 0;
  for (const control of hub.querySelectorAll('[data-guest-filter]')) {
    const key = control.name || control.dataset.guestFilter;
    const initial = key === 'scope' ? 'all' : 'any';
    const value = state.filters[key] ?? initial;
    if (control.matches('select')) {
      control.value = [...control.options].some((option) => option.value === value) ? value : initial;
      if (control.value !== initial) selected++;
    } else {
      control.setAttribute('aria-pressed', String(control.value === value));
    }
  }
  for (const shortcut of hub.querySelectorAll('[data-guest-quick-filter]')) {
    const [name, value] = shortcut.dataset.guestQuickFilter.split(':', 2);
    shortcut.setAttribute('aria-pressed', String(state.filters[name] === value));
  }
  const count = hub.querySelector('[data-guest-filter-count]');
  if (count) count.textContent = selected ? `(${selected})` : '';
  const reset = hub.querySelector('[data-guest-reset-filters]');
  if (reset) reset.hidden = !selected;
}

function paintActivities() {
  controls();
  for (const item of hub.querySelectorAll('[data-guest-recommendation]')) {
    item.hidden = Boolean(state.choices[item.dataset.guestRecommendation]?.status);
  }
  const todayPicks = hub.querySelector('[data-guest-today-picks]');
  if (todayPicks) {
    const available = [...todayPicks.querySelectorAll('[data-guest-recommendation]:not([hidden])')];
    for (const item of available.slice(3)) item.hidden = true;
    const [firstPick] = available;
    todayPicks.hidden = !firstPick;
    if (todayPicks.querySelector('[data-guest-spotlight]')) {
      todayPicks.querySelector('[data-guest-lead]')?.removeAttribute('data-guest-lead');
      firstPick?.setAttribute('data-guest-lead', '');
      hub.querySelector('[data-guest-today-fallback]').hidden = Boolean(firstPick);
    }
  }
  const isExplore = hub.dataset.tab === 'explore' && !hub.querySelector('[data-guest-focused-idea]');
  const query = ideaSearch.trim().toLocaleLowerCase(model.displayLocale);
  const search = hub.querySelector('[data-guest-search]');
  if (search && search.value !== ideaSearch) search.value = ideaSearch;
  const matching = [];
  for (const row of hub.querySelectorAll('[data-activity]')) {
    const id = row.dataset.activity;
    const activity = model.activities.get(id);
    if (!activity) continue;
    row.hidden = isExplore && (!activityMatches(activity, state, model) ||
      Boolean(query && !activity.search?.toLocaleLowerCase(model.displayLocale).includes(query)));
    if (!row.hidden) matching.push(row);
  }
  const empty = hub.querySelector('[data-guest-empty]');
  if (empty) empty.hidden = matching.length > 0;
  const count = hub.querySelector('[data-guest-result-count]');
  if (count) count.textContent = copy.count(matching.length);
  for (const row of matching.slice(exploreLimit)) row.hidden = true;
  const more = hub.querySelector('[data-guest-more-ideas]');
  if (more) more.hidden = matching.length <= exploreLimit;
  return matching;
}

function updateChoice(control) {
  const { activityId: id, activityAction: action } = control.dataset;
  if (!model.activities.has(id)) return;
  if (action === 'draft') {
    showEditor(undefined, id);
    return;
  }
  const choice = state.choices[id] ?? { saved: false, status: null };
  let announcement;
  if (action === 'save') {
    choice.saved = !choice.saved;
    announcement = choice.saved ? copy.saved : copy.unsaved;
  } else {
    const status = action === 'skip' ? 'skipped' : 'done';
    choice.status = choice.status === status ? null : status;
    announcement = !choice.status ? copy.restored : action === 'skip' ? copy.skipped : copy.done;
  }
  if (choice.saved || choice.status) state.choices[id] = choice;
  else delete state.choices[id];
  persist();
  paintActivities();
  if (control.closest('[data-activity]')?.hidden) hub.querySelector('[data-guest-filter], [data-guest-nav]')?.focus();
  message(announcement);
}

function planFacts(activity, draft) {
  const cost = (draft.party === 1 ? activity?.cost : activity?.partyTotal) || copy.unknownCost;
  const length = typeof activity?.minutes === 'number' && activity.minutes > 0 ? `${activity.minutes} ${copy.onSite}` : '';
  const coordination = draft.party === 2 ? draft.time ? copy.checkHost : model.labels?.settleTime ?? copy.checkHost : '';
  return [cost, length, activity?.window, ...(activity?.addOns ?? []), activity?.returnNote, coordination].filter(Boolean);
}

function proposal(activity, draft) {
  const facts = planFacts(activity, draft);
  return [`${copy.proposal} — ${activity.draftTitle ?? activity.title}`, `${localDate(draft.date)}${draft.time ? ' · ' + draft.time : ''} · ${copy.partyCount(draft.party)}`, ...facts, copy.verify].join('\n');
}

function exposeCopy(card, value, feedback) {
  let field = card.querySelector('textarea');
  if (!field) {
    field = element('textarea', 'guest-proposal-copy');
    field.readOnly = true;
    field.dir = 'auto';
    field.rows = 5;
    field.setAttribute('aria-label', copy.proposalLabel);
    card.append(field);
  }
  field.value = value;
  field.focus();
  field.select();
  feedback.textContent = copy.copyFallback;
}

async function copyProposal(card, activity, draft, feedback) {
  const value = proposal(activity, draft);
  try {
    await navigator.clipboard.writeText(value);
    feedback.textContent = copy.copied;
  } catch { exposeCopy(card, value, feedback); }
}

function renderDraft(draft) {
  const activity = model.activities.get(draft.activityId);
  const article = element('article', 'guest-draft');
  article.dataset.guestDraft = draft.activityId;
  article.dataset.date = draft.date;
  article.append(element('h3', '', activity?.draftTitle ?? activity?.title ?? copy.draft), element('p', 'guest-muted', `${localDate(draft.date)}${draft.time ? ' · ' + draft.time : ''} · ${copy.partyCount(draft.party)}`));
  const issue = draftIssue(draft, model, state.drafts, draft);
  if (issue) article.append(element('p', '', issue === 'isConfirmed' ? copy.alreadyConfirmed : model.labels?.[issue] ?? copy.areaOrDateChanged));
  else article.append(element('p', '', planFacts(activity, draft).join(' · ')));
  const actions = element('div', 'guest-actions');
  const feedback = element('p', 'guest-muted');
  feedback.setAttribute('role', 'status');
  if (!issue) {
    if (typeof navigator.share === 'function') actions.append(button(copy.share, async () => {
      try { await navigator.share({ text: proposal(activity, draft) }); }
      catch (error) { if (error?.name !== 'AbortError') void copyProposal(article, activity, draft, feedback); }
    }));
    actions.append(button(copy.copy, () => void copyProposal(article, activity, draft, feedback)));
  }
  if (issue !== 'isConfirmed') actions.append(button(copy.edit, () => showEditor(draft)));
  actions.append(button(copy.remove, () => {
    state.drafts = state.drafts.filter((entry) => entry.date !== draft.date);
    persist();
    paintDrafts();
    hub.querySelector('[data-guest-start-draft], [data-guest-nav]')?.focus();
    message(copy.draftRemoved);
  }));
  article.append(actions, feedback);
  return article;
}

function paintDrafts() {
  editor = undefined;
  const list = hub.querySelector('[data-guest-drafts]');
  if (!list) return;
  list.replaceChildren(...state.drafts.slice().sort((left, right) => left.date.localeCompare(right.date)).map(renderDraft));
  const empty = hub.querySelector('[data-guest-no-drafts]');
  if (empty) empty.hidden = state.drafts.length > 0;
}

function addField(form, caption, field) {
  const label = element('label', 'guest-select-label', caption);
  label.append(field);
  form.append(label);
}

function option(value, label) {
  const node = element('option', '', label);
  node.value = value;
  node.dir = 'auto';
  return node;
}

function showEditor(original, activityId = original?.activityId, fromButton, pending) {
  const list = hub.querySelector('[data-guest-drafts]');
  if (!list) return;
  const returnFocus = fromButton ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  editor?.remove();
  const form = element('form', 'guest-draft-editor');
  form.dataset.guestDraftEditor = '';
  form.dataset.editDate = original?.date ?? '';
  form.append(element('h3', '', original ? copy.editDraft : copy.newDraft));
  if (model.labels?.deviceDraft) form.append(element('p', 'guest-muted', model.labels.deviceDraft));
  const dates = element('select');
  dates.name = 'plan-date';
  const options = element('select');
  options.name = 'plan-activity';
  const party = element('select');
  party.name = 'plan-party';
  party.append(option('2', copy.together), option('1', copy.solo));
  party.value = String(pending?.party ?? original?.party ?? (state.filters.company === 'solo' ? 1 : 2));
  const activities = [...model.activities.values()].filter((activity) => !state.choices[activity.id]?.status || activity.id === activityId);
  const allDates = [...new Set(activities.flatMap((activity) => (activity.dates ?? []).filter((day) => hasPublishedDate(model, day, activity))))].sort();
  dates.append(...allDates.map((day) => option(day, localDate(day))));
  const previousDate = pending?.date ?? original?.date;
  const byActivity = (model.activities.get(activityId)?.dates ?? []).find((day) => allDates.includes(day));
  dates.value = allDates.includes(previousDate) ? previousDate : (byActivity ?? allDates[0] ?? '');
  addField(form, copy.date, dates);
  addField(form, copy.activity, options);
  addField(form, copy.party, party);
  const time = element('input');
  time.type = 'time';
  time.name = 'plan-time';
  time.value = pending?.time ?? original?.time ?? '';
  time.dir = 'ltr';
  if (model.labels?.optionalTime) addField(form, model.labels.optionalTime, time);
  const summary = element('p', 'guest-muted');
  summary.setAttribute('role', 'status');
  const actions = element('div', 'guest-actions');
  const save = button(copy.saveDraft, undefined, 'submit');
  const cancel = button(copy.cancel, () => { form.remove(); editor = undefined; returnFocus?.focus(); });
  actions.append(save, cancel);
  form.append(summary, actions);
  function selected() { return { activityId: options.value, date: dates.value, party: Number(party.value), ...(time.value ? { time: time.value } : {}) }; }
  function updateReview() {
    const draft = selected();
    const issue = draftIssue(draft, model, state.drafts, original);
    summary.textContent = issue ? (model.labels?.[issue] ?? copy[issue]) : [...planFacts(model.activities.get(draft.activityId), draft), copy.verify].join(' · ');
    save.disabled = Boolean(issue);
  }
  function updateOptions(preferred) {
    const value = preferred ?? options.value;
    const matching = activities.filter((activity) => hasPublishedDate(model, dates.value, activity));
    options.replaceChildren(option('', copy.choose), ...matching.map((activity) => option(activity.id, activity.title)));
    if (matching.some((activity) => activity.id === value)) options.value = value;
    updateReview();
  }
  dates.addEventListener('change', () => updateOptions());
  options.addEventListener('change', updateReview);
  party.addEventListener('change', updateReview);
  time.addEventListener('change', updateReview);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const draft = selected();
    if (draftIssue(draft, model, state.drafts, original)) return;
    state.drafts = state.drafts.filter((entry) => entry.date !== original?.date);
    state.drafts.push(draft);
    persist();
    paintDrafts();
    hub.querySelector(`[data-guest-draft="${CSS.escape(draft.activityId)}"][data-date="${CSS.escape(draft.date)}"] button`)?.focus();
    message(copy.draftSaved);
  });
  updateOptions(pending?.activityId ?? activityId);
  editor = form;
  list.prepend(form);
  dates.focus();
  form.scrollIntoView({ block: 'nearest' });
}

function mount() {
  const key = /^[a-z0-9_-]{16,100}$/i.test(hub.dataset.preferenceKey ?? '') ? `wayhearth-stay:v1:${hub.dataset.preferenceKey}` : '';
  if (!state || storageKey !== key) {
    storageKey = key;
    memoryOnly = !key;
    state = getState(key);
  }
  model = payload(hub);
  activeLocale = document.documentElement.lang;
  copy = words[activeLocale];
  if (model.planner) {
    const rules = new Intl.PluralRules(activeLocale);
    const numbers = new Intl.NumberFormat(model.displayLocale ?? activeLocale);
    const count = (key, total) => (model.planner[`${key}.${rules.select(total)}`] ?? model.planner[`${key}.other`])
      .replaceAll('{total}', numbers.format(total));
    copy = { ...model.planner, count: (total) => count('count', total), partyCount: (total) => count('partyCount', total) };
  }
  syncFilters();
  paintActivities();
  paintDrafts();
  storageStatus();
  network(navigator.onLine ? '' : copy.offline);
  for (const node of hub.querySelectorAll('[data-guest-enhanced], [data-guest-js]')) node.hidden = false;
  if (location.protocol === 'https:') {
    for (const link of hub.querySelectorAll('a[data-guest-subscribe]')) {
      link.href = link.href.replace(/^https:/, 'webcal:');
    }
  }
}

function sameStay(url) {
  const base = hub.dataset.basePath || location.pathname.split('/').slice(0, 2).join('/');
  return url.origin === location.origin && (url.pathname === base ||
    ['plan', 'explore', 'home'].some((tab) => url.pathname === `${base}/${tab}`));
}

function showTarget(hash = location.hash, scroll = true) {
  const target = hash ? document.getElementById(hash.slice(1)) : null;
  if (!target || !hub.contains(target)) return;
  if (target.hasAttribute('data-activity')) target.hidden = false;
  if (target.hasAttribute('data-activity')) {
    const detail = target.querySelector('details');
    if (detail) detail.open = true;
  }
  for (let disclosure = target.closest('details'); disclosure; disclosure = disclosure.parentElement?.closest('details')) {
    disclosure.open = true;
  }
  if (target instanceof HTMLDetailsElement) target.open = true;
  if (scroll) target.scrollIntoView({ block: 'start' });
}

async function copySubscription(control) {
  const value = new URL(control.dataset.guestCopyCalendar, location.origin).href;
  const field = hub.querySelector('[data-guest-calendar-url]');
  try {
    await navigator.clipboard.writeText(value);
    if (field) field.hidden = true;
    message(copy.calendarCopied);
  } catch {
    if (field) {
      field.value = value;
      field.hidden = false;
      field.focus();
      field.select();
    }
    message(copy.calendarFallback);
  }
}

async function navigate(url, kind, source) {
  activeRequest?.abort();
  if (!navigator.onLine) { network(copy.offline); return; }
  const request = new AbortController();
  activeRequest = request;
  source?.setAttribute('aria-busy', 'true');
  const pending = source ? setTimeout(() => message(copy.loading), 250) : null;
  try {
    const response = await fetch(url, { cache: 'no-store', headers: { accept: 'text/html' }, signal: request.signal });
    if (response.status === 404 || response.status === 410) { location.replace(url); return; }
    if (!response.ok) throw new Error('Guest page unavailable');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    const next = page.querySelector('[data-guest-hub]');
    if (request.signal.aborted) return;
    if (!next || hub.dataset.preferenceKey !== next.dataset.preferenceKey) { location.assign(url); return; }
    lastLoadedAt = Date.now();
    if (kind === 'refresh' && next.dataset.revision === hub.dataset.revision && next.dataset.checked === hub.dataset.checked) {
      network('');
      return;
    }
    const isSameTab = next.dataset.tab === hub.dataset.tab;
    const disclosures = isSameTab ? [...hub.querySelectorAll('details[open][id]')].map(({ id }) => id) : [];
    const filterOpen = isSameTab && hub.querySelector('.guest-filters')?.open;
    const anchor = isSameTab ? scrollY : 0;
    const pending = isSameTab && editor ? {
      date: editor.elements['plan-date'].value, activityId: editor.elements['plan-activity'].value, party: Number(editor.elements['plan-party'].value), time: editor.elements['plan-time']?.value,
    } : undefined;
    const oldDraft = pending && state.drafts.find((draft) => draft.date === editor.dataset.editDate);
    applyDocumentLanguage(page);
    hub.replaceWith(next);
    hub = next;
    if (kind === 'replace') history.replaceState(null, '', url);
    if (kind === 'push') history.pushState(null, '', url);
    currentUrl = url.href;
    rememberLanguage(document.documentElement.lang);
    mount();
    const filters = hub.querySelector('.guest-filters');
    if (filterOpen && filters) filters.open = true;
    for (const id of disclosures) {
      const detail = document.getElementById(id);
      if (detail instanceof HTMLDetailsElement) detail.open = true;
    }
    if (pending) showEditor(oldDraft, pending.activityId, hub.querySelector('[data-guest-start-draft]'), pending);
    else if (url.hash) {
      showTarget(url.hash);
      if (source?.matches('[data-guest-nav]')) {
        const target = hub.querySelector(':target');
        (target instanceof HTMLDetailsElement ? target.querySelector('summary') : target)?.focus({ preventScroll: true });
      }
    }
    else scrollTo(0, anchor);
    if (!pending && source?.matches('[data-guest-language]')) hub.querySelector(`[data-guest-language="${activeLocale}"]`)?.focus({ preventScroll: true });
    else if (!pending && !isSameTab && !url.hash) {
      const heading = hub.querySelector('main h1');
      if (heading) { heading.tabIndex = -1; heading.focus({ preventScroll: true }); }
    }
  } catch {
    if (!request.signal.aborted) {
      network(navigator.onLine ? copy.failed : copy.offline);
      if (source) message('');
    }
  } finally {
    if (pending !== null) clearTimeout(pending);
    source?.removeAttribute('aria-busy');
    if (activeRequest === request) activeRequest = undefined;
  }
}

function refreshOnReturn() {
  if (!activeRequest && hub.dataset.phase !== 'after' && document.visibilityState === 'visible'
      && navigator.onLine && Date.now() - lastLoadedAt >= refreshInterval) {
    const url = new URL(location.href);
    void navigate(url, url.href === currentUrl ? 'refresh' : 'none');
  }
}

if (hub) {
  mount();
  showTarget();
  document.addEventListener('click', (event) => {
    const control = event.target instanceof Element ? event.target.closest('a,button') : null;
    if (!control || !hub.contains(control) || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (control.matches('a[data-guest-nav], a[data-guest-language]')) {
      const url = new URL(control.href);
      if (control.hasAttribute('data-guest-language') && url.pathname === location.pathname && !url.hash) url.hash = location.hash;
      if (!sameStay(url)) return;
      event.preventDefault();
      void navigate(url, control.hasAttribute('data-guest-language') ? 'replace' : 'push', control);
    } else if (control.matches('a[href^="#"]')) {
      showTarget(control.hash, false);
    } else if (control.hasAttribute('data-guest-copy-calendar')) {
      void copySubscription(control);
    } else if (control.hasAttribute('data-activity-action')) {
      updateChoice(control);
    } else if (control.hasAttribute('data-guest-start-draft')) {
      showEditor(undefined, undefined, control);
    } else if (control.hasAttribute('data-guest-quick-filter')) {
      const [name, value] = control.dataset.guestQuickFilter.split(':', 2);
      const filter = hub.querySelector(`select[data-guest-filter][name="${CSS.escape(name)}"]`);
      if (!filter || ![...filter.options].some((option) => option.value === value)) return;
      filter.value = filter.value === value ? 'any' : value;
      filter.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (control.hasAttribute('data-guest-filter')) {
      state.filters[control.name || control.dataset.guestFilter] = control.value;
      exploreLimit = exploreBatch; persist(); syncFilters(); paintActivities();
    } else if (control.hasAttribute('data-guest-reset-filters')) {
      state.filters = {};
      exploreLimit = exploreBatch; persist(); syncFilters(); paintActivities();
      hub.querySelector('.guest-filters > summary')?.focus();
    } else if (control.hasAttribute('data-guest-reset-local') && window.confirm(copy.resetConfirm)) {
      state = readLocal();
      exploreLimit = exploreBatch; persist(); syncFilters(); paintActivities(); paintDrafts(); message(copy.reset);
    } else if (control.hasAttribute('data-guest-more-ideas')) {
      const before = exploreLimit;
      exploreLimit += exploreBatch;
      const matching = paintActivities();
      const first = matching[before];
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: 'nearest' });
    }
  });
  document.addEventListener('input', event => {
    if (!(event.target instanceof HTMLInputElement) || !event.target.hasAttribute('data-guest-search') || !hub.contains(event.target)) return;
    ideaSearch = event.target.value;
    exploreLimit = exploreBatch;
    paintActivities();
  });
  document.addEventListener('change', (event) => {
    const control = event.target;
    if (!(control instanceof HTMLSelectElement) || !control.hasAttribute('data-guest-filter') || !hub.contains(control)) return;
    state.filters[control.name || control.dataset.guestFilter] = control.value;
    exploreLimit = exploreBatch; persist(); syncFilters(); paintActivities();
  });
  window.addEventListener('popstate', () => {
    const url = new URL(location.href);
    if (sameStay(url) && url.href !== currentUrl) void navigate(url, 'none');
  });
  window.addEventListener('offline', () => network(copy.offline));
  window.addEventListener('online', () => {
    if (location.href !== currentUrl && sameStay(new URL(location.href))) void navigate(new URL(location.href), 'none');
    else { network(''); refreshOnReturn(); }
  });
  document.addEventListener('visibilitychange', refreshOnReturn);
  window.addEventListener('pageshow', (event) => { if (event.persisted) refreshOnReturn(); });
  const url = new URL(location.href);
  const explicitLocale = url.searchParams.get('lang');
  if (supportedLocale(explicitLocale)) rememberLanguage(explicitLocale);
  else {
    const saved = storedLanguage();
    if (saved && saved !== activeLocale) {
      url.searchParams.set('lang', saved);
      void navigate(url, 'replace');
    }
  }
}
