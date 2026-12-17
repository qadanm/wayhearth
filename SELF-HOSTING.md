# Run Wayhearth with Node or Docker

The native server uses Node 24.22.0 or newer in the Node 24 release line and its bundled SQLite. The Docker image uses Node 24.22.3. For a Workers and D1 installation, follow [Deploy on Cloudflare](https://github.com/qadanm/wayhearth/tree/main/deploy/worker). Manual mode uses no provider credentials or vendor requests.

## First start on a laptop

```sh
npm ci
npm run build:exports
node server/cli.ts init-owner
node server/server.ts
```

Open [the owner page](http://127.0.0.1:8787/owner) and enter the key from `~/.local/share/wayhearth/owner.key`. Keep the key private. SQLite and the owner key are created outside the checkout. The SQLite file and the key are each readable and writable only by their owner. To use another private directory, set `WAYHEARTH_DATA_DIR` in the environment before running both commands. Set `WAYHEARTH_CONFIG` to a path containing installation settings if you need to change defaults. Use `node server/cli.ts doctor` to check the selected modules, default language and migration status without echoing a key or share URL.

Leaving the owner key absent keeps the owner page disabled. If the key is lost, stop the application, move the old key out of the data directory, use `init-owner`, and restart. Restarting ends existing owner sessions. Control access to the backup and data directory separately from editor access.

## Install a published release

Download the runtime tarball, the optional viewer SDK tarball, and `SHA256SUMS` from [GitHub Releases](https://github.com/qadanm/wayhearth/releases). Verify the selected tarballs against the checksums before installing. For v0.2.1, run this in a dedicated directory containing the downloaded files.

```sh
shasum -a 256 -c --ignore-missing SHA256SUMS
npm init -y
npm install --ignore-scripts --save-exact ./qadanm-wayhearth-runtime-0.2.1.tgz
# Install the SDK if the project also reads scoped itineraries from code.
npm install --ignore-scripts --save-exact ./qadanm-wayhearth-0.2.1.tgz
```

Keep the downloaded archives and lockfile together so `npm ci --ignore-scripts` can repeat the installation. Set `WAYHEARTH_DATA_DIR` to a private persistent directory and set any installation configuration and locale or catalog paths. Run `npx --no-install wayhearth init-owner` and `npx --no-install wayhearth-server` from the consumer project.

## Build and exercise release artifacts from source

From the Wayhearth checkout, create a new artifact directory outside the checkout. The pack command builds the browser exports and writes the review receipt used by the installation helper.

```sh
node scripts/pack-runtime.mjs /absolute/private/path/wayhearth-artifacts
node scripts/install-packaged-consumer.mjs /absolute/private/path/wayhearth-artifacts /absolute/private/path/linden-room
```

The two inspected npm tarballs contain the portable runtime and the viewer SDK. The runtime tarball carries pinned production dependencies and exposes the `wayhearth` and `wayhearth-server` commands. Use it in your own clean project, start against a private data directory and keep configuration with that installation. The installation helper provides a separate synthetic project with a lockfile and an exercise of the organizer and viewer APIs. Versioned archives and checksums are available on GitHub Releases.

```sh
cd /absolute/private/path/linden-room
npm ci --ignore-scripts
npm run verify
```

## Try synthetic records

Choose a new directory. The demo command refuses an existing directory. By default it creates one trip, one stay, and two separate guest links. Set `WAYHEARTH_CONFIG` to a trip-only or stay-only example before creating the demo to see how either module works independently.

```sh
demo_parent="$(mktemp -d)"
node server/cli.ts demo "$demo_parent/example"
WAYHEARTH_DATA_DIR="$demo_parent/example" WAYHEARTH_CONFIG="$demo_parent/example/demo-installation.json" node server/server.ts
```

Open the links recorded in the demo directory's protected `demo-links.json`. Stop the regular server first if it already occupies port 8787. To run both, set `WAYHEARTH_PORT` to a different port for both commands. The demo always uses manual provider mode.

## Docker Compose

Run the service on a machine with Docker and the Compose plugin. The default service port is published to host loopback. Its application starts as a non-root user with a read-only root filesystem and a named volume for SQLite and local credentials.

```sh
docker compose up -d --build
docker compose exec wayhearth node server/cli.ts init-owner
docker compose restart wayhearth
```

On your own terminal, retrieve the key from `/var/lib/wayhearth/owner.key` inside the container. Use it on the owner page. Keep the volume private and retain it when rebuilding or upgrading the image.

For a custom installation, put `installation.json` and any `locales` and `catalogs` directories in a dedicated directory that the container's Node user can read. Set `WAYHEARTH_INSTALLATION_DIR` to its absolute path and add the read-only override.

```sh
docker compose -f compose.yaml -f compose.installation.yaml up -d --build
```

Set `WAYHEARTH_HOST_PORT` and `WAYHEARTH_ORIGIN` together when changing the loopback port. Supply a distinct Compose project name for each installation so the named volumes remain independent. The default image is `wayhearth:local`; set `WAYHEARTH_IMAGE` to a specific reviewed image when rehearsing an upgrade. [Docker Compose named volumes](https://docs.docker.com/reference/compose-file/volumes/)

## Use your own activity catalog

List the catalog IDs in `catalogs` in installation settings and set `WAYHEARTH_CATALOGS` to their directory. Each `<id>.json` file uses the [reading room example](examples/catalogs/reading-room.json) structure. Its IDs begin with the catalog ID. The app validates all authored languages, admission status, dates, hours and public source URLs at startup. Use the region-neutral stay setting for these installation activities. Add only sources you trust and set hours and prices to uncertain if you lack current evidence. The viewer does not contact source sites. For Workers, put the same document at `catalog/<id>` in the installation's configured data namespace.

[Install and check language packs](LOCALIZATION.md) describes the matching locale settings.

## Bind a shareable address

On a public deployment, put a TLS reverse proxy in front of Wayhearth and set `WAYHEARTH_ORIGIN` to the exact public HTTPS origin. Preserve the original `Host` header to the application. The application checks it against the configured origin, so proxy-generated or arbitrary host names cannot change share or sign-in URLs. With the default local binding, only the local reverse proxy can reach the service. If deploying inside a network, restrict direct access to the app port. `WAYHEARTH_LOCAL_PORT_PROXY=1` is for the Compose loopback bridge only.

Guest URLs are bearer capabilities. Disable buffering/caching and full-path access logs on all viewer and calendar routes at your reverse proxy. Keep HTTPS receipts and saved links as private as the plan they reveal. `/healthz` responds with generic status and no records.

## Upgrade, back up and restore

Make a database backup before changing releases. Store it in a new file outside public or web-served directories. Backups preserve link digests and private data, so limit file access.

```sh
node server/cli.ts backup /absolute/private/path/before-upgrade.sqlite
node server/cli.ts restore /absolute/private/path/before-upgrade.sqlite /absolute/private/rehearsal/wayhearth.sqlite
node server/cli.ts migrate
```

The native service applies pending migrations atomically on startup and refuses modified or newer migration histories. Restore writes a new file. Verify the restored database in a separate private instance before taking the live service offline or changing its database. Record which links were revoked or expired since the backup, then reapply revocations before opening the restored service to visitors. A Worker release and its D1 bookmark remain separate operations.

In Compose, use the same CLI from inside the service. Write the backup to a fresh path in the mounted data directory, then copy it to separate controlled storage with owner-only permissions.

```sh
docker compose exec -T wayhearth node server/cli.ts backup /var/lib/wayhearth/before-upgrade.sqlite
(umask 077; set -C; docker compose exec -T wayhearth cat /var/lib/wayhearth/before-upgrade.sqlite > before-upgrade.sqlite)
```

Rehearse a restore on a new, unused project and port. Keep the staging origin on loopback. Viewer URLs already issued carry their original origin, so swap only the origin when checking them against your restored copy. The database backup carries the existing link records, while the organizer key is provisioned separately.

```sh
export WAYHEARTH_HOST_PORT=18787 WAYHEARTH_ORIGIN=http://127.0.0.1:18787
docker compose -p wayhearth-restore run -T --rm --no-deps wayhearth sh -ec '
  umask 077
  cd /var/lib/wayhearth
  set -C
  cat > before-upgrade.sqlite
  node /app/server/cli.ts restore before-upgrade.sqlite wayhearth.sqlite
' < before-upgrade.sqlite
docker compose -p wayhearth-restore up -d --wait
```

Inspect the restored projections, then stop the rehearsal with `docker compose -p wayhearth-restore down`. The named volume remains available for further verification. To replace an application image in an existing installation, keep its original project name and volume and run `docker compose up -d --no-build --wait` with the reviewed `WAYHEARTH_IMAGE`. [Docker Compose image replacement](https://docs.docker.com/reference/cli/docker/compose/up/)

Cloudflare D1 keeps its existing Worker configuration and deployment workflow. Apply its standard D1 migrations before switching the Worker version. Use the provider's database backups or Time Travel for D1 and the local commands above for native SQLite.

## Cloudflare installation

Use the [Cloudflare deployment guide](https://github.com/qadanm/wayhearth/tree/main/deploy/worker) to run the viewer, organizer, invitations, RSVPs, and guest proposals on Workers. The Worker uses D1 for trips and stays and a SQLite-backed Durable Object for organizer sessions. Both runtimes use the same installation format, organizer API, language pack contract, venue catalog, and calendar identity rules. The default provider mode requires no third-party provider keys.
