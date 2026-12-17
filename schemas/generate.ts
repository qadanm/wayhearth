import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import { z } from 'zod';
import { installationSchema } from '../src/installation.ts';

const schema = z.toJSONSchema(installationSchema, { target: 'draft-2020-12' });
const published = {
  ...schema,
  title: 'Wayhearth installation v1',
  description: 'Installation settings only. Runtime validation also checks locale coverage, module and provider compatibility, and deployment privacy. Keep credentials and trip data outside this file.',
  allOf: [
    { not: { properties: { modules: { properties: { trips: { const: false }, stays: { const: false } } } } } },
    {
      if: { properties: { providers: { properties: { mode: { enum: ['manual', 'fixture'] } } } } },
      then: { properties: { providers: { properties: { enabled: { maxItems: 0 } } } } },
    },
    { properties: { privacy: { properties: { allowExternalEmbeds: { const: false }, allowedEmbedOrigins: { maxItems: 0 } } } } },
  ],
};
await writeFile(new URL('./installation.schema.json', import.meta.url), JSON.stringify(published, null, 2) + '\n');
