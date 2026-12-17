# Wayhearth Trips and Guest Hub visual system

## Open Door

The Wayhearth symbol shows a turned door within an asymmetrical arch. The two solid shapes share the 24-unit grid used by interface icons. A separate optical cut opens the gaps at favicon size. The wordmark stays fixed as surrounding copy changes.

The [logo study and vector kit](brand/) cover the four designs considered, the selected wordmark, print and screen variants, and the asset build.

## System and accessibility

| Role | Light | Dark |
| --- | --- | --- |
| Main background | `#f7f5ee` | `#141d18` |
| Elevated paper | `#fffefa` | `#1b2720` |
| Main ink | `#17342a` | `#eff6ec` |
| Supporting ink | `#53635b` | `#b3c1b6` |
| Action ink | `#265841` | `#b6d7bc` |
| First action panel | `#173e30` | `#224938` |
| Trip and work ink | `#244b64` | `#bddcf0` |
| Estimates and alternatives | `#714610` | `#f1ce8e` |
| Error ink | `#8f302a` | `#ffbbb2` |

- Keep pills for filters, labels and active navigation. The 12–16 CSS pixel surface radius and 16–24 CSS pixel gutters leave enough room for large type and a clear focus ring. Elevation comes from simple dividers and contrasting surfaces. Native browser controls and responsive grids accommodate text enlargement and system appearance.
- Artwork blends into the Trip, Today and Home heading backgrounds with a quiet field for the text. Explore uses small crops inside the shortcuts they illustrate. Decorative artwork has empty alt text and no captions. Each status pairs color with a written label. Browser focus follows DOM order. The guest tab bar follows reading direction, reserves safe-area space, and moves into the desktop header.
- The interface uses the platform type stack. Installed packs can supply fonts and reading direction. Keep codes and mixed numbers isolated in semantic runs.

## Icon semantics

All functional glyphs use the 24-unit square, with rounded stroke caps and a 1.65-unit stroke. The doorway symbol uses two closed fills. At 16 and 20 CSS pixels, keep the accompanying text visible for state and navigation. The selected tab uses both the current-page attribute and a surface change.

| Glyphs | Direction behavior |
| --- | --- |
| `next`, `arrow` | Mirror for contextual navigation. The chronological trip connector follows reading flow, while the route endpoints and times keep their identities. |
| `chevron` | Points down in both directions. Turns up when the disclosure opens. |
| Open Door symbol, `free` / `today`, `calendar` / `plan`, `explore`, `home` | Fixed symbolic orientation. The layout around each icon follows text direction. |
| `flight` / `travel`, `airport`, `luggage`, `pickup`, `ground`, `rail`, `cars` | Fixed orientation. The glyph conveys category only, independent of departure and destination. |
| `work`, `clock`, `signal`, `wifi`, `laundry`, `kitchen`, `message`, `map` | Fixed symbols. Actual clock times and place details keep their source meaning. |
| `adventure`, `quirky`, `food`, `games`, `nearby`, `nature` | Fixed editorial categories. |
| `check`, `share`, `download`, `external` / `source`, `plus`, `save`, `copy`, `refresh`, `warning` | Fixed standardized action and state symbols. |

## Production assets and use

- The default web headers use the adaptive Wayhearth lockup or the threshold beside a localized installation name. The favicon, 180px Apple touch icon, 192px and 512px manifest images, and dedicated 512px maskable icon have distinct roles. The default share image uses the generic identity. It contains no itinerary content. Legacy icon URLs continue to resolve.
- The editorial illustrations in `public/ui/brand/art-v1/` were generated for Qadan with ImageGen. The art direction used warm stock, spot evergreen and amber, quiet relief-print texture, and a distant travel viewpoint. The original requests contained no private residence, trips, or recipient data. These are illustrations and may be used in this application. They represent neither specific venues nor documentary images. The source subjects are a forest and river for `portland`, a palm-lined coast for `socal`, a window landscape for `waypoint`, a garden arch for `welcome`, a map and binoculars for `discover`, and a coastal doorway for `recap`. The alternate `recap-dark` shows a lantern and open door under evergreen trees. `garage` and `evening` support the cars and indoor filters, and do not represent real venues.
- Outputs use an sRGB 16:9 center crop, with 480px and 960px WebP sources and a 480px progressive JPEG fallback. The responsive card can reveal a shorter horizontal crop. The focal subject stays near the center in both directions. Travel and stay imagery is lazy, with reserved geometry. The files contain no text or private metadata. Change the asset version folder when replacing an immutable illustration.
- Do not mirror editorial images or maps. Use real, licensed photography or clearly labeled illustration for any real venue, event, or aircraft. Keep decorative artwork silent. Supply localized alternative text when a new image carries information. Text and status labels live in HTML, and no important instruction depends on the image.

## Checks





See the [ImageGen prompt archive](BRAND-PROMPTS.md) for the editorial prompts and refinements, and [QA.md](QA.md) for the browser, type and export checks.
