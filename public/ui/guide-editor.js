const form = document.querySelector('.owner-guide-form');
const error = form?.querySelector('[data-guide-photo-error]');

function withoutMetadata(encoded) {
  const bytes = atob(encoded);
  let image = bytes.slice(0, 2);
  for (let index = 2; index + 3 < bytes.length;) {
    if (bytes.charCodeAt(index) !== 255) break;
    const marker = bytes.charCodeAt(index + 1);
    if (marker === 218) return btoa(image + bytes.slice(index));
    const length = bytes.charCodeAt(index + 2) * 256 + bytes.charCodeAt(index + 3);
    const end = index + length + 2;
    if (length < 2 || end > bytes.length) break;
    // Safari's JPEG encoder adds metadata even when the source is a canvas.
    if (!(marker >= 224 && marker <= 239) && marker !== 254) image += bytes.slice(index, end);
    index = end;
  }
  throw new Error('Unsupported JPEG encoding');
}

async function resize(file) {
  if (file.size > 16 * 1024 * 1024) throw new Error('Photo exceeds input size limit');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    for (const width of [900, 680, 480, 320]) {
      const scale = Math.min(1, width / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d', { alpha: false });
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.73, .60, .47]) {
        const jpeg = canvas.toDataURL('image/jpeg', quality);
        if (!jpeg.startsWith('data:image/jpeg;base64,')) continue;
        const trimmed = withoutMetadata(jpeg.split(',')[1]);
        if (trimmed.length <= 60_000) return trimmed;
      }
    }
    throw new Error('Photo exceeds size limit');
  } finally {
    URL.revokeObjectURL(url);
  }
}

let processing = false;
form?.addEventListener('submit', async event => {
  const selected = [...form.querySelectorAll('[data-guide-file]')].filter(input => input.files?.length);
  if (!selected.length) return;
  event.preventDefault();
  if (processing) return;
  processing = true;
  error.hidden = true;
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    const photos = await Promise.all(selected.map(input => resize(input.files[0])));
    selected.forEach((input, index) => {
      const step = input.closest('details');
      step.querySelector('input[type=hidden]').value = photos[index];
      const remove = step.querySelector('input[type=checkbox]');
      if (remove) remove.checked = false;
      input.value = '';
    });
  } catch {
    error.hidden = false;
    error.scrollIntoView({ block: 'nearest' });
  } finally {
    if (submit) submit.disabled = false;
    processing = false;
  }
  if (error.hidden) form.requestSubmit(submit ?? undefined);
});
