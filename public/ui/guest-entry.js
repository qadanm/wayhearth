const wifiPassword = document.querySelector('[data-guest-wifi-password]');
wifiPassword?.addEventListener('click', () => wifiPassword.select());

addEventListener('pagehide', () => {
  document.querySelector('.guest-access-code')?.replaceChildren();
});
addEventListener('pageshow', event => {
  if (event.persisted) location.reload();
});
