# Frontend engineering (file split for coding)

- Status: **current React frontend engineering; updated 2026-12-07**
- Authority: approved scope amendments and 21 own behavior; 14/OpenAPI own HTTP; 15 owns identity/tenancy; this document owns React implementation. See [design guide](README.md).
- This document covers only: **routes, guards, sign-in, page↔API mapping, component split, empty/error states, English copy**. **Fields, enums, and DTOs follow the handbook / 14**; this document does not define extra columns
- Out of scope: OEM, tickets, CSV import, standalone Audit page, automatic social publishing and realtime community transport. Existing extensions and December requirements are in 21.

Coding repo: `frontend/react`. Browser HTTP **hits Gateway only**. UI is English. Copy fields and enums from handbook section 3; this document does not rewrite them. Use the existing React source tree and API clients; do not create a parallel page implementation.

---

## 1. Stack and directories (enough to start)

Stack: **React 19 + TypeScript + Vite + React Router + Zustand**. Vue is deprecated. No third-party identity SDK beyond the Google / Firebase sign-in in §4. HTTP uses axios. No Next.js, no chart library, no generic CRUD generator.

Layout (existing owners, not a scaffolding task):

```text
frontend/react/src/
  main.tsx
  App.tsx
  router.tsx
  auth/                 # password, Google and Firebase sign-in integration
  api/                  # configured Gateway HTTP clients
  store/session.ts      # account and membership access
  layouts/AppLayout.tsx
  components/           # shared controls and module-specific views
  pages/                # DmsPage, CrmPage, LeadsPage, AdsPage, AdminPage,
                        # TeamPage, ShopPage, CommunityPage, DashboardPage,
                        # SalesFunnelPage, BillOfSalePage and account pages
```

Keep session state in the existing store and form/list state local to its page. Use [DEVELOPMENT-DESIGN](DEVELOPMENT-DESIGN.md) section 2 to find the owning service/client before adding code.

---

## 2. Route table

Handbook page names: Login / Admin / DMS / CRM / Ad compliance / Assistant, plus the [21](21-Feature-Extensions.md) extensions (Leads, Sales report, Register, Profile and Team, the §9 Dashboard, bill of sale, buyer site and disclaimer, and the §10 vehicle page and Community). Use only the paths below.

