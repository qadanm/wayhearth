const demo = document.querySelector('[data-demo]');
const viewLinks = Array.from(demo.querySelectorAll('[data-view-link]'));
const announcer = demo.querySelector('[data-announcer]');
const views = viewLinks.map((link) => document.getElementById(link.hash.slice(1)));
const save = demo.querySelector('[data-save]');
const activityKey = 'wayhearth-demo-waterfront';
const encoder = new TextEncoder();

function showView(moveFocus = false) {
  const active = viewLinks.findIndex((link) => link.hash === location.hash);
  const current = active < 0 ? 0 : active;
  for (const [index, link] of viewLinks.entries()) {
    views[index].hidden = index !== current;
    if (index === current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  announcer.textContent = '';
  if (moveFocus) {
    const heading = views[current].querySelector('h2');
    heading.tabIndex = -1;
    heading.focus();
  }
}

for (const link of viewLinks) {
  link.addEventListener('click', (event) => {
    if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    showView(true);
  });
}
window.addEventListener('hashchange', () => {
  if (location.hash !== '#main') showView();
});
demo.classList.add('demo-enhanced');
showView();

for (const control of demo.querySelectorAll('[data-controls], [data-calendar="optional"], [data-save]')) {
  control.hidden = false;
}

function setSaved(state) {
  save.setAttribute('aria-pressed', String(state));
  save.querySelector('span').textContent = state ? save.dataset.saved : save.dataset.unsaved;
}
try { setSaved(sessionStorage.getItem(activityKey) === 'saved'); } catch {}
save.addEventListener('click', () => {
  const state = save.getAttribute('aria-pressed') !== 'true';
  setSaved(state);
  try {
    if (state) sessionStorage.setItem(activityKey, 'saved');
    else sessionStorage.removeItem(activityKey);
  } catch {}
  announcer.textContent = state ? demo.dataset.savedMessage : demo.dataset.removedMessage;
});

function calendarText(value) {
  return value.replaceAll('\\', '\\\\').replaceAll(/\r?\n/g, '\\n').replaceAll(',', '\\,').replaceAll(';', '\\;');
}

function foldLine(line) {
  let result = '';
  let length = 0;
  for (const symbol of line) {
    const bytes = encoder.encode(symbol).byteLength;
    if (length + bytes > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += symbol;
    length += bytes;
  }
  return result;
}

function downloadCalendar(control) {
  const section = control.closest('.demo-view');
  const selector = control.dataset.calendar === 'optional' ? '[data-event][data-optional]' : '[data-event]:not([data-optional])';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wayhearth//Fictional browser demo//EN', 'CALSCALE:GREGORIAN'];
  for (const event of section.querySelectorAll(selector)) {
    const title = event.querySelector('[data-event-title]').textContent;
    lines.push('BEGIN:VEVENT', `UID:${event.dataset.event}@demo.wayhearth.invalid`, 'DTSTAMP:20261217T000000Z',
      `DTSTART:${event.dataset.start}`, `DTEND:${event.dataset.end}`,
      `SUMMARY;LANGUAGE=${document.documentElement.lang}:${calendarText(title)}`, 'END:VEVENT');
  }
  const file = new Blob([lines.concat('END:VCALENDAR', '').map(foldLine).join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.download = `wayhearth-demo-${section.id}${control.dataset.calendar ? '-optional' : ''}.ics`;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

for (const control of demo.querySelectorAll('[data-calendar]')) {
  control.addEventListener('click', () => {
    try {
      downloadCalendar(control);
      announcer.textContent = demo.dataset.downloaded;
    } catch {
      announcer.textContent = demo.dataset.downloadError;
    }
  });
}

for (const control of demo.querySelectorAll('[data-share]')) {
  control.addEventListener('click', async () => {
    const section = control.closest('.demo-view');
    const url = new URL(location.href);
    url.hash = section.id;
    if (navigator.share) {
      try {
        await navigator.share({ title: document.title, url: url.href });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(url.href);
      announcer.textContent = demo.dataset.copied;
    } catch {
      const fallback = section.querySelector('[data-copy]');
      const input = fallback.querySelector('input');
      input.value = url.href;
      fallback.hidden = false;
      input.focus();
      input.select();
    }
  });
}

const replyDemo = demo.querySelector('[data-demo-reply]');
const replyKey = 'wayhearth-demo-stop';
const replyChoices = ['Going', 'Maybe', 'Can’t go'];
let trial = {};
try {
  const saved = JSON.parse(sessionStorage.getItem(replyKey) ?? '{}');
  trial = { moved: saved?.moved === true, proposed: saved?.proposed === true, choice: replyChoices.includes(saved?.choice) ? saved.choice : null };
} catch {}

function paintReply() {
  const time = trial.moved ? '4:00 PM' : '3:00 PM';
  const timestamp = trial.moved ? '2027-05-08T16:00:00-07:00' : '2027-05-08T15:00:00-07:00';
  for (const node of [replyDemo.querySelector('[data-demo-stop-time]'), demo.querySelector('[data-demo-stop-event] time')]) {
    node.textContent = time;
    node.dateTime = timestamp;
  }
  const event = demo.querySelector('[data-demo-stop-event]');
  event.dataset.start = trial.moved ? '20270508T230000Z' : '20270508T220000Z';
  event.dataset.end = trial.moved ? '20270509T010000Z' : '20270509T000000Z';
  demo.querySelector('[data-demo-stop-detail]').textContent = trial.moved ? 'Meet near the harbor from 4 to 6 PM.' : 'Meet near the harbor from 3 to 5 PM.';
  demo.querySelector('#friends .demo-next h3').textContent = 'Free to meet after ' + (trial.moved ? '4 PM' : '3 PM');
  replyDemo.querySelector('[data-demo-reply-status]').textContent = trial.choice ? 'Reply saved. ' + trial.choice + '.'
    : trial.moved ? 'The time changed on this same link. Reply again for 4:00 PM.'
    : trial.proposed ? 'Suggestion sent in the demo. Switch to organizer to publish it.' : '';
  for (const button of replyDemo.querySelectorAll('[data-demo-choice]')) {
    button.setAttribute('aria-pressed', String(button.dataset.demoChoice === trial.choice));
  }
  replyDemo.querySelector('[data-demo-propose]').hidden = trial.moved === true;
  replyDemo.querySelector('[data-demo-host]').hidden = !trial.proposed || trial.moved === true;
  replyDemo.querySelector('[data-demo-reset]').hidden = !trial.moved && !trial.proposed && !trial.choice;
  try { sessionStorage.setItem(replyKey, JSON.stringify(trial)); } catch {}
}
replyDemo.hidden = false;
paintReply();
replyDemo.addEventListener('click', event => {
  const control = event.target.closest('button');
  if (!control) return;
  if (control.dataset.demoChoice) trial.choice = control.dataset.demoChoice;
  else if (control.hasAttribute('data-demo-propose')) trial.proposed = true;
  else if (control.hasAttribute('data-demo-publish')) trial = { moved: true };
  else if (control.hasAttribute('data-demo-reset')) trial = {};
  paintReply();
  if (control.hasAttribute('data-demo-publish') || control.hasAttribute('data-demo-reset')) replyDemo.querySelector('[data-demo-choice]').focus();
});
