# Distribution verification

The distribution uses Node 24, SQLite, a scoped viewer SDK and a pinned Docker base image. GitHub Releases carries the runtime and SDK archives with their checksums and license notices.

## Blank consumer

The pack process compiles production bundles, copies an exact list of assets and migration files, and attaches a shrinkwrap based on locked production dependencies. It compares each actual npm pack list with the artifact inventory, then records filenames, SHA-256 digests, npm integrity and individual file sizes. The installer checks tarball digests before creating the separate consumer.

```sh
node scripts/pack-runtime.mjs /absolute/private/path/artifacts
node scripts/install-packaged-consumer.mjs /absolute/private/path/artifacts /absolute/private/path/linden-room
cd /absolute/private/path/linden-room
npm ci --ignore-scripts
WAYHEARTH_EXAMPLE_LOCALES=/absolute/path/to/examples/locales \
WAYHEARTH_EXAMPLE_CATALOGS=/absolute/path/to/examples/catalogs \
npm run verify
```

The consumer exercises Trips, Stays with a supplied catalog, an installation where two guests share one canonical trip, Spanish-only Trips, German-only Trips and Dutch/German Trips and Stays. It uses the packaged CLI, server and SDK, the organizer API, synthetic data, custom accent colors and a calendar namespace. The harness checks direct viewer pages, download entry points, scopes and revocation. Its calendar assertions compare UIDs across languages. It runs without a workspace or source renderer. The export suite checks calendar identity, Unicode shaping, and PDF bytes.

## Compose and restore

Build the reviewed version and the candidate in separate directories. Tag each image with a distinct local tag. Run the rehearsal with Docker’s local Linux socket and two unused loopback ports, then inspect the hashes and logs.

```sh
docker build -t wayhearth:review-base /absolute/path/to/reviewed-source
docker build -t wayhearth:review-candidate /absolute/path/to/candidate-source
sh tests/docker-distribution.sh wayhearth:review-base wayhearth:review-candidate
```

The rehearsal ran under Docker Engine 29.5.2 and Compose v2.40.3 on Linux ARM64. It provisioned a clean named volume, checked private file modes, booted healthy as `node`, replaced the old image with a reviewed candidate, and checked scope and calendar identity for one Trip and two guest links. A second Compose project restored the protected SQLite backup into a fresh named volume and exposed equivalent scopes. The test project names are generated for the rehearsal. The test retires its own containers and synthetic volumes afterward.

Keep the operator recovery guide with the release. It covers backup storage, reapplying revocations after a restore, and configuring a custom locale directory as a read-only installation mount. [Self-hosting](../../SELF-HOSTING.md)
