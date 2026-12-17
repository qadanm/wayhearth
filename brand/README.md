# Wayhearth identity

## Design study

A guest should recognize the same host identity when opening a link, returning to a pinned icon, or reading a saved itinerary. The former arch, dot and arrow took three narrow strokes to express movement. At 16 pixels the arrow competed with the arch and looked like an exit control. The symbol must hold as a silhouette before color or lettering is added.

| Direction | Result |
| --- | --- |
| Threshold | The two unequal shoulders and angled door communicate a partially open entrance. Open counters stay clear at favicon size. Selected. |
| Portico | A symmetrical arch gives a clean silhouette. The centered doorway and level foot sit heavily beside the wordmark. |
| Passage | Two offset curved shapes create distinctive negative space. At navigation size they look like unrelated bands. |
| Seal | A solid arch prints well and works at small sizes. Its tall narrow opening makes the doorway feel closed in. |

ImageGen supplied an architectural exploration sheet. The final symbol is original vector geometry drafted and adjusted against the 16, 24, 32 and 48 pixel comparisons. Impala’s use of printed travel references informed how a mark can carry across browser and paper applications. Apple’s guidance informed small-size recognition and variants. [Pentagram’s Impala case study](https://www.pentagram.com/work/impala) · [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/app-icons)

The lettering is an outlined Bricolage Grotesque instance at optical size 16, width 93 and weight 655, with adjustments to the spaces between letters. Its open counters and substantial strokes pair with the two solid forms. Source outlines and the original SIL Open Font License are in this directory. [Pinned font source](https://github.com/google/fonts/tree/f2b2c93db528b83e98aba39a5d17ca0decd5ca63/ofl/bricolagegrotesque)

## Using the kit

| Asset | Use |
| --- | --- |
| [On paper](lockup-on-paper.svg) and [on pine](lockup-on-pine.svg) | Default horizontal lockups for quiet light or dark surfaces. |
| [One-color ink](lockup-mono-ink.svg) and [one-color white](lockup-mono-white.svg) | Single-ink printing, engraving or use on an alternate solid background. |
| [Standalone on paper](threshold-on-paper.svg), [on pine](threshold-on-pine.svg), [black](threshold-mono-ink.svg) and [white](threshold-mono-white.svg) | Compact contexts where the Wayhearth name is already established or space is square. |
| [Adaptive favicon](../public/ui/brand/favicon.svg) | Browser tabs at 16–32 pixels. Uses the optically enlarged cut in one ink. |
| [Apple touch icon](../public/ui/brand/touch-icon.png) and [maskable icon](../public/ui/brand/app-maskable-512.png) | Home screen and launcher assets. Opaque square PNGs leave corner masking to the operating system. |
| [Wayhearth preview](../public/ui/brand/social-v2.png) and [standalone preview](../public/ui/brand/social-v1.png) | Publicly fetchable artwork for link previews. Named installations without their own PNG get the standalone symbol. These images carry no viewer information. |

Allow at least **6 units of clear space** around the mark or full lockup on the 24-unit symbol grid. Use the full lockup at 105 CSS pixels wide or larger and use the primary standalone mark from 24 pixels. Use the favicon drawing at 16–32 pixels. Keep the layout anchored at the start edge in right-to-left contexts. The Latin lockup and the doorway retain their orientation. Place localized product labels in live text, and identify the Wayhearth lettering in HTML with its English language tag and accessible name.

Evergreen `#173e30` with brass `#98692e` works on paper `#f7f5ee`. Ivory `#fbfbef` with amber `#e8b675` works on pine or the product’s night backgrounds. Use one color on busy artwork or set the mark on a solid field. Keep the aspect ratio, fixed gap and palette variants intact. On a maskable 512px tile, the farthest colored artwork is under 180px from the center and the standard safe radius is 204.8px. [W3C Web App Manifest icon masks](https://www.w3.org/TR/appmanifest/#icon-masks)

## Source and application

The closed paths in [identity.ts](../src/identity.ts) feed the website, the application, and the PDF and PNG renderers. `node scripts/build-brand.ts` from the Wayhearth workspace regenerates the vector kit, web images and PNGs with Node 24 and `rsvg-convert`. The regular application build consumes these checked-in files. The asset rebuild needs no font download.

The marketing, docs and demo pages use the same lockup as the default Trips, Stays and organizer headers. Self-hosted installations supply a different name, per-module names or a PNG through their existing [installation settings](../SELF-HOSTING.md). The UI keeps those overrides when it selects the mark and icon metadata. Formal name and mark clearance and physical home-screen verification are separate release checks.

## Verification

The logo passed 84 Chromium and desktop WebKit layout checks covering seven product surfaces at 320, 390 and 1280 CSS pixels. The 320-pixel runs also checked that the mark stayed within the viewport with enlarged text. The maskable PNG’s colored pixels all stayed within 172px of the center. PDF and PNG files rendered in Chromium and WebKit. Chromium download and saved-file checks passed. Physical iPhone launcher and native download behavior remain pending.
