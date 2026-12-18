import { applyDocumentLanguage, rememberLanguage, storedLanguage, supportedLocale } from "./language.js";

const root = document.documentElement;
let shell = document.querySelector("#trip-shell");
let request;
let lastCheck = 0;
let preparedFile;
const refreshInterval = 60_000;

function text(key) {
  return shell.querySelector(`[data-copy-key="${key}"]`)?.textContent ?? "";
}

function announce(key) {
  const node = shell.querySelector("[data-global-message]");
  if (node) node.textContent = text(key);
}

function network(key) {
  const banner = shell.querySelector("[data-network]");
  if (banner) {
    banner.hidden = !key;
    banner.textContent = key ? text(key) : "";
  }
}

function targetFor(hash) {
  try { return hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null; }
  catch { return null; }
}

function showTarget(hash = location.hash, focus = false) {
  const target = targetFor(hash);
  if (!target) return;
  for (let disclosure = target.closest("details"); disclosure; disclosure = disclosure.parentElement?.closest("details")) {
    disclosure.open = true;
  }
  if (focus) (target instanceof HTMLDetailsElement ? target.querySelector(":scope > summary") : target).focus({ preventScroll: true });
}

function initialize() {
  for (const button of shell.querySelectorAll("[data-js-only]")) button.hidden = false;
  if (typeof navigator.share === "function") {
    for (const button of shell.querySelectorAll("[data-share-link], [data-file-actions]")) button.hidden = false;
  }
  if (location.protocol === "https:") {
    for (const link of shell.querySelectorAll("[data-webcal]")) link.href = link.href.replace(/^https:/, "webcal:");
  }
}

function visibleAnchor() {
  const candidates = shell.querySelectorAll("main [id]");
  let holder;
  for (const element of candidates) {
    if (element.clientHeight === 0) continue;
    const bounds = element.getBoundingClientRect();
    if (bounds.bottom > 0 && bounds.top <= 100) holder = { id: element.id, top: bounds.top };
  }
  return holder;
}

function focusSelector(node) {
  if (!(node instanceof HTMLElement) || node === document.body) return "";
  if (node.id) return `#${CSS.escape(node.id)}`;
  if (node.dataset.language) return `[data-language="${CSS.escape(node.dataset.language)}"]`;
  if (node.matches("summary") && node.parentElement?.id) return `#${CSS.escape(node.parentElement.id)} > summary`;
  if (node.matches('a[href^="#"]')) return `a[href="${CSS.escape(node.getAttribute("href"))}"]`;
  return "";
}

function replaceShell(next, page) {
  const disclosures = new Map([...shell.querySelectorAll("details[id]")].map(el => [el.id, el.open]));
  const focus = focusSelector(document.activeElement);
  const anchor = visibleAnchor();
  const y = scrollY;
  applyDocumentLanguage(page);
  shell.replaceWith(next);
  shell = next;
  preparedFile = undefined;
  for (const [id, open] of disclosures) {
    const details = document.getElementById(id);
    if (details) details.open = open;
  }
  initialize();
  if (focus) shell.querySelector(focus)?.focus({ preventScroll: true });
  if (y > 4 && anchor) {
    const newAnchor = document.getElementById(anchor.id);
    if (newAnchor) scrollBy(0, newAnchor.getBoundingClientRect().top - anchor.top);
  } else if (y <= 4 || !next.matches('[data-available="true"]')) {
    scrollTo(0, 0);
  }
}

function languageUrl(locale) {
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("lang", locale);
  url.hash = "";
  return url;
}

