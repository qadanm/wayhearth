# Run Wayhearth on Cloudflare

Cloudflare Workers runs the organizer and guest views. D1 stores trips, stays, links, and guest replies. A SQLite-backed Durable Object keeps the organizer session. You can use your own hostname or the Worker’s account subdomain. The same installation settings, language packs, activity catalogs, and organizer API work on [Node and Docker](../../SELF-HOSTING.md).

## Set up Cloudflare resources

Start from the source archive of a [Wayhearth release](https://github.com/qadanm/wayhearth/releases) and use Node 24.22 or later in the Node 24 line. From that release directory, install dependencies, build the browser assets, and create a D1 database. Sign in with Wrangler if your terminal is new to Cloudflare.

```sh
npm ci
npm run build
npx --yes wrangler@4.175.0 d1 create wayhearth-data
```

If your installation uses a custom language pack or activity catalog, create a KV namespace too.

```sh
npx --yes wrangler@4.175.0 kv namespace create wayhearth-content
```

## Prepare the installation

Set `D1_ID` to the database ID returned by Wrangler and `WAYHEARTH_ORIGIN` to the URL you will share. For an account subdomain, enter the exact `https://wayhearth.<account-subdomain>.workers.dev` URL shown in Cloudflare. For a custom domain, choose a hostname on an active Cloudflare zone. The hostname becomes part of every guest and calendar link. [Custom domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) · [workers.dev](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/)

```sh
deployment="$(mktemp -d)/wayhearth"
npm run cloudflare:configure -- \
  --worker wayhearth \
  --origin "$WAYHEARTH_ORIGIN" \
  --database-id "$D1_ID" \
  --installation ./examples/config-combined.json \
  --output "$deployment"
```

Use `--database-name` if you chose a different database name. Use `--account-id` if your Cloudflare login can deploy to more than one account. `--installation` accepts the same JSON as `WAYHEARTH_CONFIG` and takes priority when both are set. To use installed packs or catalogs, set `WAYHEARTH_LOCALES` and `WAYHEARTH_CATALOGS` and add `--kv-id "$KV_ID"`. The command validates your installation and produces a private `wrangler.json`. It also prepares `kv.json` with the declared pack messages, fonts, and catalogs when the installation needs them. [Installation settings](../../schemas/installation.schema.json) · [Language packs](../../LOCALIZATION.md)

The two files are deployment inputs. Keep your owner key and itinerary records in separate private storage. Use a new output directory for each deployment and generate it from the release you’re installing.

## Deploy

Use Wrangler to apply the migrations and upload the prepared content. If the installation generated `kv.json`, upload it to its configured namespace before deploying.

```sh
npx --yes wrangler@4.175.0 d1 migrations apply DB --remote -c "$deployment/wrangler.json"
if test -f "$deployment/kv.json"; then
  npx --yes wrangler@4.175.0 kv bulk put "$deployment/kv.json" \
    --binding LOCALE_PACKS --remote -c "$deployment/wrangler.json"
fi
npx --yes wrangler@4.175.0 deploy --dry-run -c "$deployment/wrangler.json"
```

For the first deployment, generate a private owner key and include it as a Worker secret. Use the same key to sign in at `/owner`. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

```sh
node --input-type=module - "$deployment/owner-secrets.json" <<'JS'
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const key = randomBytes(32).toString('base64url');
writeFileSync(process.argv[2], JSON.stringify({ WAYHEARTH_OWNER_KEY: key }) + '\n', { mode: 0o600, flag: 'wx' });
JS
npx --yes wrangler@4.175.0 deploy \
  -c "$deployment/wrangler.json" \
  --secrets-file "$deployment/owner-secrets.json"
```

Open `/owner` on your HTTPS hostname. Create a fictional trip or stay, preview a recipient, and verify that the scoped view and calendar open without the organizer cookie. For a trip stop, try an RSVP and publish a new time on the same link. Revoke the test link after the check. Use the organizer to import your actual records and issue the links you intend to share. [Organizer guide](../../OWNER.md)

## Upgrade and recover

Download the next release and run the preparation command with the **existing Worker name, public origin, D1 ID, and KV ID**. Keep the source installation JSON and pack files with your installation. Record a D1 Time Travel bookmark or export a private backup before applying migrations. Run the deployment commands using the new configuration. An upgrade on the existing Worker keeps its stored secret, so use `wrangler deploy -c "$deployment/wrangler.json"` without a secrets file. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) · [Worker rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)

Verify backups in an isolated installation. When restoring a database, reapply any link revocations made since the restore point before reopening it to guests. Keep recipient URLs out of request logs. If you use Cloudflare Access, apply it to `/owner` and its subpaths so scoped guest links remain usable by their recipients. [Application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/)

For local development, prepare a configuration with a loopback HTTP origin and use Wrangler’s `--local` and `--persist-to` flags. Supply the organizer key in a protected `.dev.vars` beside the generated configuration. The repository’s Cloudflare integration test uses the same preparation command with fictional data.
