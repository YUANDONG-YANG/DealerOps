# Dealer community chat and social media sharing — analysis (2026-12-02)

Requirement IDs: **SHOP-06–SHOP-10** (social share) and **COMM-01–COMM-11** (dealer community).

**Status (2026-12-02): both are built as a demo for client review, and Robin accepted the demo locally the same day.** The community is a **polling forum, not a realtime chat**: messages appear for others within 10 seconds, with no typing, online or unread indicators. Edit, report, member suspension and terms acceptance are **later scope** and are not built. The team built them so the client can try them before answering the questions in §5. The canonical requirements and decisions are now in `design/21-Feature-Extensions.md` (SHOP-06–SHOP-10 in §9, the community and the decisions in §10); the API is in `design/14-Backend-API-Contract.md` §4.9, §12a and §12b and `dealer-platform/openapi.yaml`; the community's tenancy scope and the gateway exception are in `design/15-Data-Auth-and-Gateway.md` §2.6 and §7. The tables below are updated to match the demo build. The client's answers to §5 may change the scope; the open questions stay open.

## 1. Client feedback

The product owner raised two requests:

1. "Develop chat community that gathers all managers and salespeople from all dealers. This would be helpful to share information."
2. "For each car in the inventory, he would like to have share button to allow to share that vehicle directly to social media (Facebook and Instagram)."

## 2. What exists today

| Area | Current behaviour | Relevance |
|---|---|---|
| Tenancy | Every business record belongs to one dealership. A record of another dealership returns 404, and the platform admin has no business-data access (`playwright/tests/api/tenancy.spec.ts`). | The community would be the first data visible across dealerships. |
| Roles | Owner, Manager and Sales per dealership, plus the platform admin. | Decides who may join and who may moderate. |
| Buyer site | `/shop` and `/shop/{slug}` list vehicles that are in stock, not deleted, and whose ad is `READY` with a passed check for the current content version (SHOP-01). The public API exposes no VIN, cost, list price or customer data (SHOP-02). The first photo is public while the vehicle is listed (SHOP-03). | A shared link can reuse this listing rule, data set and photo route. |
| Ad compliance | Ready status and TXT export unlock only while the latest OMVIC check is `PASSED` and not `STALE`. | A post on social media is an advertisement, so the same gate applies. |
| Marketplace publishing | Simulated (AD-16). Live publishing is not built because it needs partner API access and dealer credentials (`design/21` §9). | Automatic posting to Facebook or Instagram has the same blocker. |
| Frontend | React SPA. `frontend/react/index.html` carries only `<title>Dealer Ops</title>`; there is no per-vehicle public page. | Facebook does not run JavaScript, so a shared SPA link shows no vehicle preview. |
| Realtime | No SignalR or WebSocket in Gateway, Core or the SPA. | Live chat needs new infrastructure; a polled forum does not. |

## 3. Request 2 — share a vehicle to Facebook and Instagram

### 3.1 Interpretation

A staff member opens a vehicle in the inventory and shares it to Facebook or Instagram. The shared post advertises the vehicle and links buyers to the dealership's public page, where the existing inquiry form turns interest into a lead.

### 3.2 Platform constraints

| | Facebook | Instagram |
|---|---|---|
| Web share link | Yes: `https://www.facebook.com/sharer/sharer.php?u=<vehicle URL>`. No app, token or Meta review. | None. Instagram does not accept a post from a web link. |
| Practical path | Share the public vehicle URL; Facebook reads its Open Graph tags for the preview. | Mobile: the browser Web Share API passes the photo and caption to the system share sheet, and the user picks Instagram. Desktop: download the photo and copy the caption, then post by hand. |
| Automatic posting as the dealership page | Needs a Meta app, app review, and each dealership's Facebook page authorisation. | Needs an Instagram Business account linked to a Facebook page, plus Meta app review. |

### 3.3 Requirements (as built in the demo)

