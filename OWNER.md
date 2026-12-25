# Organizer

The organizer is at `/owner` on [Node, Docker](SELF-HOSTING.md), and [Cloudflare](https://github.com/qadanm/wayhearth/tree/main/deploy/worker). Sign in with the key for your installation. Keep the key file outside the checkout and open it locally when signing in. An issued link grants its assigned itinerary or guide. Stop invitations also let their recipients send replies and time proposals to the organizer.

## Create a plan or a welcome guide

1. Choose **Create a trip** or **Create a stay**. Enter a title, dates and IANA time zone. A stay also asks for the guest and general area. When an installation uses one reference language, enter the details in that language.
2. Open **Edit** to change the title or add an all-day trip plan with its own audience. Select the optional-plan checkbox to place the event in the separate optional itinerary and calendar.
3. For a reusable guide, choose **Create a home guide**, then add instructions you are comfortable sharing. In the stay's **Edit** screen, select the guide from the list. Existing assignments keep their identity.
4. Use **Preview access** and read the agenda, optional items and any home instructions. Create the link only after reviewing its specific scope and expiry. The link is shown once. The list keeps a reference for selective revocation.

Editor input goes through the same validators and persistence operations as the existing CLI. The JSON editor accepts flight and timed events, more detailed guides, per-guest overrides, confirmed outings and activity source observations. Previewing a person’s view does not create a bearer. Published estimates and statuses still depend on the installation’s configured sources.

Link expiry uses the UTC day boundary shown in the issue form. Revocation disables the online page, feeds and export routes. Anyone who already downloaded a file retains their copy.

## Set up the stay guide

Open a saved **Home guide** to choose a topic. Use short instructions and one photo per step where a picture helps a guest find the right shelf, switch or entrance. Each photo needs a written instruction that works on its own. Save the guide, then select it under **Edit** on a stay. Updating a guide updates every stay that uses it. When an instruction applies to one recipient, choose **Edit this guest’s guide** from the stay details or recipient preview. The JSON editor also supports shared stay overrides.

Photos are resized on the device and saved as small JPEGs, with up to five pictures per guide. Keep credentials, identifying documents and other residents out of the frame. Photos use the same private link as the guide. Review the guest link before sharing. Anyone who holds it can view its guide until the link expires, is revoked, or the stay ends.

In the stay editor, use **Guest entry code** to give one guest a temporary code with a start and end in the stay's time zone. Use a code you can rotate and keep it out of reusable guide text and photos. Set the shortest visit window that covers when the guest needs access. Once it opens, the guest can tap **View entry code**. The code is excluded from previews, itinerary snapshots, calendar feeds and downloads.

To share Wi-Fi credentials with a guest, use the advanced stay JSON editor and add an optional `member.wifi` object with `network`, `password`, localized `label` (the guest button), and localized `instructions` (how to connect). Add a Wi-Fi guide section for any ordinary instructions. The password is revealed only on the authorized guest’s Wi-Fi page while their guide is available.

## Add host availability

Use **Host busy times** in the stay editor to add, edit or remove a busy time in the stay’s time zone. To enter several times together, open **Import calendar times**. The guest sees these times in Today and Plan. Timed together drafts are checked against these windows, including estimated travel time. They are planning context, and Wayhearth keeps them outside calendar subscriptions. If you also set daily availability, together recommendations account for overlapping busy times.

Convert a private calendar export into a reviewable list on your own machine. Pass the first and last dates to consider in the stay's time zone.

```sh
umask 077
npm run --silent wayhearth -- calendar-busy ~/private/work.ics 2028-05-20 2028-05-24 America/Los_Angeles > ~/private/busy.json
```

In an installed runtime, use `wayhearth calendar-busy` with the same arguments. The command reads timed busy events, including recurring events and exceptions, and merges overlaps. All-day, transparent, free, canceled and tentative events are skipped. The file contains only start and end timestamps. Review holidays, time off and any events you want to keep private before pasting the JSON into the stay editor. Save again when the schedule changes.

## Authenticated JSON interface

`GET /owner/v1` returns the library, link references and session CSRF value after sign-in. `POST /owner/v1` accepts an `application/json` object with string fields. Supply the instance's exact `Origin` on write requests. The session cookie has an eight-hour lifetime, is HttpOnly and SameSite Strict, and is Secure when the configured origin is HTTPS.

| Action | Fields in addition to `action` | Result |
| --- | --- | --- |
| `sign-in` | `key` from the protected file | Session cookie and CSRF value |
| `create` | `csrf`, `kind`, `start`, `end`, `zone`, and localized title fields | Library with the created trip or stay. Stays require localized guest and area fields. |
| `validate` | `csrf`, `kind`, `content` string containing valid import JSON | Proposed change and revision values without a write |
| `apply` | `csrf`, `kind`, exact `content`, `version` and `validated` from validation | Saved record or HTTP 409 if the record or proposal changed |
| `preview` | `csrf`, `kind`, `id`, trip `role` if applicable | Scoped read model and a session-bound preview proof |
| `issue` | `csrf`, same scope as preview, `preview` proof, ISO `expires` date | Link shown once |
| `save-busy` | `csrf`, `kind=stay`, member `id`, current `version`, and the serialized `busy` array | Replaces the busy list and keeps the existing guest link |
| `revoke` | `csrf`, `kind`, `reference` from the link list | Updated library |
| `sign-out` | `csrf` | Session invalidation and cleared cookie |

The enabled locales determine which localized form fields are required. Use `titleEn` for English and `title.<locale>` for an installed locale, using its canonical tag. For example, a French installation uses `title.fr`, `guest.fr`, `area.fr`, `stopTitle.fr`, and `planTitle.fr`. Link creation checks that a fresh preview still matches the requested scope before issuing its capability. The same viewer engine supplies both the preview and the read-only link.

Responses carry private no-store and noindex headers. The organizer uses a same-origin referrer policy so browser forms supply their Origin for CSRF validation. Viewer routes retain no-referrer. Run a single Node server process for a database. Signing in again replaces the previous session. Restarting Node ends the active session. On Cloudflare, the organizer Durable Object retains the session and rate-limit state across restarts. Concurrent Cloudflare writes return HTTP 409. Fetch a fresh version before retrying.

## Share a stop and update the same link

Open a trip from the organizer and choose **Share itinerary** to send a read-only overview to friends. It includes the plans you make visible to **Friends**, alongside the shared trip dates. Use **Trip details** to give this link its own title if you want one. When adding a timed plan, include a meeting point or a short note in **Meeting place or details** and select who can see it. To share the traveler or another family view, choose an audience under **Trip settings and full-trip links**. Preview the view before creating the link.

For replies to a particular plan, choose **Invite people to a stop**, select its itinerary entries, and preview the audience. After issuing either kind of trip link, **Share link** opens the system share sheet where it’s available, and **Copy link** works for pasting into a group conversation. Keep the original link in that conversation or another private place. The organizer stores a one-way digest for revocation, so the link address is only available immediately after creation.

Only audiences that can see at least one entry in the stop appear in its menu. Add or change the stop’s entries first if the audience you need is missing.

For a pickup-only link, add just an estimated pickup and the incoming flight it depends on to a stop. Give the stop a recipient name if you want a personal welcome. The viewer leads with the meeting instructions, shows the incoming flight separately, and checks for changes while open. Both links can use the same pickup and flight so one change updates both. Pickup-only links have no RSVP form.

To include more context for someone hosting the visit, select **Also give this audience access to its full itinerary** on an airport pickup stop. The organizer preview shows both scopes. The same link opens the pickup and provides a way to see the rest of that audience’s itinerary, including future updates. Existing links to a stop take on its new access when you change this setting. The linked itinerary has its own calendar and export actions. Both views expire or revoke together.

When reviewing a full itinerary, check its first action from the recipient’s perspective. Their flight can link straight to its pickup in the same itinerary. Use `contextFor` in an imported plan to keep somebody else’s travel or availability visible for reference. See the [Agent API](docs/AGENT-API.md) for authoring details.

Under **Trip details → Date labels on shared links**, say whose dates the recipient sees if those dates belong to somebody else. Preview the link to check both the labeled dates and who needs to take the first action.

The invitation opens a generic landing page. The access token is in the URL fragment, which the browser omits from the landing page request. **Open trip plan** uses the token to open the real itinerary. Treat the full invitation as private because anyone holding it can open the scoped plan. Each browser can send its own RSVP and optionally provide a name. Group members see their own replies, while the organizer sees the incoming replies and time proposals.

Open a time proposal from the trip’s inbox, or choose **Change time** on a timed plan. The editor shows an overlap and a candidate open time when applicable. Review and publish the update. The original viewer URL, invitation and calendar subscription keep their identity. A reply for the old time becomes stale and the guest can reply again. Reviewers can dismiss a proposal, and link revocation continues to apply to the itinerary and its feeds.

The trip plan includes imported flights with both airport-local times. A required flight blocks an overlapping timed plan in the review. To change an imported flight, use the trip's JSON editor.

The organizer API supports `save-stop`, scoped `preview` and `issue` with a `stop` ID, `plan-review` and `plan-publish` for timed edits, and `dismiss-proposal`. For trip and stay links, the issue response returns the direct viewer URL in `link` and the group-chat URL in `invitation`. A preview proof binds the current scope and audience. The viewer response controls require the capability, its browser cookie and a same-origin request proof.
