const token = location.hash.slice(1);
const link = document.querySelector('[data-open-invitation]');
if (/^[A-Za-z0-9_-]{32}$/.test(token) && link) {
  const target = new URL('/' + token, location.origin);
  target.searchParams.set('lang', document.documentElement.lang);
  link.href = target.pathname + target.search;
  link.hidden = false;
} else {
  const notice = document.querySelector('[data-incomplete]');
  if (notice) notice.hidden = false;
}