| path | name | component | `meta` | post-login landing |
|---|---|---|---|---|
| `/` | `home` | `LandingPage` | `public: true` | Public landing page for signed-out visitors |
| `/login` | `login` | `LoginPage` | `public: true` | — |
| `/register` | `register` | `RegisterPage` | `public: true` | Self sign-up; signed-in users are redirected as on `/login` |
| `/shop`, `/shop/:dealer` | `shop` | `ShopPage` | `public: true` | Buyer site (design/21 SHOP-01–05, SHOP-11): **Shop vehicles** opens with a **Search vehicles** box (placeholder `Search vehicles, e.g. Toyota Corolla`, submitted by Enter or **Search**) above the dealership directory; a search calls `buyerSiteApi.search` (`GET /api/v1/public/vehicles?q=`) and replaces the directory with vehicle cards that each name their dealership (link to `/shop/{slug}`) and link **View details** to the vehicle page, where the buyer asks about it, or `No vehicles match your search.`, until **Clear search**. Without a search it shows the dealership directory of logo cards with address, phone, email, and in-stock and sold counts, filtered client-side by a **Search by dealership name or city** box (name or address), linking to `/shop/{slug}`, then one dealership's listed vehicles under a **Vehicles listed** count, with a **← Back to dealerships** button and a client-side **Search by make, model or year** box (every word must match year, make or model); a numeric id link (the ad page) is replaced by the slug once the inventory loads with **Ask about this vehicle** (inquiry drawer; the message box shows `{n} of 1000 characters left` once 50 or fewer remain). Ad text highlights prices; phone numbers are `sms:` links and e-mail addresses are `mailto:` links prefilled with the ad's vehicle. Calls only `/api/v1/public/**` through `api/buyerSite.ts`, without a token |
| `/shop/:dealer/vehicles/:vehicleId` | `shop-vehicle` | `ShopPage` | `public: true` | Public vehicle page (design/21 SHOP-06), the target of shared links: one listed vehicle with heading `{year} {make} {model}`, its photo, the public card fields, the dealership contact card, the inquiry form for that vehicle, and **← All vehicles from {legalName}** back to `/shop/{slug}`. A vehicle not in the inventory shows `This vehicle is no longer listed.` with the same link. Each vehicle card on `/shop/:dealer` links to it with **View details**. Reads the same public inventory through `api/buyerSite.ts` |
| `/disclaimer` | `disclaimer` | `DisclaimerPage` | `public: true` | Full disclaimer (AD-14); the ad result panel shows the same text in a right-side drawer; linked from the landing page, the buyer site and the bill of sale |
| `/admin` | `admin` | `AdminPage` | `roles: ['Platform.Admin']` | Admin default page |
| `/dashboard` | `dashboard` | `DashboardPage` | `roles: ['Dealer.User']` | first menu item **Dashboard** (DASH-01): inventory, sales, lead and workshop KPIs from the report endpoints, plus **Open buyer site**, which opens the `/shop` vehicle search in a new tab (SHOP-11). The sales section uses the same **Sales period** selector as the sales report (Today, This week, This month, This year). Not the post-login page, which stays `/dms` |
| `/dms` | `dms` | `DmsPage` | `roles: ['Dealer.User']` | dealership member default page |
| `/deals` | `deals` | `DealsPage` | `roles: ['Dealer.User']` | **Deal**, the menu item under **Dashboard** (DMS-35, DMS-37): the dealership's sold vehicles in the DMS table's layout, from `GET /api/v1/vehicles?status=SOLD`. The vehicle and the sale come from the DMS, the buyer from the CRM (linked to `/crm?customerId=`). Columns are the vehicle, VIN, stock number, **Purchased as** (the purchase title and condition), **Sold with title**, **Sold in condition**, the buyer, sold price, the fee total (the line names in the cell's title), discount, HST with its rate, total, who sold it and when. Filters are the search box, a sell-title filter and a sell-condition filter (`soldTitle=` and `soldCondition=` on the list, so they page on the server) and a rows-per-page choice (10/50/100); the row actions are **View**, **Invoice** and **Bill of sale**. The Owner and Managers change the sell title and the sell condition in the row through `PATCH /api/v1/vehicles/{id}/sold-title` (DMS-31, DMS-37); a Sales member reads them as text |
| `/dms/:vehicleId/bill-of-sale` | `bill-of-sale` | `BillOfSalePage` | `roles: ['Dealer.User']` | Printable bill of sale of a sold vehicle (SALE-01), opened from the drawer; `Print` uses `window.print()` and the print stylesheet hides the app chrome |
| `/dms/:vehicleId/invoice` | — | `InvoicePage` | `roles: ['Dealer.User']` | Printable invoice of a sold vehicle (DMS-30), opened from the drawer's **Open printable invoice**; laid out as the client's template (`requirements/iteration-3/INVOICE LAYOUT FOR DESIGNER.pdf`); **Print** uses `window.print()`, **Back to vehicle** returns to `/dms?vehicleId=`; a vehicle that is not sold shows `Only a sold vehicle has an invoice.` |
| `/crm` | `crm` | `CrmPage` | `roles: ['Dealer.User']` | — |
| `/leads` | `leads` | `LeadsPage` | `roles: ['Dealer.User']` | menu item **Leads** after CRM |
| `/reports/sales-funnel` | `sales-funnel` | `SalesFunnelPage` | `roles: ['Dealer.User']` | menu item **Sales report** after Leads. Vehicle sales for a **Sales period** (Today, This week, This month, This year, or **Custom range** with **From** and **To** dates and **Apply**, headed `Sales from <from> to <to>`, DMS-27; the Dashboard keeps only the presets) with a per-salesperson table, the current lead-stage snapshot (CRM-15), monthly **Stage history** (CRM-16), and **Workshop settlement** by month and assignee (WO-08). **Print** in the page header (DMS-28) calls `window.print()` once the report has loaded; the printout starts with a print-only heading of the dealership name and the chosen period with its dates, and the shared print rules hide the side menu, top bar and controls marked `no-print` |
| `/ads` | `ads` | `AdsPage` | `roles: ['Dealer.User']` | page title **Ad compliance** |
| `/team` | `team` | `TeamPage` | `roles: ['Dealer.User']`, `isTeamAdmin(dealerRole)` | Owners and managers only (design/21 AUTH-27); sales members are redirected to `/dms`. The owner sees Join requests, Members, Dealership profile and Activity; a manager sees Members and Activity. The owner's Join requests tab (`GET /dealer/notifications?includeResolved=true`) approves or rejects pending requests; resolved rows show the outcome, who settled it, and when. A `Members` tab lists current members with their dealership role and how each account was created, with **Remove** on every row the signed-in member may act on: an owner acts on every member below owner, a manager only on sales rows, and nobody on the owner row; a `Dealership profile` tab edits the legal name and contact details (14 §5.8); an `Activity` tab shows the dealership audit log (`GET /dealer/audit`, newest first) in `AuditLogPanel` (including the Source IP and Location columns), whose filters follow the column order: labeled `From date` / `To date` pickers, actor (partial match), action, record type, then `Search changes` free text (CR T2–T5). One table per view, 12 §1 |
| `/community` | `community` | `CommunityPage` | signed-in user **with business access** (`Platform.Admin`, or `Dealer.User` with a dealership); not under `DealerGuard` | Menu item **Community**, the last item for dealer users (after Team when shown) and after Admin for the platform admin (design/21 §10, COMM-01–11). A `Community rules:` note, one button per channel (`aria-pressed` on the selected one, the first by default), a **Topic filter** (`All topics` plus the channel's topics) on a channel with topics, the channel's messages (author, the username when it differs from the display name, the dealership logo and name, role, topic tag, local time, body, **Reply** for dealer users on every message and reply, **Delete** for the author or the admin with ConfirmDialog), each with its thread of replies indented one level below it (a reply to a reply shows `↪ Reply to <name>`) and an inline **Reply** box with **Reply** / **Cancel** at the end of the thread (COMM-11), and a **Message** box with **Send** for dealer users, preceded by a **Topic** select (`Choose a topic` plus the channel's topics, preset to the filter) on a channel with topics (COMM-10). The admin gets no composer, a moderator note, and a **New channel** form. Polls `GET …/messages?afterId=&topic=` every 10 seconds for new messages and replies while the channel is open (14 §12b) |
| `/profile` | `profile` | `ProfilePage` | signed-in user **with business access** (`Platform.Admin`, or `Dealer.User` with a dealership) | Account self-service: own full name and phone, plus account deletion. Username, role and dealership binding are read-only. An account that is not yet approved, or that has been unbound, does not reach this page: `AuthGuard` renders the no-access screen for every protected path, including `/profile` |
| — | `no-access` | `NoAccessLanding` | — | Signed-in user without business access. A guard renders it **in place of** the requested page; it has no path of its own |

- `/` → if not signed in, show the public landing page (brand, a banner saying the site is for dealerships, not car shoppers, with a **Shop vehicles** link, hero, feature cards, VIN decoder, ad-approval steps, and `Sign in`; no create-account button since CR C5, 2026-11-03, while `/register` stays reachable and the sample ad checks link to it); if signed in, go to `/admin` or `/dms` by role, or `/no-access` without business access. The only API the landing page calls is the anonymous VIN decode (14 §4.6.1); it reads no dealership data. `/login` and `/register` use the local password account API (sign in by email, username, or phone). The DMS **Add vehicle** form has a `Decode` button on the VIN field that prefills make, model, year, and body type from the same endpoint.
- Unknown path → signed out goes to `/login`; signed in follows the role landing above. Do not build a 404 page.
- The assistant is a floating panel on staff pages, not a route.
- **Do not** register: `/audit` or `/tickets`.
- `/login` accepts the account's email, username, or phone, plus its password. `/register` accepts a username, a display name, an email and/or phone, and a password. Both carry a **Google** sign-in button (AUTH-23, added 2026-10-15), which is hidden when no client id is configured; no other social provider is present.
- Audit: **hidden at the bottom of the DMS / CRM / lead detail drawer and the ad workspace**, calling handbook `GET /audit?entityType=&entityId=`, **the owner and managers; sales members see none**. No standalone Audit page and no menu item; the dealership log is the Team `Activity` tab and the platform log is the Admin `Audit log` tab.

Query strings (optional deep links): `/dms?vehicleId=`, `/crm?customerId=`, `/ads?vehicleId=` (used by assistant cards), `/leads?leadId=` (CRM customer drawer). Do not put `dealerId` in the route as the tenant authority.

---

## 3. Route guards

The guard components in `src/router.tsx` (AuthGuard, AdminGuard, DealerGuard, TeamGuard) run in a fixed order:

1. **Not signed in** (no stored login token, and not `meta.public`) → `/login`, remember `redirect`.
2. **Signed in and on `/login`** → after `GET /me`, go to `/admin` or `/dms` by role.
3. **Wrong role / no permission**
   - `Platform.Admin` visiting `/dms` `/crm` `/leads` `/reports/sales-funnel` `/ads` `/team` → send back to `/admin`; do not render business tables.
   - `Dealer.User` visiting `/admin` → send back to `/dms`.
4. `GET /me` fails with 401 → clear session, return to `/login`.
5. Role is not `Platform.Admin` | `Dealer.User` (or `active=false`, if the handbook response includes it), or the account is a `Dealer.User` with no dealership → stay on the no-access screen for every protected path, including `/profile`. The shell offers sign-out and one join request. Do not invent a third role.

Menu and guards use the same rules: Admin **renders** Admin and Community; staff **renders** Dashboard, DMS, CRM, Leads, Sales report, and Ad compliance, plus the floating Assistant and the header inbox, which lists buyer-site inquiries with **Open lead** (design/21 SHOP-04); an owner or a manager also gets Team, and the owner sees join requests in the same inbox; every dealer user gets Community last. The header chip renders the dealership role through `enumLabel`, so it shows `Owner`, `Manager`, or `Sales`. On Admin, members show their dealership role with a role select of `OWNER` / `MANAGER` / `SALES`. Do not rely on hiding buttons for unauthorized access; the route blocks first.

**Sales members never see audit or the payment ledger** (15 §2.5, AUD-17, PAY-05). Check `isTeamAdmin(useSessionStore().dealerRole)` and, for sales members, do not render `AuditTrail` panels, the payment ledger (balance line and payment rows), **Remove** payment, or the bill of sale's payment rows, and do not call `GET /audit`, `GET /dealer/audit`, `GET /vehicles/{id}/payments`, or `DELETE …/payments/{paymentId}` at all, so sales sessions produce no 403 noise. Sales members keep the add-payment row and see a confirmation of the payment they just recorded.

---

## 4. Sign-in and HTTP (half page)

Email, username, or phone plus password; the username is also the backend account key. See [15](15-Data-Auth-and-Gateway.md) §8. Variable names must match `dealer-platform/env.example`:

| Variable | Purpose |
|---|---|
| `VITE_GATEWAY_URL` | sole API root; local `http://localhost:8080` |
| `VITE_FIREBASE_*` | Firebase web config for email sign-in (`src/auth/firebase.ts`). Values live in `frontend/react/.env.local`, which is Git-ignored (client handoff: never commit them). Empty disables only the Firebase fallback |

- **Sign-in button**: one email/username/phone field + password field, one `Sign in` button, plus the Google button rendered by Google Identity Services (`AUTH-23`), hidden when no client id is configured. No other social provider and no redirect flow — Google returns an ID token in-page.
- **Login call**: `src/auth/login.ts` posts `{ identifier, password }` to `POST ${VITE_GATEWAY_URL}/api/v1/auth/login`; `identifier` is the email, username, or phone. It stores the returned JWT in `sessionStorage`.
- **Session**: after a successful login, `GET ${VITE_GATEWAY_URL}/api/v1/me` (14: `role`, `dealerId`, `dealerLegalName`; for Admin the last two are `null`). Top-bar dealership name: staff uses `dealerLegalName` (placeholder `Dealership` if empty); Admin is always `Platform Admin`.
- **Gateway only**: `api/http.ts` uses `baseURL = import.meta.env.VITE_GATEWAY_URL`, path prefix `/api/v1`. Do not point axios at 8081/8082. Do not call `/internal/v1/**`.
- **Bearer interceptor**: each request reads the stored token and sets `Authorization: Bearer <token>`; no silent refresh (tokens expire after 1 hour — sign in again). Do not put `dealerId` in query/body as a tenant switch (handbook: ignore dealer IDs sent by the frontend).
- **Uniform error body**: `{ code, message }`. 401 → sign in again; 403/404/409/400/502 → in-page error or a toast/in-app error, **not an empty table**. Optimistic writes include `version`; `409 VERSION_CONFLICT` tells the user to refresh and write again.

---

## 5. Page ↔ API mapping (handbook section 5)

All paths are relative to Gateway: `/api/v1/...`. After success, "refresh" means re-fetch this page's main list or the current detail — not a full-site reload.

### 5.1 Global

| When | Handbook path | Success | Failure copy |
|---|---|---|---|
| Enter any protected page / login landing | `GET /me` | Write the session store (Zustand): `role`, `dealerId` | `401` Sign in required; otherwise Could not load profile |

### 5.2 Login `/login`

| Control | Handbook path | Success | Failure |
|---|---|---|---|
| `Sign in` (email, username, or phone + password) | `POST /auth/login` then `GET /me` | Admin→`/admin`; staff with `dealerId`→`/dms`; unbound / no business access→`/no-access` | Invalid sign-in name or password. |

No "Forgot password".

The CRM link picker uses each vehicle’s `linkedCustomer` (`{id, name}` or `null`) from `GET /vehicles` to establish occupancy; the customer list’s single `linkedVehicle` is only a preview. Only unlinked vehicles are offered. Customer audit history includes link and unlink events even after the relationship row is deleted.

### 5.3 Admin `/admin` (Platform.Admin only)

**Information-architecture ruling: one route, five in-page Tabs** (Dealerships, Members, Pending accounts, Ad rules, Audit log). Do not split a second Admin page.

- Tab **Dealerships**: columns Name, Contact, Staff count, Actions. Filter: dealership name. Primary button `New dealership`.
- Tab **Members**: columns Username, Dealership, Role, Contact, Sign-in, Status, Actions. Filter: username. Compose data from existing APIs: `GET /admin/dealers`, then `GET /admin/dealers/{id}/members` per dealer, flatten on the frontend (**do not invent** `GET /admin/members`).
- Row `Staff`: drawer showing that dealership's members only; binding happens in the drawer. Below the bind form, tabs `Staff` and `Pending accounts` show one table at a time. Each member row (drawer and Members tab) has a **Status switch** (`Active` / `Inactive`): switching off asks for confirmation and calls the Unbind DELETE; switching on re-activates the same membership with `POST /admin/dealers/{id}/members` and only `{username}` (the existing account keeps its password). `409 DUP_MEMBER` on re-activation → `Already active at another dealership. Deactivate it there first.`
- **Pending accounts** tab (its own tab next to Members) ([21](21-Feature-Extensions.md) §5): `GET /admin/pending-users` lists self sign-ups with no dealership; `Add to dealership` picks a dealership and calls `POST /admin/dealers/{id}/members` with only `username` (no password; the account keeps its own email/phone and password).
- Tab **Ad rules** (AD-15): `GET /admin/compliance-rules` lists the built-in catalog. Each row can be enabled or disabled, set to `BLOCK` or `REVIEW`, and given a finding message. `PUT /admin/compliance-rules/{ruleId}` saves that row and makes existing ad checks stale. Dealer users cannot open this tab.
- Tab **Audit log**: `GET /admin/audit` in `AuditLogPanel` with a Dealership column; the same filters as the Team `Activity` tab plus a dealership id before `Search changes` (CR A4); newest first. The Location column is the place stored with the row (`clientLocation`), next to Source IP. Sign-ins and other operations are the same log; the Action filter separates `LOGIN` / `LOGIN_FAILED` from the rest. A missing place shows `Unavailable` when an IP was stored, and `Not recorded` when there is no IP. The log (also the Team `Activity` tab) fits its container with no horizontal scrollbar: the Changes column takes the width the other columns leave and is cut to one line with an ellipsis, and other cells may wrap; its `Details` link opens a modal with the row's full `fieldSummary` JSON and, when present, the `previous` JSON (CR-069).

**Iteration 3 (DLR-01–DLR-07, AD-18; design/21 §7.1):** the Dealerships filter is **Dealership name or phone**, and its suggestions show the phone. The table columns are Name, Dealer no., Contact, Logins (active memberships) and Owner. The New/Edit dealership drawer adds Dealer number, HST number and Mailing address (required on create, and on edit once stored; **Same as contact address** copies the contact address), Number of staff, Notes, and an Attachments field (`DealerAttachmentsField`). On create the picked files are uploaded right after the dealership is created; a failed file is named in the success notice. On edit each file uploads at once and can be downloaded or deleted. The Ad rules tab has **Add rule**, which opens a drawer with Name, Match, Phrases (one per line), Ad type, Severity, Message and Enabled. Custom rows show a Custom tag with a summary of their phrases, and offer Edit and Delete (confirmed) next to Save. The Team **Activity** view shows `DEALER` changes to the dealer number, HST number, mailing address and number of staff to the Owner and Managers, because they are the dealership's own details; it never shows the admin's notes, not even whether they changed. The Admin **Audit log** shows that a notes change happened, never the text.

| Control | Handbook path | Success refresh | Failure code → English |
|---|---|---|---|
| Enter page / Search / Reset | `GET /admin/dealers` | dealership table | `403` You cannot open Admin; otherwise Could not load dealerships |
| `New dealership` submit | `POST /admin/dealers` four contact fields | dealership table; switch to Dealerships | `400 VALIDATION` Check required contact fields |
| Open Staff drawer | `GET /admin/dealers/{id}/members` | drawer table | `404` Dealership not found |
| `Bind staff` submit | `POST /admin/dealers/{id}/members` `{username,displayName,password,email,phone}`; new account requires an email and/or phone. No active owner → **201** and the member is `OWNER`. An owner already exists → **202** and a join request, with the notice `Join request sent to the dealership` | members table, or Pending accounts for a join request | `400` Check username, display name, password, and a valid email and/or phone; `409` duplicate identifier or active membership |
| `Unbind` (after confirm) | `DELETE /admin/dealers/{id}/members/{username}` | same as above | `404` Member not found; `409 LAST_OWNER` when the only owner still has other members |
| Members Tab load | the two GETs above combined | member table | same as dealership/member GET |

`staffCount`: already returned by the 14 list (count of that dealership's active memberships). Show `—` when missing. Fields follow the handbook/14.  
| `Edit` (row action) → `Save` | `PATCH /admin/dealers/{id}` with the row's `version` and `active`, the four contact fields, and `logoDataUrl` | dealership table | `400` server detail; `409 VERSION_CONFLICT` This dealership changed elsewhere. Close and reopen Edit. |

`Edit` reuses the `New dealership` drawer, filled from the table row, and adds a `Logo` field (upload, replace, remove). The chosen image is downscaled in the browser to a PNG of at most 160 px before it is sent (14 §3.4). The logo shows next to the dealership name in the table and, for bound staff, in the app header next to the legal name (from `GET /me` `dealerLogoDataUrl`; staff see a change after their next page load). Bind staff supplies a username, an email and/or phone, and a temporary password directly in that one form; sign-in uses only the email or phone and password. While the dealership has no owner this bind creates that owner; once an owner exists the same form files a join request instead of a membership.

### 5.4 DMS `/dms` (Dealer.User only)

Filter row, broad to narrow: `Make` → `Model` → `Year` cascading selects, then `VIN` text, `status`, `condition`; 10 per page. Make and model options come from `GET /catalog/makes` and `GET /catalog/models?make=` (14 §4.6). Year options run from next year down to 1900. Model is disabled until a make is chosen and Year until a model is chosen; changing a broader level clears the narrower ones. Make and model selects allow typed values, so the filter still works when the catalog is unavailable (a warning line says so). Query: `make` `model` `modelYear` `q` `status` `condition` `page` `size`. **Pagination envelope `{items,page,size,totalElements}`, `page` starts at 0** (14). Fields follow the handbook/14.

| Control | Handbook path | Success refresh | Failure |
|---|---|---|---|
| Enter / Search / Reset / page | `GET /vehicles` | vehicle table | `403` use the no-access state; otherwise Could not load vehicles |
| `Add vehicle` submit | `POST /vehicles` handbook required fields | vehicle table | `400 VIN_DUP` VIN already in this dealership; `400` Check required fields |
| Row `Edit` / save | `GET/PATCH /vehicles/{id}` with `version` | that row + open drawer | `404` Vehicle not found; `SOLD_LOCKED` Purchase fields are locked; `409 VERSION_CONFLICT` Refresh and retry |
| Row `Share` (rows with `listedOnBuyerSite`) | `GET /vehicles/{id}/share`, then `POST /vehicles/{id}/share` `{channel}` before each channel action (14 §4.9, SHOP-08–10) | **Share vehicle** dialog: photo, read-only caption, page link, **Share to Facebook** (sharer link with `shareUrl`), **Share to Instagram** (Web Share API with the photo and caption when the browser can share files; otherwise copy the caption and download the photo), **Copy link**, **Download photo** (disabled without a photo), `Close`; status line in `role="status"` | `409 NOT_PASSED` shows the API message with only `Close`; other failures show the API message |
| Row `Sell` small-dialog submit | `POST /vehicles/{id}/sell` `{soldOn,soldPrice,version,titleStatus}` and a buyer: `buyerCustomerId`, `newCustomer` for **Add a new customer** (CRM-21), or `buyerName` for Other. The dialog shows cost, work-order spend and list price, and a required **Sold with title** select (DMS-31). **Fees** is a growing list of the dealer's own named lines with **Add fee** and **Remove** (DMS-33), sent as `fees`. **Tax rate** is a select of the `rates` from `GET /vehicles/sales-tax` (loaded once when the dialog first opens), starting at the dealership's `rate`; there is no free-text rate, so a mistyped rate cannot be charged (DMS-32). The picked rate is sent unchanged as `hstRate`. The preview shows one line per part of the rate — **HST (13%)**, or **GST (5%)** and **PST (7%)** / **QST (9.975%)** apart — each rounded on its own like the server. The DMS drawer, View pop-up, bill of sale and invoice show the sale's `soldTaxLines` the same way, the Deals **Tax** column shows the total with the parts named, and the invoice prints a totals row and a tax-summary row per line. The dialog previews **HST**, **Total cost for customer**, and **Due balance** = total − **Amount received**, which is sent with **Received by** as `amountReceived`/`amountReceivedMethod` (DMS-34). A line still being typed holds the preview back rather than showing a wrong total. Client checks before any request: a fee without a name, a discount above price + fees, no tax rate picked, and an amount received above the total. The buyer select is never replaced by fixed text; a linked customer is only what it starts on (CRM-21) | vehicle table (row dimmed); that vehicle's open leads close; a CRM buyer becomes `PURCHASED` (CRM-19); money received appears on the payment ledger | `400 SOLD_PAIR_REQUIRED` Sold date and price are required together; `400 VALIDATION` when the buyer, the title or a fee name is missing; `409 VEHICLE_ALREADY_LINKED` when another customer holds the vehicle; `409 WORK_ORDERS_OPEN` Finish or cancel open work orders before selling; `404` |
| List column **Open work orders** | `openWorkOrders` on each vehicle | vehicle table | count or — |
| Drawer **Work orders** (above Audit) | `GET/POST /vehicles/{id}/work-orders`, `PATCH /work-orders/{id}`; assignee options from `GET /members` | work-order table, then vehicle version, repair cost, audit, and list | `409 WORK_ORDER_CLOSED`; `409 SOLD_LOCKED`; `400` Check required fields. `Start`, `Done` (dialog: completion note + cost, added to the repair cost), `Cancel` (ConfirmDialog); actions hidden on sold vehicles |
| Drawer listing details: Stock number, Mileage (km), Exterior colour, List price, Fuel type | `POST`/`PATCH /vehicles` (DMS-18) | list columns **Stock #** and **List price**; search also matches the stock number | per-field errors; duplicate stock number under its field; read-only when sold |
| Drawer **Payments** (sold vehicles, above Work orders) | `GET/POST /vehicles/{id}/payments`, `DELETE …/payments/{paymentId}` (PAY-01–05) | owner or manager: balance line, payment rows, then the drawer audit; sales member: `POST` only, then a confirmation of the recorded payment | field errors (`amount`, `paidOn`) in one line; owner or manager: the add row is hidden when the balance is 0, `Remove` with ConfirmDialog. A sales member sees only the add row |
| Drawer **Bill of sale** link (sold vehicles) | `/dms/{id}/bill-of-sale` reads `GET /vehicles/{id}`, `GET /customers/{linkedCustomer.id}`, and for the owner or a manager `GET /vehicles/{id}/payments` | printable page; payment rows only for the owner or a manager | "Only a sold vehicle has a bill of sale."; a missing buyer shows a warning line |
| Drawer **Image Studio** (between Work orders and Audit) | `GET/POST /vehicles/{id}/photos`, `GET …/{photoId}/content?variant=`, `POST …/{photoId}/enhance`, `DELETE …/{photoId}` | thumbnails + preview, then the drawer audit | `415` Photo must be a JPEG or PNG image; `400` Photo must be 2 MB or smaller / at most 10 photos. Images load as Blobs through the HTTP client (an `<img>` tag cannot send the bearer token); object URLs are revoked on reload, delete, re-enhance, and unmount. Presets `Auto fix` / `Brighten` / `Sharpen`; Original / Enhanced toggle; `Delete` with ConfirmDialog |
| `Add vehicle` VIN `Decode` | `GET /catalog/vin/{vin}` | prefill make, model, year; body class, engine, country, manufacturer shown as reference, not saved | 400 / 404 / 502 copy from `vinDecodeError` |
| Drawer sold fields (sold vehicles) | `soldHst`, `soldOfficeFee`, `soldDiscount` and `soldTotal` from `GET /vehicles/{id}` (DMS-24, DMS-30); **Open printable invoice** links `/dms/{id}/invoice` | drawer, View pop-up and bill of sale show HST and the total | `soldHst` null (sold before DMS-24) shows `Not recorded (sold before HST was tracked)` |
| Drawer **Return to inventory** (sold vehicles; owner or manager, hidden for sales) | `POST /vehicles/{id}/return-to-inventory` `{reason,note,version}` from a ConfirmDialog with a required reason select and a note (required for Other, ≤ 500) (DMS-25) | drawer, vehicle table, audit, and **Sale returns** | `409 PAYMENTS_RECORDED`, `409 VERSION_CONFLICT` and `403` show an error line in the dialog; a missing reason or an Other without a note is refused before the post |
| Drawer and View pop-up **Sale returns** | `GET /vehicles/{id}/returns` in `SaleReturnHistory` (any member; not for shared vehicles) | reloads after a return | renders nothing when there is none; a load failure shows an error line |
| Detail footer Audit (owner or manager) | `GET /audit?entityType=VEHICLE&entityId=` | refresh audit list only | `404` do not show business fields |
| Detail linked customer / ad status | `linkedCustomer` from `GET /vehicles/{id}` (link to `/crm?customerId=`); `GET /vehicles/{id}/listing` `checkStatus` | detail drawer | ad status shows `Could not load ad check status.` |
| `Delete vehicle` (after confirm; hidden when sold) | `DELETE /vehicles/{id}` | vehicle leaves the active list; sales, closed work orders, listing, and audit stay | `409 SOLD_LOCKED` Sold vehicle cannot be deleted; `409 VEHICLE_ALREADY_LINKED` Unlink the customer first; `409 WORK_ORDERS_OPEN` Finish or cancel open work orders first |

Sold: purchase fields read-only, hide Sell and Delete. Cross-dealership ids are treated as 404. A deleted VIN still counts as taken in that dealership.

### 5.5 CRM `/crm` (Dealer.User only)

Filters: `q` (Name/Email/Phone), `linked`, `status` (CRM-19). Pagination same as DMS: `page`/`size`, envelope `{items,page,size,totalElements}` (14). Fields follow the handbook/14.

| Control | Handbook path | Success refresh | Failure |
|---|---|---|---|
| Enter / Search / Reset | `GET /customers` | customer table | `403` no-access state; otherwise Could not load customers |
| Row `View` (CRM-20) | `CustomerViewDialog`: `GET /customers/{id}`, `GET /leads?customerId=&size=10`, and for the owner only `GET /customers/{id}/attachments` | read-only pop-up; **Edit** opens the drawer | load errors show in the pop-up; non-owners see `Only the owner can view uploaded ID documents.` without calling the attachment list |
| `Add customer` | `POST /customers` four required fields, the required **Status** (Test drive / Purchased, CRM-19) and optional **Notes** (textarea, ≤ 2000); a chosen in-stock car (required for Purchased) is then linked with `PUT /customers/{id}/vehicles/{vehicleId}`. A matching name, email, phone or address asks `Create anyway?` before the post (`GET /customers/duplicates`) | customer table; a duplicate email also shows the non-blocking warning | `400` Check required fields |
| `Edit` save | `GET/PATCH /customers/{id}`. The same duplicate check asks `Save anyway?` | that row + drawer | `404` Customer not found; `409 VERSION_CONFLICT` |
| `Link vehicle` (searchable Select, this dealership, unlinked only (in stock or sold)) | `PUT /customers/{id}/vehicles/{vehicleId}` | customer table Linked vehicle + drawer | `409 VEHICLE_ALREADY_LINKED` Vehicle already linked; `404` Vehicle not found. A same-store sold vehicle is a valid link. |
| `Unlink` (after confirm) | `DELETE /customers/{id}/vehicles/{vehicleId}` → **204** no body | customer table Linked vehicle + drawer | `404` Link not found; `409 SOLD_LOCKED` Sold vehicles cannot be unlinked |
| Link-vehicle dropdown data | Link options call `GET /vehicles` with `page` and `size` only (no `status` filter), requesting size 10, adopting the size the server returns (capped at 10), and paging until the accumulated count reaches `totalElements`. Drop every vehicle whose `linkedCustomer` is set (this customer or another) | dropdown | only unlinked vehicles are listed. In-stock and sold vehicles both appear. Fields follow the handbook/14 |
| Detail Audit (owner or manager) | `GET /audit?entityType=CUSTOMER&entityId=` | audit list | `404` |
| Detail **Leads** list | `GET /leads?customerId=` | leads list; each row links to `/leads?leadId=` | Could not load leads |
| Detail **New lead** (CR R2) | navigates to `/leads?newLeadFor={customerId}`, which loads `GET /customers/{id}` and opens **Add lead** with that existing customer selected; saving uses `POST /leads` | leads table | the customer load error shows in an alert |
| `Delete customer` (after confirm) | `DELETE /customers/{id}` | customer leaves the active list; sales, links, and audit stay | `404` Customer not found; `409 SOLD_LOCKED` the customer bought a sold vehicle and cannot be deleted |
| Audit after unlink (optional) | `GET /audit?entityType=CUSTOMER_VEHICLE&entityId=` | audit list | `404` |


### 5.5b December inventory and customer workflows

| Entry | Client/component owner | Required state and recovery |
|---|---|---|
| DMS Other dealerships | `SharedInventoryView`, `sharedVehiclesApi` | Shown when the session's `sharedInventoryAccess` (from `GET /me`) is true: the Owner, Managers, and Sales members allowed under DMS-26; own and shared lists retain separate request state. Search/filter/sort reset the page; stale responses cannot overwrite the latest result. Only View is offered on shared rows |
| DMS View | `VehicleViewDialog`, own/shared vehicle and photo clients | Fetch details plus metadata for the selected context, then protected image blobs. Show loading/error/No photos separately; release URLs on close/change; move focus into the labelled dialog and return it on close. **Print** beside **Close** (DMS-29, enabled once the vehicle loads) calls `window.print()`; while the pop-up is open the dialog portals a `.vehicle-print-sheet` into `<body>` (hidden on screen; the print stylesheet hides every other `<body>` child) with the dealership name (the session's `dealerLegalName`, or the shared vehicle's `dealerName`), VIN, year, make, model, list price, stock number, mileage and fuel type; a missing value prints `Not recorded` |
| DMS row photo | `VehicleThumb` | Use derived `coverPhotoId`, correct own/shared content route and a placeholder for missing/failed images. An old image response cannot populate another row |
| CRM Export CSV | `CrmPage`, `customersApi.exportCsv`, `saveBlob` | Owner-only button, progress/error state, one download on success; do not export only the current client-side page |
| CRM create with IDs | `CrmPage`, `CustomerAttachmentsField` | Queue files, save once, upload sequentially. Show uploaded count and failed filenames/reasons, retain saved customer context for retry; do not repeat create |
| CRM status and View (CRM-19, CRM-20) | `CrmPage`, `CustomerViewDialog`, `customersApi` (`CUSTOMER_STATUSES`) | Status select and Status filter; the car picker lists in-stock vehicles only and links after the create. View loads the customer and its first 10 leads, and the ID document names for the Owner only; ignores responses after close or another customer |
| DMS sale HST, return and history (DMS-24, DMS-25) | `DmsPage`, `vehiclesApi.salesTax` / `returnToInventory` / `returns`, `SaleReturnHistory` | Preview HST from the loaded rate and show `Enter the sold price` until the price is valid. Return only for the Owner or a Manager; after a return reload the drawer, list and `SaleReturnHistory` (`refreshKey`) |
| DMS print and invoice (DMS-29, DMS-30) | `VehicleViewDialog`, `InvoicePage`, `DmsPage`, session `dealerHstNumber` | View **Print** renders a print-only vehicle sheet (dealership name and eight listing fields, `Not recorded` when missing). The invoice reads the vehicle, the linked customer and, for the owner or a manager only, the payment ledger (PAY-05); Payment and Balance due are left out for a Sales member |
| Sales report range and print (DMS-27, DMS-28) | `SalesFunnelPage`, `reportsApi` | **Custom range** shows From/To and **Apply**; a refused range shows the server message and keeps the last report; **Print** is disabled while loading and prints the dealership name and period |
| Buyer-site vehicle search (SHOP-11) | `ShopPage`, `buyerSiteApi.search` | Search box above the dealership list; the search runs on submit; empty state and **Clear search** back to the list |
| Team shared inventory access (DMS-26) | `TeamPage`, `teamApi.setSharedInventory` | Column **Other dealerships' inventory**: `Always` for the Owner and Managers, a checkbox for Sales; reload members after the `PUT`. The affected member's session picks up `sharedInventoryAccess` from `GET /me` on the next page load |
| CRM edit IDs | `CustomerAttachmentsField`, customer attachment client | Any authorized editor uploads; Owner alone lists/downloads/deletes. Handle the server cap/type/size errors at the file control. Old list responses must not overwrite successful mutations |

A loading metadata request and upload/delete can overlap. Serialize them or invalidate the earlier request generation before committing a mutation result; a later refetch must reflect the saved state. Merely checking the customer id is insufficient when two requests concern the same customer. Also ignore responses after close, selection or permission changes.

### 5.5a Leads `/leads` (Dealer.User only)

Lead follow-up ([21](21-Feature-Extensions.md) §3, 14 §5.5). Filters: customer name `q`, `stage`, `owner`, **Overdue only**; 10 per page; overdue follow-up dates in red.

| Control | Handbook path | Success refresh | Failure |
|---|---|---|---|
| Search / filters / page | `GET /leads` | lead table | `403` no-access state; otherwise Could not load leads |
| `Add lead` drawer | `POST /leads` with `customerId` (remote customer search) **or** `newCustomer` four fields; optional in-stock vehicle, owner (`GET /members`, default the signed-in member), follow-up date, first note | lead table | `400 WRONG_DEALER_OR_SOLD` Vehicle must be in stock; `409 LEAD_DUPLICATE` for a second open lead on the same customer and vehicle; `400` Check required fields |
| Lead drawer save | `PATCH /leads/{id}` full state with `version` (LOST needs a reason) | drawer + table | `409 LEAD_CLOSED` while the lead is WON or LOST (notes can still be added); `409 LEAD_DUPLICATE` for a second open lead on the same customer and vehicle; `409 VERSION_CONFLICT` |
| `Reopen lead` (closed leads) | `POST /leads/{id}/reopen` `{stage,version}` with stage `NEW`, `CONTACTED` or `QUALIFIED` | drawer + table | `409 LEAD_CLOSED` when a won lead's vehicle was sold to that customer; `400 WRONG_DEALER_OR_SOLD` when the vehicle is no longer in stock |
| Add note | `POST /leads/{id}/notes` | notes timeline (newest first) | `400` |
| Drawer Audit (owner or manager) | `GET /audit?entityType=LEAD&entityId=` | audit list | `404` |
### 5.6 Ad compliance `/ads` (Dealer.User only)

Left: pick a vehicle + ad form; right: check results. The checklist changes immediately with `adKind` / `medium` (copy rules are in handbook sections 3/6; the frontend only switches displayed items and does not invent fields). Overall status may only be: Blocked / Needs AI review / Passed / Stale / AI unavailable.

| Control | Handbook path | Success refresh | Failure |
|---|---|---|---|
| Left vehicle row / select vehicle | `GET /vehicles` (prefer no `status` filter; sold vehicles can still show ads but are product-read-only) | left table with one filter per column (search, ad type, medium, check status, buyer site; `GET /vehicles?q=&adKind=&medium=&checkStatus=&buyerSite=`, applied by Search, cleared by Reset), a **Buyer site** column (Listed when in stock, ready and passed; Taken down (sold) for a sold vehicle with a ready ad) and the buyer-site listed count from `GET /public/dealers/{dealerId}/inventory` above it | same as DMS |
| Load listing after select | `GET /vehicles/{id}/listing` (empty draft if none) | left form + right status | `404` Vehicle not found |
| `Save draft` | `PATCH /vehicles/{id}/listing` with `version` | form version; right state becomes Stale (if it was Passed) | `404`; `409 VERSION_CONFLICT` |
| `Run check` | `POST /listings/{id}/checks` | right results; wait up to about 15s, button loading | `404`; `409` version conflict; `502 AI_UNAVAILABLE` right state **AI unavailable**, **never show Pass** |
| `Mark ready` | `POST /listings/{id}/ready` | right state | `409 CHECK_STALE` Check is stale. Run check again; `409 NOT_PASSED` Check has not passed |
| `Export TXT` | `POST /listings/{id}/exports` → `text/plain` download | do not change the table | same 409s; clickable only when **Passed and not Stale** |
| Listing history (owner or manager) | `GET /audit?entityType=LISTING&entityId=` after a saved listing loads | audit list below the results | `404` |

No live external publishing. The AD-16 capstone extension provides a browser-only marketplace simulation with explicit disclosure that it does not contact external platforms. Admin never enters this page.

### 5.7 Assistant — floating panel on staff pages (Dealer.User only)

It has no route of its own; see the route table note above. `AssistantWidget` mounts on every signed-in business page and is hidden on `/` `/login` `/register`.

| Control | Handbook path | Success | Failure |
|---|---|---|---|
| `Ask` | `POST /assistant/ask` `{text}` | short summary + ≤5 cards; cards navigate to `/dms` `/crm` `/ads` | `403` no-access state; `400 VALIDATION` empty question; network/5xx Could not ask assistant |

Response body follows **14** (fields follow the handbook/14; do not guess with the old `resources` shape):

```json
{
  "summary": "…",
  "summaryAvailable": true,
  "cards": [
    { "kind": "VEHICLE", "id": 10, "label": "2020 Toyota Camry", "status": "IN_STOCK" }
  ]
}
```

`kind`: `VEHICLE` | `CUSTOMER` | `LISTING`. `LISTING` cards may include `vehicleId`, `checkStatus`. The frontend maps these to `/dms` `/crm` `/ads` itself (14 does not specify Vue routes).  
If the model is down but HTTP is still **200**: `summary` is `null`, `summaryAvailable=false`, `cards` still render; the summary area is fixed English **`Smart summary unavailable`** (follow 12; do not use document 10's Chinese wording).  
Do not change vehicles/customers/checks on this page. Cards must not show phone / email / homeAddress.

### 5.8 Pages not to invent

| Idea | Ruling |
|---|---|
| Standalone Audit page or tickets | Do not build. Record history lives in the DMS, CRM, and lead drawers and the ad workspace (the owner and managers; sales members see none); the logs are the Team `Activity` and Admin `Audit log` tabs. Leads are the `/leads` route |
| Admin viewing vehicles | Do not build. Hitting a business URL is 403/404 from the backend; the frontend guard already blocks |
| Browser calling `/internal/v1/ad-check` or `/internal/v1/assistant` | Forbidden |

---

## 6. Component list (do not over-design)

| Component | Responsibility | Do not |
|---|---|---|
| `AppLayout` | left menu + top bar (dealership name or `Platform Admin`, role, `Sign out`) + route content | KPI strip, multi-dealership switcher |
| `AppMenu` | Admin: Admin and Community. Staff: Dashboard, DMS, CRM, Leads, Sales report, Ad compliance, permitted Team, and Community. Assistant is the floating panel, not a menu item | inject tickets by permission |
| `DataTable` | page size 10 + at most 3 text links in actions + status Tag; sold rows dimmed | price slider, inline universal editor |
| `FormDrawer` / Dialog | create/edit; enums via the in-house Select | multi-step wizard |
| `ConfirmDialog` | Sell, Unbind staff, Unlink (12: second confirmation for sell/unbind) | — |
| `PageState` | shared loading / empty / error / forbidden slots | paint failures as empty tables |
| `AdWorkspace` | form left, results right; checklist changes with type/medium | a fifth overall status |
| `AssistantCard` | title + link into an ordinary page; no contact details | mutate data inside the card |

Sell small dialog (may live inside `DmsPage`): Sold date + Sold price, required as a pair. CRM link-vehicle Select lists this dealership's unlinked vehicles (in stock or sold).

---

## 7. Admin information architecture (ruling)

**Ruling: single page `/admin` + five Tabs (Dealerships | Members | Pending accounts | Ad rules | Audit log); member edits use a drawer.**

Reason: 12 gives two column sets and two filters ("dealership name / staff email"), AD-15 adds a tab for the global rule editor, and the finance-grade audit (AUD-10–17) adds the platform audit log tab. There is still no third Admin sub-route. The Staff drawer reuses the same member APIs. Do not add an `/admin/members` route.

---

## 8. Assistant failure copy

Follow **12**, in English:

- Model unavailable but resource cards still present: `Smart summary unavailable`
- Whole-page request failure: `Could not ask assistant` (not Pass, and not Chinese)

Do not use document 10's Chinese wording.

---

## 9. Unlink customer vehicles

- UI: CRM detail provides `Unlink` for a linked vehicle; **second confirmation is required** (12).
- API (align 14): `DELETE /api/v1/customers/{id}/vehicles/{vehicleId}` → **204** no body. Audit `CUSTOMER_VEHICLE` / `UNLINK`.
- **Sold vehicles cannot be unlinked** (15): hide or disable the button when `status=SOLD`; if the request is still sent → `409 SOLD_LOCKED`, copy `Sold vehicles cannot be unlinked`.
- No such link or cross-dealership → `404`. Do not pretend to unlink with an empty PUT.

---

## 10. Four states per page (one line each)

| Page | loading | empty | error | no access |
|---|---|---|---|---|
| Login | Signing you in… | (no list; show the login card only) | Invalid sign-in name or password. | A signed-in wrong role never stays here; the guard redirects immediately |
| Admin | Loading dealerships… | No dealerships yet. | Could not load dealerships. | You do not have access to Admin. |
| DMS | Loading vehicles… | No vehicles match. | Could not load vehicles. | You do not have access to DMS. |
| CRM | Loading customers… | No customers match. | Could not load customers. | You do not have access to CRM. |
| Ad compliance | Loading listing… | Select a vehicle to start. / No vehicles to advertise. | Could not load listing. | You do not have access to Ad compliance. |
| Assistant | Asking… / Loading | Ask a question about this dealership. | Could not ask assistant. | You do not have access to Assistant. |

Failures must not look like empty tables. Ad AI failure uses the right pane **AI unavailable**, not table empty, and never Passed.

---

## 11. English copy (controls, enough to code)

| Location | Copy |
|---|---|
| Login button | Sign in (fields: Email, username or phone number; Password) |
| Top-bar exit | Sign out |
| Top-bar Admin | Platform Admin |
| Menu | Admin · DMS · CRM · Leads · Sales report · Ad compliance · Team |
| Admin primary button | New dealership |
| Admin tabs | Dealerships · Members · Pending accounts · Ad rules · Audit log |
| Admin members | Bind staff · Unbind |
| DMS | Add vehicle · Edit · Sell · Delete vehicle |
| Sell dialog | Sold date · Sold price · Confirm sale |
| CRM | Add customer · Link vehicle · Unlink · Delete customer |
| Ad | Save draft · Run check · Mark ready · Export TXT |
| Check states | Blocked · Needs AI review · Passed · Stale · AI unavailable |
| Assistant | Ask · Smart summary unavailable |
| Table actions | at most three text links; no icon sea |

Enum dropdown values match the handbook: `TRADE_IN` `AUCTION` `PRIVATE_PURCHASE` `OTHER`; `CERTIFIED` `AS_IS` `IRREPARABLE` on the vehicle form, with `UNFIT` kept in the Condition **filter** only, so records saved with it stay findable (DMS-31); `CLEAN` `SALVAGE` `REBUILT` `AS_IS` for both titles (DMS-31); `IN_STOCK` `SOLD`; `CASH` `FINANCE` `LEASE`; `ONLINE` `RADIO_TV_BILLBOARD`. Display may use spaced readable labels (for example `Trade in`); submit still uses the raw enum value.

---

## 12. Frontend coding gaps (not invented here)

13/14/15 already align: **Unlink DELETE 204**, pagination envelope, `staffCount` / `dealerLegalName`, assistant `{summary,summaryAvailable,cards}`, customer list `linkedVehicle`. Fields still follow the handbook/14.

Still not invented on the frontend:

1. Production login page copy beyond the email/username/phone + password form already described in §4
2. The `dealer-web` repository itself is not created yet

This document is a file-split basis, not a business implementation.

## 13. December module coordination

Business sequence and roles are in [00](00-Current-Development-Design.md); the complete requirement inventory is [21 section 12](21-Feature-Extensions.md#12-december-2026-design-coverage).

| Feature | Existing UI owner | Development behavior |
|---|---|---|
| DLR-01 through DLR-07 | `AdminPage`, `DealerAttachmentsField`, `api/admin.ts` | Separate entered headcount from Logins; preserve legacy blank registration fields. Save parent before attachments, report partial failure against saved id. Search name/phone without exposing admin notes/files in owner/public views |
| AD-18 | `ComplianceRulesPanel`, compliance-rule client, `AdWorkspace` | Add/edit custom literal phrase rules, distinguish built-in/custom actions, display server field errors. Rule changes stale previous checks; refresh before Ready/export rather than trusting cached Passed state |
| SHOP-06 through SHOP-10 | `ShopPage`, DMS share controls, buyer/vehicle clients | Public vehicle detail, share eligibility and unavailable listing states. Facebook sharer and mobile/desktop Instagram handoff; no automatic-post success claim |
| COMM-01 through COMM-12 | `CommunityPage`, `api/community.ts` | Role-aware composer/moderation, channel/topic selection, reply threads, body-field rejections and ten-second polling. Cancel old channel/topic work and reset cursor when selection changes; cleanup timers on unmount |
| DMS-21 through DMS-23, CRM-17 through CRM-18 | Section 5.5b components | Separate tenant/read models, image cleanup, owner-only reads/export and recoverable uploads |
| CRM-19, CRM-20, DMS-24 through DMS-26 | `CrmPage`, `CustomerViewDialog`, `DmsPage`, `SaleReturnHistory`, `TeamPage`, session `sharedInventoryAccess` | Customer status and read-only view; sale HST preview from `GET /vehicles/sales-tax`; owner/manager-only return with history; per-member shared inventory toggle that the DMS switch reads from the session |
| SHOP-11, DMS-27 through DMS-30 | `ShopPage`, `SalesFunnelPage`, `VehicleViewDialog`, `InvoicePage`, `DmsPage`, session `dealerHstNumber` | Cross-dealership vehicle search; sales report custom range and print; View vehicle sheet print; the sale's fees and discount and the printable invoice, with Payment and Balance due only for the owner and managers |
| DMS-31 through DMS-37, CRM-21, CRM-22 | `DmsPage`, `DealsPage`, `TestDrivePanel`, `CrmPage`, `SharedInventoryView`, `DataTable`, `VehicleViewDialog`, `InvoicePage`, `BillOfSalePage`, `SaleReturnHistory` | Purchase and sell titles and conditions with **Unfit** off both forms; a per-sale tax rate, with the browser previewing HST, total and balance in whole cents so it never differs from the server by a cent; the dealer's own named fee lines, which become invoice lines and are kept with an undone sale; the amount received and the due balance in the Sell pop-up; the Deal page; other dealerships' rows-per-page with no Dealership column; adding a buyer to the CRM from the sale; a buyer shown only once the sale is recorded; and test drives as their own record, so an in-stock car can be driven by one customer after another |

Component tests or source review alone do not establish end-to-end acceptance. Use the API/UI cases in 16 and the private Playwright stack for changed behavior.