| ID | Requirement | Priority |
|---|---|---|
| SHOP-06 | A public vehicle page `/shop/{slug}/vehicles/{vehicleId}` shows one listed vehicle with the SHOP-02 fields, its photo, the dealership contact card and the inquiry form. A vehicle that is no longer listed shows `This vehicle is no longer listed.` with a link back to the dealership's vehicles. The SPA route always answers HTTP 200; the HTTP 404 for an unlisted vehicle comes from the share link (SHOP-07), the photo and the inquiry APIs. | Must |
| SHOP-07 | A server-rendered share endpoint returns a small HTML page with `og:title`, `og:description`, `og:image` (the SHOP-03 photo) and `og:url`, then sends a browser on to the SHOP-06 page. It is anonymous and follows the SHOP-05 public route and rate limits. | Must |
| SHOP-08 | The DMS inventory list shows a **Share** button only on a vehicle the buyer site lists (SHOP-01 rule, sent as `listedOnBuyerSite` on every vehicle). The API builds share content only for such a vehicle; for any other vehicle it answers 409 with `Only a vehicle listed on the buyer site can be shared. Mark its ad Ready with a passed check first.`, which the dialog shows if the vehicle stops being listed while the page is open. Sharing cannot bypass the OMVIC check, and the shared content carries no list price. | Must |
| SHOP-09 | Share offers **Facebook** (opens the sharer link), **Instagram / more** (Web Share API with the photo and caption where the browser supports files), and **Copy link** / **Download photo** as the fallback. The caption is the passed ad title plus the public link. | Must |
| SHOP-10 | Each share action writes an audit row with the vehicle id, dealership id, actor and channel. No buyer data is involved. | Should |

Automatic posting as the dealership's page is **not built**, for the same reason live marketplace publishing is not built: it depends on Meta app review and per-dealership credentials that the team does not control.

### 3.4 Estimate and risks

- About 2–3 person-days for SHOP-06–SHOP-10, including the API and UI Playwright cases.
- Price: SHOP-02 keeps the list price private, and the demo shares no price. The client must say whether a shared post shows the price (§5).
- OMVIC: the shared page must carry the same dealership identity and disclaimer as the buyer site.
- A vehicle that is sold or unlisted after sharing: the link returns 404 on the public page; posts already on Facebook stay until the user removes them.

## 4. Request 1 — community chat across all dealerships

### 4.1 Interpretation

Managers and salespeople from every dealership on the platform join one shared space to exchange information. "Information" is not defined: it could be industry tips, market prices, vehicle swaps between dealers, or customer referrals. Each of these has a different data and risk profile.

### 4.2 Conflict with the current design

The platform is built on strict dealership isolation. The community needs a new platform-wide scope that belongs to no dealership, and it must never expose a dealership's vehicles, customers, leads or prices through a message. This changes the tenancy design in `design/15-Data-Auth-and-Gateway.md` and needs its own Playwright isolation cases.

### 4.3 Business and compliance risks

| Risk | Why it matters | Mitigation to propose |
|---|---|---|
| Competitors coordinating | The members are competing dealers. Discussing prices, commissions or buyer terms can raise price-coordination concerns under Canada's Competition Act. | Terms of use accepted on joining, a report button, and moderator removal. |
| Customer personal information | Sales staff may post customer names or phone numbers, which falls under PIPEDA and conflicts with the project rule against logging personal values. | Posting rules, delete by author and moderator, a retention period. |
| Moderation | The platform admin has no business-data role today, but the community needs someone who can remove posts and suspend members. | A community moderator role; the client names who holds it. |
| Identity and turnover | Each message must show the member's dealership and role. Members leave or move between dealerships. | Show dealership and role as at posting time (as audit rows do); remove access when membership ends. |

### 4.4 Delivery options

| Option | Scope | Estimate | Trade-off |
|---|---|---|---|
| A. Forum with channels (built as the demo) | Topic channels, one message stream per channel, author and moderator delete, audit; the page refreshes every 10 seconds. Report, edit and suspension are later scope; reply threads are built (COMM-11) | About 5–7 person-days | No new infrastructure; not instant. |
| B. Realtime chat | Option A plus SignalR, WebSocket pass-through in the Gateway, unread counts and presence | About 10–15 person-days | Needs WebSockets on App Service and, with more than one instance, Azure SignalR Service, which adds monthly cost. |
| C. External community | A Slack or Discord space for the client, linked from DealerOps | Under 1 person-day | Lowest cost; moderation is the platform's; the data is not in DealerOps. |

