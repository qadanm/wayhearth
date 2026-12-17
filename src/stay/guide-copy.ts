import { runtimePack } from '../i18n/runtime.ts';

export const guideMessages = {
  essentials: 'Around the house',
  bathroom: 'Towels & toiletries',
  kitchen: 'Drinking water & kitchen',
  arrival: 'Getting in',
  entryCode: 'View entry code',
  codeAvailableFrom: 'Entry code available from',
  backToGuide: 'Back to home guide',
  hostBusy: 'Host is busy',
  upcomingBusy: 'Host busy times',
  checkWithHost: 'Ask your host for the details.',
  guideSection: 'Guide section',
  step: 'Instruction',
  photo: 'Choose a photo',
  removePhoto: 'Remove photo',
  photoFailed: 'This photo could not be prepared. Try another image.',
  busyWindows: 'Host busy times',
  busyImport: 'Paste the busy times from a local calendar import. Only add times you want this guest to see.',
  busyIntervals: 'Busy times (JSON)',
  guidePhotoHelp: 'Add an instruction for each photo. Keep codes, names and personal documents out of the picture.',

  arrivalGuide: 'Add what guests need to get in, get settled, and find things.',
  entryHelp: 'Use the entry code only during your stay.',
  entryTitle: 'Guest entry code',
  entryName: 'Label shown to guest',
  revealFrom: 'Available from',
  revealUntil: 'Available until',
  clearEntry: 'Remove this entry code',
  existingEntry: 'Leave the code blank to keep the current one.',
  savedPhoto: 'Photo saved',
  everyDay: 'During your stay',
} as const;

export function guideCopy(locale: string) {
  const messages = runtimePack(locale)?.messages;
  return Object.fromEntries(Object.entries(guideMessages).map(([key, value]) =>
    [key, messages?.['guide.' + key] ?? value],
  )) as Record<keyof typeof guideMessages, string>;
}
