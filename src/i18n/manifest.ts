import { stayMessages } from '../stay/copy.ts';
import { tripMessages } from '../ui-copy.ts';
import { exportActionMessages, exportMessages } from './export-messages.ts';
import { languages } from './format.ts';
import { projectionMessages } from './projection-copy.ts';

// The reference registry supplies the string and namespace structure for pack validation.
// Renderers resolve the active installation pack independently of this manifest.
export const messageManifest = {
  trip: tripMessages,
  guest: stayMessages,
  projection: projectionMessages,
  exports: exportMessages,
  exportActions: exportActionMessages,
  languageNames: { en: { localName: languages.en } },
};
