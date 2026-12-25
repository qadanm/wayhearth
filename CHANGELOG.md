# Changelog

## 0.10.4

- Share guest Wi-Fi credentials through a dedicated, private and non-cacheable guide page.

## 0.10.3

- Add tap-to-call and tap-to-email links to private host contact and emergency sections, with the actual contact destination visible.

## 0.10.2

- Expose the stay date as a single semantic time element for assistive technology.

## 0.10.1

- Keep mobile travel date ranges compact over New Year and show pickup instructions above the full-itinerary link until the pickup is over.

## 0.10.0

- Explain the dates shown on trip, airport pickup, and stay pages. Add per-audience date labels to trip settings and use the same labels in previews and printable itineraries.

## 0.9.1

- Keep connection and refresh messages visible even when a shared itinerary has no upcoming action to feature.

## 0.9.0

- Put the recipient’s own plans first. Link their upcoming flight to its pickup, and keep travel shared for reference in the itinerary without treating it as their next action or their availability.

## 0.8.0

- Let a pickup invitation also open the recipient’s full trip itinerary. The same link keeps the airport meeting details easy to reach and follows changes to the shared itinerary.

## 0.7.0

- Share an airport pickup as a focused, personalized link. Put the meeting steps first and show flight status and the pickup window separately. Links that share the same incoming flight and pickup reflect the same changes.

## 0.6.0

- Open trip and stay chat invitations with integrated artwork, a single opening action, and language choices that keep the same invitation.
- See the next shared plan, full days together, and after-work windows at the top of the Friends itinerary. Tap a date to open it directly.
- Start a shared stay from the guest guide and its arrival essentials. Previously issued links still open the same scoped views.

## 0.5.0

- Share the read-only Friends itinerary from the trip. It opens with trip dates, the next shared plan, time together, and calendar options.
- Give the Friends link its own title and add meeting directions to timed plans. The organizer previews the recipient’s scope before issuing a link.
- Use the same group-chat URL in the viewer SDK. Existing viewer URLs, calendar feeds, and reply-enabled stop invitations continue to work.
- Open the sample trip directly from the project homepage and follow the same sharing flow in the setup guide.

## 0.4.0

- Keep emergency and transit guidance consistent across installed languages.
- Put dated availability in one place and check timed together drafts against host busy windows.
- Edit a guest’s own home guide and schedule busy windows from the organizer.
- Clarify read-only sharing, stop invitations, device-local drafts, and calendar import options.
- Show a short list of activities at first, keep search and filters available, and load venue details on demand.
- Add a stop reply and same-link time change to the public synthetic demo.

## 0.3.0

- Put arrival and household shortcuts on Today and add a section index and illustrated instructions to the home guide.
- Let organizers reuse guides, attach on-device JPEGs, and issue time-limited entry codes to an individual stay link.
- Import reviewed busy times from a local calendar export and use them to avoid recommending together outings that overlap the host's plans.
- Add direct schedule and calendar access on full trip links. Existing links, calendar identifiers and RSVP behavior are preserved.

## 0.2.1

- Prepare Cloudflare deployments with the same installation settings, language packs, and activity catalogs used by Node and Docker.
- Place Cloudflare and Node setup guides side by side in the repository and project site. Document upgrades that use the existing hostname, Worker, database, and owner key.
- Exercise the Cloudflare setup command in the organizer integration test, including custom fonts and catalogs.

## 0.2.0

- Run the full organizer on Cloudflare Workers using the existing D1 itineraries and a SQLite-backed Durable Object for session state.
- Preserve the organizer's revision and preview checks across Worker restarts. The same invite and calendar continue to work after an approved time change.
- Document standalone Cloudflare deployments, custom language packs, and direct installation from verified release archives.

## 0.1.0-rc.2

- Introduce the threshold identity across the public site, viewer and organizer headers, browser icons, link previews, and itinerary exports.
- Use tap input for the mobile browser suites. Verify Trip tools, guest activity filters, language switches, and exported file downloads through touch.
- Make bundled application files readable by the non-root Docker runtime when built from a private source export.
- Make npm archives reproducible from both standard and owner-only source checkouts.

## 0.1.0-rc.1

- Run custom language packs throughout guest and organizer views, calendars and graphics. Spanish, German and Dutch serve as external examples.
- Add public project-site documentation and a synthetic interactive demo with scoped calendar downloads.
- Verify clean Node/SQLite and Docker operations with an independent packaged consumer and an installation-managed activity catalog.
- Add searchable, selectable text in exported PDFs while preserving the shaped graphic layout.

## 0.1.0-alpha.1 (local SDK candidate)

- Added a scoped viewer SDK with alternate calendar and one-time download helpers.
- Added installation-level module switches and reference locale selection.
- Introduced a native Node and SQLite runtime with the same viewer routes and a separate owner console.
- Added isolated synthetic demo setup, versioned configuration examples and SQLite backup and restore.
