# Linden Room consumer

This synthetic consumer uses two inspected Wayhearth tarballs and its own configuration and content. The organizer API creates fictional records and scopes each issued link. The SDK reads the Trip and verifies that calendar identity survives a language switch. The verification also checks enabled modules, the installation’s typography direction and colors, each viewer route’s language, browser export entry points, and link revocation.

From this directory, run `npm ci --ignore-scripts` to restore the exact installation, then `npm run verify` for standalone Trips and a combined installation where two guests share one canonical trip with separate links. Set `WAYHEARTH_EXAMPLE_CATALOGS` to the directory containing `reading-room.json` to exercise standalone Stays with its own activity catalog. Set `WAYHEARTH_EXAMPLE_LOCALES` to the directory containing the `es-419`, `de-DE` and `nl-NL` packs to exercise Spanish-only Trips, German-only Trips and the Dutch/German combined installation. Each pack uses its configured pack ID as its directory name.

Choose `WAYHEARTH_EXAMPLE_KEEP=1` to retain local synthetic databases and a protected file of links for review. The harness always stops its local server processes.
