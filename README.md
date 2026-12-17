# Wayhearth

Wayhearth gives you one link to send when someone asks what the plan is. Friends can check trip dates, meeting places, and when you're free. Overnight guests get a guide to arriving, finding things at home, and planning their day. The organizer chooses what each view includes. Updates appear on the same link.

[Open a sample trip](https://qadanm.github.io/wayhearth/demo.html#friends) · [Setup guide](SELF-HOSTING.md) · [Agent API](docs/AGENT-API.md) · [Downloads](https://github.com/qadanm/wayhearth/releases)

[![Wayhearth trip invitation and Friends itinerary on two iPhone mockups](site/assets/wayhearth-campaign.jpg)](https://qadanm.github.io/wayhearth/)

<a href="https://qadanm.github.io/wayhearth/demo.html#friends"><img src="site/assets/campaign-trips.webp" width="380" alt="Friends itinerary with the next shared plan and days together"></a>
<a href="https://qadanm.github.io/wayhearth/demo.html#guest"><img src="site/assets/campaign-stays.webp" width="380" alt="Guest guide with arrival information and household shortcuts"></a>

## Install Wayhearth

[Deploy on Cloudflare](deploy/worker/README.md) for Workers and D1, or [run with Node or Docker](SELF-HOSTING.md) for SQLite on your own machine or server. Both run the organizer, Trips, Stays, guest replies, and exports using the same installation settings.

### Try a fictional trip locally

Use Node 24.22 or later in the Node 24 release line.

```sh
git clone https://github.com/qadanm/wayhearth.git
cd wayhearth
npm ci
npm run build
demo_root="$(mktemp -d)"
export WAYHEARTH_DATA_DIR="$demo_root/example"
npm run wayhearth -- demo "$WAYHEARTH_DATA_DIR"
export WAYHEARTH_CONFIG="$WAYHEARTH_DATA_DIR/demo-installation.json"
npm run wayhearth -- init-owner
npm start
```

Open [the organizer](http://127.0.0.1:8787/owner). The demo directory contains `owner.key` for sign-in and `demo-links.json` for the fictional guest and traveler views. To start with an empty database, set `WAYHEARTH_DATA_DIR` to a fresh directory and omit the demo and demo-config commands.

GitHub Releases also carries the versioned runtime and viewer SDK tarballs. For Docker, persistent storage, a TLS reverse proxy, and recovery procedures, see [Self-hosting](SELF-HOSTING.md).

## What runs where

| Surface | What it does |
| --- | --- |
| Trips | Offers audience-specific schedules, scoped stop invitations, RSVP, time suggestions, calendar subscriptions, PDF and PNG |
| Stays | Gives guests arrival instructions, a plan, nearby ideas and a reusable house guide |
| Organizer | Creates plans and previews a recipient’s view before issuing a link. Runs on Node with SQLite or on Cloudflare |
| GitHub Pages | Hosts the project, setup guide and interactive fictional demo |
| Integrations | Read through the scoped API or SDK. Write through the authenticated organizer API with a preview or review step where applicable |

The core runs without a model or provider account. Install [language packs](LOCALIZATION.md) or change the branding and activity catalog through the [installation schema](schemas/installation.schema.json). The example packs illustrate the contract.

## Work with an agent

Start with [AGENTS.md](AGENTS.md) and [the agent API guide](docs/AGENT-API.md). Run `npm run check:agent` for an isolated test of the organizer, packaged SDK and consumer configuration. Use the [viewer OpenAPI document](schemas/viewer.openapi.yaml) for the read contract. Pass recipient capabilities through private storage or an environment variable. Review the scope before creating links that anyone else will receive.

## Contribute

```sh
npm run build
npm test
npm run check:agent
```

Read [CONTRIBUTING.md](CONTRIBUTING.md) for patches and [SECURITY.md](SECURITY.md) for private vulnerability reports. Use fictional plans in issues and fixtures.

[MIT](LICENSE) for original Wayhearth code. [Third-party notices](THIRD_PARTY_NOTICES.txt), [artwork provenance](site/ARTWORK.md), and individual font notices accompany the distribution.
