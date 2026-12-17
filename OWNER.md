# Organizer

The organizer is at `/owner` on [Node, Docker](SELF-HOSTING.md), and [Cloudflare](https://github.com/qadanm/wayhearth/tree/main/deploy/worker). Sign in with the key for your installation. Keep the key file outside the checkout and open it locally when signing in. An issued link grants its assigned itinerary or guide. Stop invitations also let their recipients send replies and time proposals to the organizer.

## Create a plan or a welcome guide

1. Choose **Create a trip** or **Create a stay**. Enter a title, dates and IANA time zone. A stay also asks for the guest and general area. When an installation uses one reference language, enter the details in that language.
2. Open **Edit** to change the title or add an all-day trip plan with its own audience. Select the optional-plan checkbox to place the event in the separate optional itinerary and calendar.
3. For a reusable guide, choose **Create a home guide**, then add instructions you are comfortable sharing. In the stay's **Edit** screen, select the guide from the list. Existing assignments keep their identity.
4. Use **Preview access** and read the agenda, optional items and any home instructions. Create the link only after reviewing its specific scope and expiry. The link is shown once. The list keeps a reference for selective revocation.

Editor input goes through the same validators and persistence operations as the existing CLI. The JSON editor accepts flight and timed events, more detailed guides, per-guest overrides, confirmed outings and activity source observations. Previewing a person’s view does not create a bearer. Published estimates and statuses still depend on the installation’s configured sources.

Link expiry uses the UTC day boundary shown in the issue form. Revocation disables the online page, feeds and export routes. Anyone who already downloaded a file retains their copy.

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
| `revoke` | `csrf`, `kind`, `reference` from the link list | Updated library |
| `sign-out` | `csrf` | Session invalidation and cleared cookie |

The enabled locales determine which localized form fields are required. Use `titleEn` for English and `title.<locale>` for an installed locale, using its canonical tag. For example, a French installation uses `title.fr`, `guest.fr`, `area.fr`, `stopTitle.fr`, and `planTitle.fr`. Link creation checks that a fresh preview still matches the requested scope before issuing its capability. The same viewer engine supplies both the preview and the read-only link.

Responses carry private no-store and noindex headers. The organizer uses a same-origin referrer policy so browser forms supply their Origin for CSRF validation. Viewer routes retain no-referrer. Run a single Node server process for a database. Signing in again replaces the previous session. Restarting Node ends the active session. On Cloudflare, the organizer Durable Object retains the session and rate-limit state across restarts. Concurrent Cloudflare writes return HTTP 409. Fetch a fresh version before retrying.

## Share a stop and update the same link

Open a trip from the organizer. Add a stop, give it a localized name, and select its itinerary entries. In the stop’s **Who can see it** menu, choose an existing audience and preview their exact view. Create the invitation after checking the scope and expiration. **Share link** opens the system share sheet where it’s available, and **Copy link** works for pasting into a group conversation. The full URL is available under **Show link**.

Only audiences that can see at least one entry in the stop appear in its menu. Add or change the stop’s entries first if the audience you need is missing.

The invitation opens a generic landing page. The access token is in the URL fragment, which the browser omits from the landing page request. **Open trip plan** uses the token to open the real itinerary. Treat the full invitation as private because anyone holding it can open the scoped plan. Each browser can send its own RSVP and optionally provide a name. Group members see their own replies, while the organizer sees the incoming replies and time proposals.

Open a time proposal from the trip’s inbox, or choose **Change time** on a timed plan. The editor shows an overlap and a candidate open time when applicable. Review and publish the update. The original viewer URL, invitation and calendar subscription keep their identity. A reply for the old time becomes stale and the guest can reply again. Reviewers can dismiss a proposal, and link revocation continues to apply to the itinerary and its feeds.

The trip plan includes imported flights with both airport-local times. A required flight blocks an overlapping timed plan in the review. To change an imported flight, use the trip's JSON editor.

The organizer API supports `save-stop`, scoped `preview` and `issue` with a `stop` ID, `plan-review` and `plan-publish` for timed edits, and `dismiss-proposal`. The issue response keeps the direct viewer URL in `link` and includes the group-chat URL in `invitation` for scoped links. A preview proof binds the current scope and audience. The viewer response controls require the capability, its browser cookie and a same-origin request proof.
