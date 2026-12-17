# Install a language pack

Wayhearth loads language packs from data files. The [Spanish](examples/locales/es-419), [German](examples/locales/de-de) and [Dutch](examples/locales/nl-nl) examples run without changes to the app. They are candidate translations awaiting fluent review.

## Prepare a pack

Copy an example or make a directory named for your pack ID. Inside it, put `manifest.json` and `messages.json`.

```sh
wayhearth locale-template es-419 > /path/to/pack/messages.json
wayhearth locale-check /path/to/pack
```

The first command writes an English source template for translation. Translate the values, preserve the exact keys and retain each named placeholder such as `{date}`. The template supplies the plural variants required by the locale's CLDR rules. Named placeholders, plural variants and separate variants for conditions such as a guest name are data. The engine accepts no scripts, HTML, template expressions or external URLs as resources. Keep the review status unreviewed until a fluent reviewer checks the actual screens.

The manifest sets the BCP 47 language tag, endonym, text direction and optional number, time and calendar preferences. Give the pack an ID used only for files and configuration.

## Enable a pack

Add it to the installation configuration. A single enabled locale hides the chooser. Multiple enabled locales appear by endonym in the viewer and organizer. Unsupported preferences fall back to the configured default.

```json
{
  "defaultLocale": "es-419",
  "enabledLocales": ["es-419"],
  "packs": [{ "locale": "es-419", "packId": "es-419" }],
  "initialLocalePolicy": "configured-default",
  "authoredContentPolicy": "strict"
}
```

This fragment replaces the `localization` object in a valid [installation configuration](examples/config-combined.json). On Node, set `WAYHEARTH_LOCALES` to the directory containing the pack directories and restart. The Docker installation override mounts this directory read-only. A missing pack, or one with mismatched keys, stops the installation before it serves guest data. Run `wayhearth doctor` to check that the settings load.

On Workers, bind an installation-owned KV namespace for locale data. Put a document with `manifest` and `messages` members at the pack ID in that namespace. Changes to which packs are enabled require a new Worker build. Updates to the data for an already selected pack use the KV namespace and follow its propagation behavior. Both paths require the same version 1 data contract. [Cloudflare KV consistency](https://developers.cloudflare.com/kv/concepts/how-kv-works/)

Strict authoring requires the enabled translations for every authored text field. Explicit fallback lets the default locale supply missing authored values. The organizer shows the source language of a fallback value. Primary viewer headings, guide text and itinerary titles carry source-language markup, and calendar event titles carry the source language in their LANGUAGE parameter. Check all linked plans and guides before enabling a new language on an existing database.

## Fonts and verification

Web text uses system fonts by default. A pack can set its body and display roles to `custom` and provide `body.woff2` and `display.woff2` respectively. For a custom export face, set the export role to `custom` and supply single-face TrueType `regular.ttf` and `bold.ttf`. The files are limited to 16 MiB each. With Worker KV, store the binary under `pack-id/file-name`. Include license and attribution before distributing custom fonts.

Exports use bundled Noto Sans by default or an export font supplied by the pack. PDF and PNG share shaping and line breaks. PDF adds an embedded Unicode-mapped layer for search and selection. Test every intended writing system and sample of mixed text in both formats before treating a pack as supported. Rehearse the full export with the intended fonts before distributing a pack.

For layout development, generate private expanded and mixed RTL packs with `node scripts/generate-pseudolocales.ts /new/test-directory`. They are test fixtures, never translations to list for guests. Review date lines, flight codes, calendar identity, plan and guide labels, errors, and actual downloaded files at the sizes readers will use.