async function update({ locale = root.lang, explicit = false, manual = false } = {}) {
  if ((request || (!manual && shell.querySelector("[data-trip-reply][aria-busy=true]"))) && !explicit) return;
  if (request) request.abort();
  if (!navigator.onLine) {
    network("offline");
    return;
  }
  const controller = new AbortController();
  request = controller;
  lastCheck = Date.now();
  const url = languageUrl(locale);
  const refreshButton = shell.querySelector("#refresh-button");
  if (manual && refreshButton) refreshButton.setAttribute("aria-busy", "true");
  if (manual) announce("refreshing");
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store", headers: { Accept: "text/html" } });
    if (!response.ok && response.status !== 404 && response.status !== 410) throw new Error("unavailable");
    const page = new DOMParser().parseFromString(await response.text(), "text/html");
    if (request !== controller) return;
    const next = page.querySelector("#trip-shell");
    if (!next) throw new Error("unexpected response");
    const sameLanguage = page.documentElement.lang === root.lang;
    const changed = sameLanguage && next.dataset.revision !== shell.dataset.revision;
    const contentChanged = changed || ["available", "today", "next", "checked", "live", "fullPlan", "responseRevision"].some(key => next.dataset[key] !== shell.dataset[key]);
    if (!sameLanguage || contentChanged) replaceShell(next, page);
    if (explicit) {
      rememberLanguage(locale);
      url.hash = location.hash;
      history.replaceState(null, "", url);
    }
    network();
    if (changed && shell.dataset.available === "true") announce("changed");
    else if (manual) announce("refreshed");
  } catch {
    if (!controller.signal.aborted) network(navigator.onLine ? "refreshFailed" : "offline");
  } finally {
    if (request === controller) request = undefined;
    if (refreshButton) refreshButton.removeAttribute("aria-busy");
  }
}

function feedback(control, key) {
  const message = control.closest("details")?.querySelector("[data-tool-feedback]");
  if (message) message.textContent = text(key);
}

async function copyValue(control, url, outputId) {
  const value = new URL(url, location.origin).href;
  const area = document.getElementById(outputId);
  try {
    await navigator.clipboard.writeText(value);
    if (area) area.hidden = true;
    feedback(control, "copyReady");
  } catch {
    const input = area?.querySelector("input");
    if (!area || !input) return;
    area.hidden = false;
    input.value = value;
    input.focus();
    input.select();
    feedback(control, "copyFallback");
  }
}

function canonicalShareUrl() {
  const value = shell.querySelector("[data-trip-url]")?.value ?? location.pathname;
  const url = new URL(value, location.origin);
  url.search = "";
  url.hash = "";
  return url.href;
}

async function shareLink(control) {
  const invite = control.dataset.invitationUrl;
  const url = invite ? new URL(invite, location.origin).href : canonicalShareUrl();
  try {
    await navigator.share(invite ? { url } : { title: document.title, url });
  } catch (error) {
    if (error?.name !== "AbortError") await copyValue(control, url, "share-link");
  }
}

async function getFile(kind) {
  const api = shell.dataset.snapshot;
  if (!api) throw new Error("snapshot unavailable");
  const [response, exports] = await Promise.all([
    fetch(api, { cache: "no-store" }),
    import("/ui/exports.js"),
  ]);
  if (!response.ok) throw new Error("snapshot unavailable");
  return exports.prepareItineraryFile(await response.json(), kind);
}

async function prepareFile(control) {
  control.disabled = true;
  const button = shell.querySelector("[data-share-file]");
  if (button) button.hidden = true;
  preparedFile = undefined;
  feedback(control, "filePending");
  try {
    const file = await getFile(control.dataset.prepareFile);
    if (!control.isConnected) return;
    if (!navigator.canShare?.({ files: [file] })) {
      feedback(control, "fileUnsupported");
      return;
    }
    preparedFile = file;
    if (button) button.hidden = false;
    feedback(control, "fileReady");
  } catch { feedback(control, "fileFailed"); }
  finally { control.disabled = false; }
}

async function downloadFile(control) {
  if (control.getAttribute("aria-busy") === "true") return;
  control.setAttribute("aria-busy", "true");
  announce("preparation");
  try {
    const file = await getFile(control.dataset.download);
    if (!control.isConnected) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    announce("fileSaved");
  } catch {
    if (!control.isConnected) return;
    announce("fileFailed");
    const group = control.closest(".tool-content");
    if (group) {
      const message = group.querySelector("[data-download-feedback]");
      if (message) message.textContent = text("fileFailed");
    }
  } finally {
    control.removeAttribute("aria-busy");
  }
}

async function shareFile(control) {
  if (!preparedFile) return;
  try { await navigator.share({ files: [preparedFile] }); }
  catch (error) { if (error?.name !== "AbortError") feedback(control, "fileUnsupported"); }
}

initialize();
showTarget();

