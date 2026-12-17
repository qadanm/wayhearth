addEventListener('pagehide', () => {
  document.querySelector('.guest-access-code')?.replaceChildren();
});
addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
