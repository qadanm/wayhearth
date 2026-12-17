# Installation contract

[`installation.schema.json`](installation.schema.json) is generated from the application’s version 1 schema. Run `node schemas/generate.ts` from the package directory after changing it. Start with the [combined](../examples/config-combined.json), [Trips only](../examples/config-trips-only.json), or [Stays only](../examples/config-stays-only.json) example.

The installation configuration defines the enabled locale tags and default.

Keep `calendarUidNamespace` stable across domains, exports, and updates. A new installation defaults to `wayhearth.invalid` and may choose a lowercase ASCII hostname for its identity namespace. A migration keeps the previous namespace so calendar clients continue to see the same event IDs. The value does not configure a host, origin or network destination.

Set any installed locale as the only enabled locale. `validatePackManifest` and `validatePackMessages` in `src/i18n/registry.ts` are contributor tooling for canonical tags, formatting support, exact message keys, and named placeholder validation. An arbitrary pack cannot be enabled in the running application until the renderers and exports share a complete configurable message contract. The declared review status is pack metadata and still requires evidence from a reviewer.

The installation-aware owner importer requires authored copy in every enabled locale. In a single-language installation, use maps such as `{"en":"Welcome"}` in localized fields. Put the same enabled locale in a trip’s `defaultLocale` and `supportedLocales`. Inactive translations remain empty in persisted version 1 records, and supplied translations must still validate. Fill them in before adding a language to an installation with existing records. Older bilingual imports remain strict by default. A downstream migration can supply `publicLocationAliases` for old trip location labels and `legacy.areas` and `legacy.guestNames` to the old stay overlay converter. Keep source-specific maps in the downstream workspace.
