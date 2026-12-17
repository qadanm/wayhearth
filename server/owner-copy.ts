import { packedCopy } from '../src/i18n/runtime.ts';
const en = {
  title: 'Organizer', setup: 'Sign in to organize', credential: 'Organizer access key', signIn: 'Sign in',
  signOut: 'Sign out', credentialHelp: 'Use the key supplied when this installation was set up.',
  library: 'Plans and guides', empty: 'Create a trip or stay to get started.',
  newTrip: 'Create a trip', newStay: 'Create a stay', trip: 'Trip', stay: 'Stay', guide: 'Home guide',
  firstDay: 'First day', lastDay: 'Last day', zone: 'Time zone', planName: 'Trip name', stayName: 'Stay name',
  english: 'English', guestName: 'Guest name', area: 'Area', firstEvent: 'First plan',
  firstEventHelp: 'An optional all-day plan on the first day.', save: 'Save', edit: 'Edit',
  choose: 'Share this view', preview: 'Preview access', scopedPreview: 'Recipient preview',
  confirm: 'Create link', expires: 'Expires on', expiresHelp: 'Access ends at midnight UTC at the start of this date.',
  forwarding: 'Anyone who gets this link can open the same view and download it. Share it with the intended recipient.',
  done: 'Link created', linkNote: 'Copy the link now. The organizer only keeps a reference after this page.',
  sent: 'Guest link', calendar: 'Calendar', noEvents: 'No events in this view.', optional: 'Optional plans',
  home: 'Home instructions', noDetails: 'No instructions have been added.', activities: 'Activity ideas',
  links: 'Share links', revoke: 'Revoke', inactive: 'Inactive', ref: 'Reference', revokeWarning: 'Revoking ends online access. Copies already downloaded stay with the recipient.',
  expert: 'Import, edit or export JSON', editHelp: 'Keep the same ID to update a record. Validate changes before you save.',
  inspect: 'Validate', publish: 'Apply changes', data: 'JSON document', valid: 'Validation passed.',
  createRecord: 'This will create a record.', updateRecord: 'This will update an existing record.',
  noChange: 'The document matches the saved record.', saved: 'Saved. Any links already issued use the updated content.',
  revoked: 'Link revoked.', back: 'Back to organizer', versionConflict: 'The record changed. Open it again before saving or sharing.',
  invalid: 'Check the fields and try again.', denied: 'Sign in again to continue.', wait: 'Too many attempts. Try again in a few minutes.',
  missing: 'This record is unavailable.', request: 'The request could not be completed.',
  privacy: 'Keep access codes, passwords, booking references and exact home addresses out of shared content.',
  deleteNote: 'For link retirement, use Revoke in the list before changing access for an existing recipient.',
  view: 'View', section: 'Section', noLinks: 'No links issued.', copy: 'Copy this address', scheduled: 'Schedule',
  offline: 'The organizer does not use live providers to validate edits.',
  traveler: 'Traveler', observer: 'Observer', family: 'Family', pickup: 'Pickup', organizerView: 'Organizer view',
  unknownDate: 'Departure date to confirm', venueNotes: 'Activity source update', outing: 'Confirmed outing',
  tripDetails: 'Trip details', stayDetails: 'Stay details', addPlan: 'Add a day plan', activityDate: 'Day',
  guideTitle: 'Guide name', arrivalNotes: 'Instructions for arrival', chooseGuide: 'Reusable home guide', noGuide: 'No home guide',
  advanced: 'Edit all fields as JSON', newGuide: 'Create a home guide', optionalDay: 'Keep this in the separate optional plan',
};

export type OwnerCopy = typeof en;
export const ownerCopy = { en };

export function ownerMessages(locale: string) {
  return locale === 'en' ? ownerCopy[locale] : packedCopy(locale, 'owner', en);
}