document.addEventListener("click", event => {
  const target = event.target instanceof Element ? event.target.closest("a, button") : null;
  if (!target || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (target.dataset.language) {
    event.preventDefault();
    void update({ locale: target.dataset.language, explicit: true });
  } else if (target.hasAttribute("data-refresh")) {
    event.preventDefault();
    void update({ manual: true });
  } else if (target.hasAttribute("data-reply-jump")) {
    event.preventDefault();
    if (location.hash !== target.hash) history.pushState(null, "", target.hash);
    showTarget(target.hash, true);
    targetFor(target.hash)?.scrollIntoView({ block: "start" });
  } else if (target.matches('a[href^="#"]')) {
    showTarget(target.hash, true);
  } else if (target.hasAttribute("data-copy-control")) {
    void copyValue(target, target.dataset.url, target.dataset.output);
  } else if (target.hasAttribute("data-share-link")) {
    void shareLink(target);
  } else if (target.hasAttribute("data-prepare-file")) {
    void prepareFile(target);
  } else if (target.hasAttribute("data-share-file")) {
    void shareFile(target);
  } else if (target.hasAttribute("data-download")) {
    event.preventDefault();
    void downloadFile(target);
  }
});

function refreshOnReturn() {
  if (shell.dataset.replyApi && shell.querySelector("[data-trip-reply] :focus")) return;
  if (shell.dataset.available === "true" && document.visibilityState === "visible" && Date.now() - lastCheck >= refreshInterval) void update();
}
document.addEventListener("visibilitychange", refreshOnReturn);
if (shell.dataset.replyApi || shell.hasAttribute('data-watch-trip')) setInterval(refreshOnReturn, refreshInterval);
window.addEventListener("pageshow", event => { if (event.persisted) refreshOnReturn(); });
window.addEventListener("hashchange", () => showTarget());
window.addEventListener("online", () => { if (shell.dataset.available === "true") void update(); });
window.addEventListener("offline", () => network("offline"));

const explicitLocale = new URL(location.href).searchParams.get("lang");
if (supportedLocale(explicitLocale)) rememberLanguage(explicitLocale);
else {
  const saved = storedLanguage();
  if (saved && saved !== root.lang) void update({ locale: saved });
}

lastCheck = Date.now();
if (!navigator.onLine) network("offline");

function interactionText(key) {
  return shell.querySelector(`[data-interaction-copy="${key}"]`)?.textContent ?? "";
}

document.addEventListener("submit", async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.tripReply) return;
  event.preventDefault();
  const button = event.submitter;
  if (!(button instanceof HTMLButtonElement) || form.getAttribute("aria-busy") === "true" || !shell.dataset.replyApi) return;
  const data = new FormData(form);
  const message = form.querySelector(".reply-feedback");
  const details = form.closest(".trip-response");
  if (!message || !details) return;
  const payload = {
    action: form.dataset.tripReply, item: form.dataset.item, revision: form.dataset.version, proof: shell.dataset.replyProof,
    name: data.get("name"), choice: button.value, start: data.get("start"),
  };
  form.setAttribute("aria-busy", "true");
  for (const control of form.querySelectorAll("button")) control.disabled = true;
  message.textContent = interactionText("saving");
  try {
    const response = await fetch(shell.dataset.replyApi, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), cache: "no-store",
    });
    if (response.status === 409) {
      const detailsId = details.id;
      await update({ manual: true });
      const current = document.getElementById(detailsId)?.querySelector(".reply-feedback") ?? message;
      current.textContent = interactionText("replyConflict");
      return;
    }
    if (!response.ok) {
      message.textContent = interactionText(response.status === 400 ? "replyInvalid" : response.status === 404 || response.status === 403 ? "unavailableReply" : "replyError");
      return;
    }
    if (payload.action === "respond") {
      const answer = interactionText(payload.choice + "Saved");
      for (const control of form.querySelectorAll("button")) control.setAttribute("aria-pressed", String(control === button));
      const summary = details.querySelector(":scope > summary");
      if (summary) {
        const label = [...summary.childNodes].find(node => node.nodeType === Node.TEXT_NODE);
        if (label) label.nodeValue = answer;
      }
      const jump = shell.querySelector(`[data-reply-jump][href="#${CSS.escape(details.id)}"] [data-reply-jump-label]`);
      if (jump) {
        const source = shell.querySelector('[data-interaction-copy="viewReply"]');
        jump.textContent = source.textContent;
        jump.lang = source.lang;
      }
      message.textContent = answer;
    } else {
      message.textContent = interactionText("suggestionSent");
    }
  } catch {
    message.textContent = interactionText("replyError");
  } finally {
    form.removeAttribute("aria-busy");
    for (const control of form.querySelectorAll("button")) control.disabled = false;
  }
});
