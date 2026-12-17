import { localDate } from '../dates.ts';
import type { GuestEntry, HomeKey, HomeSection, ResolvedStay } from './model.ts';

export const maxPhotoBytes = 45_000;
export const maxGuidePhotos = 5;
export const maxGuideSteps = 5;

export function guidePhoto(value: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 || value.length > Math.ceil(maxPhotoBytes / 3) * 4) return;
  const bytes = Uint8Array.from(atob(value), character => character.charCodeAt(0));
  if (bytes.length < 24 || bytes.length > maxPhotoBytes || bytes[0] !== 255 || bytes[1] !== 216 ||
      bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217) return;
  const view = new DataView(bytes.buffer);
  let frame = false;
  let scan = false;
  let entropy = false;
  for (let i = 2; i < bytes.length - 1;) {
    if (entropy && bytes[i] !== 255) {
      i++;
      continue;
    }
    if (bytes[i] !== 255) return;
    const marker = bytes[i + 1];
    if (marker === 255) {
      i++;
      continue;
    }
    if (entropy && (marker === 0 || marker >= 208 && marker <= 215)) {
      i += 2;
      continue;
    }
    if (marker === 217) return frame && scan && i === bytes.length - 2 ? bytes : undefined;
    if (i + 4 >= bytes.length) return;
    const length = view.getUint16(i + 2);
    if (length < 2 || i + length + 2 > bytes.length) return;
    entropy = marker === 218;
    if (entropy) {
      if (!frame || length < 6) return;
      scan = true;
    } else if (marker === 192 || marker === 194) {
      if (length < 8 || frame) return;
      const height = view.getUint16(i + 5);
      const width = view.getUint16(i + 7);
      if (!width || !height || width > 960 || height > 960) return;
      frame = true;
    } else if (marker !== 224 && marker !== 219 && marker !== 196 && marker !== 221) {
      // Reject comments, EXIF and other metadata segments.
      return;
    }
    if (marker === 224 && (length !== 16 || String.fromCharCode(...bytes.subarray(i + 4, i + 9)) !== 'JFIF\0')) return;
    i += length + 2;
  }
}

export function effectiveGuide(stay: ResolvedStay) {
  const layers = [stay.profile, stay.stay.home, stay.member.home];
  const sections = new Map<HomeKey, HomeSection>();
  for (const layer of layers) for (const section of layer?.sections ?? []) sections.set(section.key, section);
  return { sections, contact: layers.findLast(layer => layer?.hostContact)?.hostContact };
}

export function guideAvailable(stay: ResolvedStay, now: Date) {
  return !stay.archived && localDate(now, stay.stay.timeZone) <= stay.stay.endDate;
}

export function activeEntry(stay: ResolvedStay, now: Date): GuestEntry | undefined {
  const entry = stay.member.entry;
  return entry && guideAvailable(stay, now) && Date.parse(entry.from) <= +now && +now < Date.parse(entry.until) ? entry : undefined;
}
