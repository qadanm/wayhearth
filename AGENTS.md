# Wayhearth agent guide

Use Node 24.22 or newer within Node 24. Install with `npm ci`, build with `npm run build`, and run `npm test`. `npm run check:agent` packages the runtime and SDK, installs them into a separate project, and exercises that installation with fictional data.

## Start here

| Task | Files |
| --- | --- |
| Configure or run the service | [Cloudflare](deploy/worker/README.md), [Node and Docker](SELF-HOSTING.md), [installation schema](schemas/installation.schema.json) |
| Read an itinerary from another app | [SDK](sdk/README.md), [viewer OpenAPI](schemas/viewer.openapi.yaml) |
| Create or revise plans with an agent | [Agent API](docs/AGENT-API.md), [Organizer](OWNER.md) |
| Change host availability or guide access | `src/stay/guide.ts`, `src/stay/projection.ts`, `server/availability.ts`, `tests/cloudflare-organizer.test.ts` |
| Change recipient scope | `src/projection.ts`, `src/store.ts`, `server/owner-records.ts`, `tests/trip-collaboration.test.ts` |
| Change a stay | `src/stay/`, `public/ui/stay.js`, `tests/fixtures/stay.ts` |
| Add a language | [LOCALIZATION.md](LOCALIZATION.md), `examples/locales/`, `src/i18n/` |
| Ship an artifact | [RELEASE.md](RELEASE.md), `scripts/pack-runtime.mjs`, `scripts/build-pages.mjs` |

## Working constraints

- Keep real trip records, capability paths, keys, screenshots, and SQLite files outside the checkout. Use fictional data in tests, examples and CI.
- Use the projection and authorization code for pages, exports and calendars. A different representation must enforce the same scope.
- Preserve event IDs and calendar UIDs across edits. Add migrations instead of editing applied SQL.
- Keep preview, validate, and review actions read-only. Preserve revision checks on writes. When a write returns HTTP 409, fetch and review a fresh version before trying again.
- Preserve authored text and localization fallbacks. Test at narrow widths and in both reading directions.
- Keep Pages static. Apply public-site changes through the explicit build inventory in `scripts/build-pages.mjs`.

Before opening a patch, run the checks for every changed entry point. Summarize expected data and compatibility changes in the PR. A browser engine run is evidence about that engine. Record physical devices separately.
