# ADR 0003 · Localized runtime data belongs to the installation

The app resolves the language from the enabled installation set, with an English reference and validated external packs from a controlled directory or Worker KV. Validated content is data. The viewer and organizer run inside request-scoped context so asynchronous projections cannot see another request's packs. The browser receives only its planner strings or the export copy required for the current capability, never installation credentials.

New authored records preserve storage IDs and carry translations keyed by canonical BCP 47 tag. Strict mode requires enabled translations. Explicit fallback preserves the source value and can annotate it without copying it into another language's storage key. Calendar identity, timing, preference namespace and audience projection are independent of the locale.

The pack format uses named interpolation and CLDR-selected variants. Translators can run scaffold and validation commands without a core build. Bundled reference behavior stays unchanged for compatibility. Static Pages files form a separate synthetic-only application.