### 4.5 Requirements (Option A, as built in the demo)

The demo is one platform-wide community moderated by the platform admin, refreshed by polling every 10 seconds (not realtime), text only with no attachments. The rows marked "not in demo build" wait for the client's answers.

| ID | Requirement | Priority |
|---|---|---|
| COMM-01 | Owners, Managers and Sales members of any active dealership can open `/community` and post; the platform admin opens it to moderate but cannot post; unbound users cannot open it. | Must |
| COMM-02 | The community has channels: three starter channels plus any the moderator (platform admin) creates. A member reads every channel and posts in it. Each top-level message has a thread of replies (COMM-11). | Must |
| COMM-03 | Every post shows the author's username, dealership name and role at posting time. | Must |
| COMM-04 | A post is text only, 1–2000 characters after trimming; no attachments and no links to private DealerOps records. | Must |
| COMM-05 | An author may delete their own post; the moderator may delete any post. Editing a post and suspending a member are **later scope, not built**. | Must (delete only) |
| COMM-06 | **Later scope, not built.** Any member may report a post; reports appear to moderators until handled. | Later |
| COMM-07 | Each write (channel create, post, delete) writes an audit row with the record id, the author's dealership id and the actor; message text is not logged. | Must |
| COMM-08 | The community rules are shown on the page as a note. Accepting the terms once on joining is **later scope, not built**: no acceptance is recorded. | Must (rules note only) |
| COMM-09 | Community records belong to no dealership; no community endpoint returns vehicle, customer, lead or price data of any dealership. | Must |
| COMM-10 | Channel topics (added 2026-12-02 after the demo review): `General` stays free text; a post in `Market talk` must choose `Auction`, `Wholesale` or `Retail trend`, and a post in `Tips and tools` must choose `Reconditioning`, `Photography`, `Advertising` or `Sales tool`. Both channels can be filtered by topic. | Must |
| COMM-11 | Replies (added 2026-12-02 after the demo review): a member replies to any message, top-level or a reply, as in a forum thread. Replies stay in the top-level message's thread, one indent deep; a reply to a reply names whom it answers. Deleting a message hides its replies. | Must |

## 5. Questions for the client

| # | Question | Affects |
|---|---|---|
| Q1 | Should Owners join the community, or only Managers and Sales? Does a member need approval to join? | COMM-01, COMM-08 |
| Q2 | What information should be shared: industry tips, market prices, vehicle swaps between dealers, customer referrals? Vehicle swaps would be a separate dealer-to-dealer trading feature. | COMM scope |
| Q3 | Must it be live chat, or is a forum that refreshes every few seconds acceptable? Would an external Slack or Discord space do? | Option A, B or C |
| Q4 | Who moderates the community, and how long are messages kept? | COMM-05, COMM-06 |
| Q5 | Is Facebook one-click sharing plus Instagram sharing from a phone enough, or must DealerOps post automatically as each dealership's page? | SHOP-09 |
| Q6 | Should a shared vehicle show its list price? Must the shared page carry the OMVIC dealer identity and disclaimer? | SHOP-02, SHOP-06 |

## 6. Recommendation (before the demo was built)

Kept for the record. On 2026-12-02 the team built both items as a demo so the client can review them while answering §5.


1. Build social sharing first (SHOP-06–SHOP-10) after Q5 and Q6 are answered. The scope is clear, it reuses the buyer site and the OMVIC gate, and it fits in 2–3 person-days.
2. Do not start the community until Q1–Q4 are answered and the client has seen the risks in §4.3. If it goes ahead, prefer Option A, or Option C to test whether members use it before building one.
3. Whichever is built, the same change updates `design/21` (requirements), `design/14` and `dealer-platform/openapi.yaml` (API), `design/15` (the community's tenancy scope), and adds API and UI Playwright cases named after the IDs above.
