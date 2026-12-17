# Contributing to Wayhearth

Build and test with Node 24.22 or newer in the Node 24 release line. Run `npm ci`, `npm run build` and `npm test` from this directory. Use synthetic records and publish no actual recipient link or private itinerary in an issue or test artifact.

Keep runtime behavior in the shared handler and its projections. Changes to links, calendars, locales, authorization or migrations should carry a scoped regression test. Prefer an explicit update to the security contract when a change alters what a recipient can see. Report any suspected disclosure privately.

Locale proposals should include a complete pack, source key and placeholder checks, native or fluent language review, test screenshots and licenses for any fonts. Pack metadata and text validation are available in `schemas/README.md`. An accepted contribution should be suitable for MIT redistribution and preserve existing notices.
