# Cloudflare viewer adapter

The Worker serves scoped itinerary and stay views from D1. The authenticated organizer in this release runs on Node and SQLite. Use the Node runtime when you need the complete organizer and viewer on one installation.

The example binds the Worker to D1 and the built browser assets. It ships with no route and no cron. Review the [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/) and [D1 migration commands](https://developers.cloudflare.com/d1/wrangler-commands/) before creating an environment. Replace the D1 placeholder in a local copy. Set the `INSTALLATION_CONFIG` variable to the serialized [installation configuration](../../examples/config-combined.json), which selects manual mode. Use a separate D1 database and route for development.

Run `npm run build` before serving the assets. Apply the migrations, then start Wrangler locally with your configuration and generated assets. To exercise the adapter without an account, run `npm test`; the locale integration suite runs the real Worker against synthetic D1 data in Miniflare.

Recipient URLs are private data. Configure request logging at both the proxy and Worker layer accordingly. Host the public demo separately on GitHub Pages.
