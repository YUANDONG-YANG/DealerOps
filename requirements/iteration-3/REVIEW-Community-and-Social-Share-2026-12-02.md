# Fastest implementation review: dealer community and social sharing

Date: 2026-12-02  
Source: [CR-Community-and-Social-Share-2026-12-02.md](CR-Community-and-Social-Share-2026-12-02.md)  
Status: Implemented as the 2026-12-02 demo (canonical requirements in `design/21-Feature-Extensions.md` §9–§10); accepted locally by Robin on 2026-12-02; client review pending. The plan below is kept as written before implementation.

## 1. Customer requirement

The customer requested two capabilities:

1. A shared community for managers and salespeople from all dealerships to exchange information.
2. A share button for each inventory vehicle that allows the vehicle to be shared to Facebook and Instagram.

The customer did not yet specify real-time behavior, automatic publishing through dealership social accounts, community moderation, attachments, private messages, or the information categories allowed in community posts.

## 2. Fastest delivery recommendation

Deliver social sharing first, then deliver a small in-product community MVP.

### Phase 1: vehicle social sharing

Reuse the existing buyer-site publication rule and add:

- A public vehicle page at `/shop/{dealerSlug}/vehicles/{vehicleId}`.
- A server-generated HTML response with escaped `og:title`, `og:description`, `og:image`, and `og:url` metadata so Facebook can render a preview.
- A Share button in the inventory list and vehicle detail, shown only while the vehicle is publicly listed.
- Facebook sharing through the official Facebook sharer URL.
- Instagram/mobile sharing through the Web Share API when supported.
- Desktop and unsupported-browser fallbacks: copy link, copy caption, and download the first public photo.
- A 404 response when the vehicle is sold, deleted, unlisted, or no longer passes the current ad check.

The public page continues to expose only the existing buyer-site fields. It does not expose VIN, purchase cost, customer data, or list price unless the customer separately approves a change to the public catalog contract.

Automatic posting as a dealership's Facebook Page or Instagram Business account is out of scope for the fast path because it requires Meta app review, per-dealership authorization, and provider credentials.

Expected effort: approximately 2–3 person-days, including focused API and UI Playwright coverage.

### Phase 2: community MVP

Implement the smallest in-product feature that satisfies the stated community goal:

- One shared Community page for all active-dealership Managers and Sales members.
- A default `General` channel; defer channel administration until usage is validated.
- Text-only posts and replies, limited to 2,000 trimmed characters.
- Display the author's username, dealership name, and role captured at posting time.
- Poll for new content approximately every 10 seconds instead of adding SignalR or WebSocket infrastructure.
- Allow authors to edit or delete their own posts.
- Give a narrowly scoped community moderator permission to remove posts and suspend community access. This permission must not grant access to dealership vehicles, customers, leads, or prices.
- Do not include attachments, direct messages, presence, reactions, dealer-to-dealer trading, or customer referrals in the first version.

The community is platform-wide and has no dealership tenant. Community records must not return business data belonging to any dealership.

Expected effort: approximately 4–6 person-days, assuming polling and one default channel are accepted.

Real-time chat, multiple channels, presence, and unread counts should be separate follow-up work. If real-time chat is mandatory, use SignalR only after confirming the hosting topology and whether Azure SignalR Service is required.

## 3. Decisions required before implementation

The following decisions are the minimum blockers:

| Decision | Recommended fast-path choice |
|---|---|
| Community roles | Managers and Sales only, matching the customer's wording; do not add Owners by default |
| Community timing | Polling approximately every 10 seconds; real-time chat is a separate option |
| Instagram behavior | Mobile system share plus desktop copy/download fallback; no automatic publishing |
| Vehicle price | Keep list price private, consistent with the current public catalog |
| Community moderation | Assign a narrowly scoped moderator role or explicitly authorize Platform.Admin for community records only |
| Community content | General business information only; no customer personal data, private DealerOps links, or dealer-to-dealer trading in the MVP |

If the customer requires automatic social publishing or real-time chat, the estimates and technical scope must be revised before development starts.

## 4. Required implementation contracts

Before coding, the approved phase must add its API and acceptance contract to the canonical design documents:

- Define the public vehicle detail and share-metadata routes, response status codes, canonical URL construction, caching, and rate limits.
- Reuse one server-side listed-vehicle predicate for inventory, detail, photo, inquiry, and share metadata.
- Define whether share events are audited as vehicle/listing actions or as a new share entity, including the allowed channel values.
- Define the community permission matrix, membership termination behavior, moderator actions, terms/version handling, retention, pagination, and edit/delete semantics.
- Update `design/21-Feature-Extensions.md`, `design/14-Backend-API-Contract.md`, `design/15-Data-Auth-and-Gateway.md`, and `dealer-platform/openapi.yaml` only after the customer approves the relevant phase.

## 5. Acceptance focus

Social sharing must cover:

- Listed vehicle share button visibility.
- Facebook preview metadata.
- Instagram/mobile share and desktop fallback behavior.
- No sharing of an unlisted, sold, deleted, stale, or failed-check vehicle.
- No public exposure of VIN, cost, list price, or customer data.
- Cross-dealership and anonymous access isolation.

Community MVP must cover:

- Manager/Sales access across different dealerships.
- Platform admin and unbound-user restrictions.
- Author identity and role snapshot at posting time.
- Text length validation and no attachment/private-record leakage.
- Author edit/delete and moderator removal/suspension.
- Cross-dealership isolation from vehicles, customers, leads, and prices.
- Polling refresh and pagination behavior.

