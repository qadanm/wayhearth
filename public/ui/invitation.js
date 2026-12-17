const link = document.querySelector('[data-open-invitation]');
const notice = document.querySelector('[data-incomplete]');
const languages = document.querySelector('[data-invite-languages]');

function openTarget() {
  const token = location.hash.slice(1);
  const valid = /^[A-Za-z0-9_-]{32}$/.test(token);
  if (languages) {
    for (const option of languages.querySelectorAll('[data-invite-language]')) option.hash = valid ? '#' + token : '';
    languages.hidden = false;
  }
  if (notice) notice.hidden = valid;
  if (!link) return;
  link.hidden = !valid;
  if (!valid) {
    link.removeAttribute('href');
    return;
  }
  const target = new URL('/' + token, location.origin);
  target.searchParams.set('lang', document.documentElement.lang);
  link.href = target.pathname + target.search;
}

openTarget();
window.addEventListener('hashchange', openTarget);
