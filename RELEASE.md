# Release Wayhearth

Run `npm ci`, `npm run build`, `npm test`, and `npm run check:agent` on a clean checkout. Run both `npm audit --omit=dev` and the Docker distribution test in CI. The project site's publication workflow can deploy the static Pages output from `main`. The Cloudflare integration test uses the public configuration command and exercises Workers, D1, KV, and organizer sessions with fictional data.

For a versioned GitHub Release, align the versions in the root workspace, lockfile, SDK and viewer OpenAPI file. Review the committed file list and [distribution rights](docs/release/LICENSING.md). Keep private records, keys and database files outside source and build contexts. Tag the exact tested commit when the release checks pass.

To reproduce the archives, use `npm run pack:release -- /absolute/new/artifact-directory`. The command records the package file inventory and checksums. Generate the runtime SBOM with `npm sbom --omit=dev --sbom-format cyclonedx`. Publish the exact verified archives with their checksums and SBOM.
