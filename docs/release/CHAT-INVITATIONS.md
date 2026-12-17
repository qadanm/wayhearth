# Wayhearth chat invitations

Trip, stop, and newly issued stay links open a shared invitation design with a localized caption and distinct trip or stay artwork. The recipient’s capability lives in the fragment. The HTTP request for the preview has no fragment and fetches a generic page. The browser sets the private destination after loading the invitation and opens it when the recipient taps the action. Changing languages keeps the fragment in the browser. The chat service and anyone forwarded the full URL can still possess the capability. Use the recipient scope, expiration and selective revocation to control its reach.

Wayhearth sends one URL to the OS share sheet on the organizer’s tap. It lets the system present Messages, WhatsApp and other installed destinations. The copy action offers the same URL. Links use server-rendered Open Graph metadata, public aspect-correct artwork, a high-resolution icon, and short titles separate from the site name. The chat app controls crop, caching and rendering. A published schedule change updates the plan the link opens. The preview remains stable and contains no stop name, dates, guest names, external tracking or itinerary details. [Apple’s Messages preview guidance](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages) · [Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API) · [Open Graph protocol](https://ogp.me/)

The scenes were generated with built-in ImageGen from two original portrait briefs. The trip looks from a stone arch onto a winding trail, still inlet, ochre waymark, and misty ridges. The stay looks through a timber doorway onto a lamplit bench at dusk. Both use a restrained pine, ochre, and blue-green block-print palette, with a dark, quiet foreground reserved for live text and controls. They depict fictional places and contain no text, people, logos, or identifying property details. The source images were encoded in two WebP widths, with 1200 × 630 crops in sRGB JPEG for chat metadata. All outputs omit source metadata.

- `public/ui/brand/art-v1/invitation-trip-480.webp` and `invitation-trip-960.webp`
- `public/ui/brand/art-v1/invitation-stay-480.webp` and `invitation-stay-960.webp`
- `public/ui/brand/trip-invite-v2.jpg` and `stay-invite-v2.jpg`

Existing language packs continue to load. The template includes the optional `tripInteraction.*` namespace for translating the collaboration and invitation UI. Installations can add those strings at their own pace. A pack missing the additions uses visibly language-tagged English fallback in the new surfaces.

Apply migration `0004_trip_collaboration.sql` to a synthetic database before running the viewer. Existing capability digests, audiences, trip records and calendar identifiers are preserved. The migration adds stop membership, browser-scoped replies and time proposals, then ties scoped links to an explicit stop. Publishing an itinerary revision updates the same link. Scoped pages check for changes while visible and pause automatic refresh while someone is editing a reply. Calendar subscriptions refresh on their own schedule. A removed stop or revoked grant fails closed.

## iPhone acceptance

On a physical iPhone, send a new synthetic invitation through Messages and WhatsApp and inspect the actual preview. Open it in Safari, switch languages before tapping the action, and confirm that it opens the intended scope. Check light and dark appearance, VoiceOver, larger text, and Reduce Motion. Try the calendar subscription and one-time import in Calendar. Record the device, OS, and chat app for each result. Desktop WebKit can verify the invitation layout and HTTP metadata separately.
