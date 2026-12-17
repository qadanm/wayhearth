# Run Wayhearth on Cloudflare

Workers serve the organizer and the guest app. D1 stores trips, stays, calendar identities, RSVPs, and proposals. A SQLite-backed Durable Object stores the organizer session and its sign-in attempt limit. The viewer also works without organizer credentials. Keep the application on a dedicated hostname. The public synthetic demo can stay on GitHub Pages.

## Create an installation

Use the tagged Wayhearth source, Node 24.22 or newer in the Node 24 line, and the Wrangler version used below. Build the browser assets and create a dedicated database.

```sh
npm ci
npm run build
cp deploy/worker/wrangler.example.jsonc deploy/worker/wrangler.local.jsonc
npx --yes wrangler@4.175.0 d1 create wayhearth
```

In the local configuration, set the Worker name and database ID. Under `vars`, set `INSTALLATION_CONFIG` to the JSON string of your [installation settings](../../examples/config-combined.json). Set `OWNER_ORIGIN` to the exact HTTPS origin, without a path. Set `routes` to the approved custom domain. Keep `workers_dev` and `preview_urls` disabled. The serialized settings must fit in a 5 KB Worker binding. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

For an installation with custom language or activity packs, create a dedicated KV namespace and bind it as `LOCALE_PACKS`. Put each pack's combined `{ "manifest": {}, "messages": {} }` document under its pack ID. Put font binaries under `<pack-id>/<filename>`, and each activity catalog under `catalog/<catalog-id>`. The runtime validates these files exactly as it does on Node. Import personal records through the organizer rather than putting them in KV or static assets. [Locale pack format](../../LOCALIZATION.md)

Run the migrations and dry run against the exact configuration you intend to deploy.

```sh
npx --yes wrangler@4.175.0 d1 migrations apply DB --remote -c deploy/worker/wrangler.local.jsonc
npx --yes wrangler@4.175.0 deploy --dry-run -c deploy/worker/wrangler.local.jsonc
```

Deploy with a `WAYHEARTH_OWNER_KEY` Worker secret. Use a randomly generated base64url value of at least 32 characters. Keep its local source owner-readable only. Wrangler accepts a protected file of secrets via `deploy --secrets-file`. Rotate the key to invalidate existing organizer sessions. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## Verify the installation

1. With fictional data, sign in at `/owner`, import a trip and a stay, and preview each recipient before issuing a link. A link should work without the organizer cookie.
2. Exercise RSVP, a proposed change, publishing the new time, and refreshing the same invitation and calendar. Confirm that the invitation preview contains generic artwork and that the protected itinerary and feeds have private, no-store and noindex headers.
3. Verify that snapshots, calendar subscriptions, and exports respect the selected audience and language. Revoke a test link and confirm that its page and feeds stop working.
4. Keep a private D1 backup and verify a restore in an isolated installation. Record the D1 Time Travel bookmark before migrating. Reapply revocations made since a restore point before reopening the installation. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
5. Keep recipient URLs out of request logs, analytics, and tracing. Scope any Access policy to the organizer, including its API, and leave guest capability routes available to the people holding the links. [Cloudflare Access paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)

For local development, apply the migrations with `--local`, add the owner key in an ignored `.dev.vars` file, and set `OWNER_ORIGIN` to the actual localhost origin. Run `npm test` for a Workerd and D1 rehearsal that uses fictional records and an externally installed RTL test pack.
