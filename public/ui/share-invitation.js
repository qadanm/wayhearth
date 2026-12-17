const link = document.querySelector('#invitation-url');
const share = document.querySelector('[data-native-invitation]');
const copy = document.querySelector('[data-copy-invitation]');
const feedback = document.querySelector('[data-share-feedback]');

async function copyLink() {
  try {
    await navigator.clipboard.writeText(link.value);
    feedback.textContent = feedback.dataset.copied;
  } catch {
    link.closest("details").open = true;
    link.focus();
    link.select();
    feedback.textContent = feedback.dataset.manual;
  }
}

copy.hidden = false;
copy.addEventListener('click', copyLink);
if (typeof navigator.share === 'function') {
  share.hidden = false;
  share.addEventListener('click', async () => {
    try { await navigator.share({ url: link.value }); }
    catch (error) { if (error?.name !== 'AbortError') await copyLink(); }
  });
}
