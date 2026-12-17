import { prepareItineraryFile } from './exports.js';
import { applyDocumentLanguage, rememberLanguage, supportedLocale } from './language.js';

let root = document.querySelector('[data-format]');
let busy = false;
let message = '';
let languageRequest;

function updateStatus(key = message) {
  message = key;
  root.querySelector('[data-state]').textContent = key ? root.dataset[key] : '';
  const button = root.querySelector('[data-download]');
  button.hidden = false;
  button.disabled = busy;
  button.setAttribute('aria-busy', String(busy));
}

async function download() {
  busy = true;
  updateStatus('loading');
  try {
    const response = await fetch(root.dataset.source, { cache: 'no-store' });
    if (!response.ok) throw new Error('Itinerary unavailable');
    const file = await prepareItineraryFile(await response.json(), root.dataset.format);
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    updateStatus('ready');
  } catch {
    updateStatus('error');
  } finally {
    busy = false;
    updateStatus();
  }
}

async function switchLanguage(link) {
  const locale = link.dataset.downloadLanguage;
  if (!supportedLocale(locale)) return;
  languageRequest?.abort();
  const pending = new AbortController();
  languageRequest = pending;
  try {
    const response = await fetch(link.href, { cache: 'no-store', signal: pending.signal });
    if (!response.ok) throw new Error('Localized itinerary unavailable');
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    if (languageRequest !== pending) return;
    const next = page.querySelector('[data-format]');
    if (!next || page.documentElement.lang !== locale) throw new Error('Unexpected export view');
    const keepFocus = document.activeElement === link;
    applyDocumentLanguage(page);
    root.replaceWith(next);
    root = next;
    rememberLanguage(locale);
    history.replaceState(history.state, '', link.href);
    updateStatus();
    if (keepFocus) root.querySelector(`[data-download-language="${locale}"]`).focus({ preventScroll: true });
  } catch {
    if (!pending.signal.aborted) location.assign(link.href);
  } finally {
    if (languageRequest === pending) languageRequest = undefined;
  }
}

updateStatus();
document.addEventListener('click', (event) => {
  if (!(event.target instanceof Element) || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const language = event.target.closest('[data-download-language]');
  if (language) {
    event.preventDefault();
    void switchLanguage(language);
  } else if (!busy && event.target.closest('[data-download]')) {
    void download();
  }
});
