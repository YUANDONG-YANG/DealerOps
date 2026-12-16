# Feature extensions after the v6 baseline

Updated: 2026-12-07. Canonical extension requirements. Implementation, local verification and client acceptance are separate statuses; see the source decisions and section 12.

## Development and verification

Follow [AGENTS.md](../AGENTS.md): changed features include API/UI Playwright coverage, affected builds and focused e2e checks. Acceptance scenarios below define behavior; recorded implementation status does not mean every scenario or client acceptance has passed.

## 0. Source and ground rules

Source: the client notes in `requirements/iteration-1/Dos Car dealership2.docx` and the original proposal text ("lead and customer lifecycle", "garage operations", "Image Studio"). Five items were raised. This document decides each one and gives the design for the ones that go ahead.

Ground rules for every item:

- **Add, do not rewrite.** The active stack is .NET 10 / ASP.NET Core, React 19 + TypeScript + Vite, one MySQL database, and Gateway-only browser traffic. The old Java/Vue wording is historical. The client notes' Firebase **database** stack is not adopted — MySQL stays the only application database — but Firebase **Auth** landed on 2026-10-16 as a third sign-in path; see SCOPE-BASELINE erratum 9.
- Every new table carries `dealer_id` and uses the existing tenant filter (`ITenantOwned`, `TenantGuard.RequireDealerUser()`); another dealership's id is **404**, as for vehicles and customers.
- Every new business write is audited in the same transaction through `AuditService`.
- Active .NET schema changes update `AppDbContext` and the existing idempotent startup schema updates in `Program.cs`. Fresh and existing databases must agree; retired Java Flyway files remain unchanged.
- New external URLs and keys are configuration (existing .NET configuration + `dealer-platform/env.example` + deployment configuration), never literals in code.
- When an item is implemented, the same change updates [14-Backend-API-Contract.md](14-Backend-API-Contract.md), `dealer-platform/openapi.yaml`, [13-Frontend-Engineering.md](13-Frontend-Engineering.md) §2, and [16-Acceptance-and-Test.md](16-Acceptance-and-Test.md).

## 1. Decisions and order

| # | Item | Decision | Phase | Requirement IDs |
|---|---|---|---|---|
| 1 | VIN decode | **Go** — already implemented in the working tree; finish the contract and acceptance | P1 | VIN-01–04 |
| 2 | Lead follow-up | **Go** | P2 | LEAD-01–09 |
| 3 | Reconditioning work orders | **Go** (vehicle-level, no garage billing) | P3 | WO-01–07 |
| 4 | Self sign-up and sign-in | **Go, constrained**: register with a username plus email and/or phone; sign in with any of them plus the password; new accounts start unbound; only the admin grants dealership access. Google sign-in added 2026-10-15 (AUTH-23), superseding the earlier "no social provider" constraint | P4 | AUTH-16–23 |
| 5 | Image Studio | **Go** — photo upload and automatic enhancement in dealer-core; photos stored in MySQL | P5 | IMG-01–05 |

All five items have backend and frontend implementation, database migrations, API contract entries, and Gateway coverage. Scope re-signing remains a course-administration risk, but does not block the user's implementation request. Source compilation and production frontend build pass; manual acceptance remains pending. See [Implementation Delivery Status](../project-plan/Implementation-Delivery-Status.md).

## 2. VIN decode (P1)

### Current state

DealerOps.Core proxies NHTSA vPIC for the DMS make/model options and provides `GET /api/v1/catalog/vin/{vin}` (`VinDecodeResponse`). Core and Gateway allow this single VIN endpoint anonymously. The public landing page and DMS create form use the same React API client and Gateway origin (`frontend/react/src/api/catalog.ts`).

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| VIN-01 | `GET /api/v1/catalog/vin/{vin}` returns `vin, make, model, modelYear, bodyClass, engine, country, manufacturer`; blank vPIC values are `null` | Must |
| VIN-02 | Invalid VIN (not 17 characters, or contains I/O/Q) → **400** `VALIDATION`; vPIC has no make → **404** `NOT_FOUND`; vPIC down → **502** `CATALOG_UNAVAILABLE` | Must |
| VIN-03 | DMS create form: `Decode` fills make, model, year, and body type; the user can still edit them; nothing is saved until `Save`. Body type is stored as an **optional** field (`bodyType`, default `OTHER`) and is a list filter; engine, country, and manufacturer are shown, not stored. The specification's eight **required** fields do not change — see SCOPE-BASELINE erratum 8 | Must |
| VIN-04 | The endpoint is anonymous (landing page demo). It reads no tenant data and writes nothing. Successful decodes are cached in memory | Must |

Open risk: an anonymous endpoint lets anyone use the server as a vPIC proxy. The in-memory cache limits repeat calls; the gateway also limits anonymous callers per IP (NFR-07, [19](19-Gateway-and-AI-Engineering.md) §1.5.1).

### Delivery and acceptance

The contract is recorded in [14-Backend-API-Contract.md](14-Backend-API-Contract.md) §4.6.1, `dealer-platform/openapi.yaml`, and [SCOPE-BASELINE.md](SCOPE-BASELINE.md) errata item 6. Manual acceptance remains: valid VIN `1HGCM82633A004352` fills the form; a VIN with `I` shows the 400 copy; signed-out decode on `/` works; no other `/api/v1/**` path becomes anonymous.

## 3. Lead follow-up (P2)

A lead is one sales opportunity: a customer interested in (optionally) one vehicle, with an owner, a stage, a next follow-up date, and time-ordered notes. There is no public enquiry form (the buyer site stays out of scope); staff enter leads.

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| LEAD-01 | Create a lead for an existing customer, or create the customer (the four required CRM fields) and the lead in one transaction | Must |
| LEAD-02 | A lead may reference one vehicle of the same dealership that is `IN_STOCK` at creation; otherwise **400** `WRONG_DEALER_OR_SOLD` | Must |
| LEAD-03 | Stages `NEW`, `CONTACTED`, `QUALIFIED`, `WON`, `LOST`; while open, any stage may be chosen (usual path `NEW → CONTACTED → QUALIFIED → WON`). `WON` and `LOST` are closed and change only through `POST /api/v1/leads/{id}/reopen` (CR L4: lost always, won only while its vehicle was not sold to the lead's customer); `LOST` requires a reason. One open lead per customer and vehicle, else **409** `LEAD_DUPLICATE` (CR L5) | Must |
| LEAD-04 | Owner is optional and must be an active member of the same dealership; otherwise **400** `VALIDATION` | Must |
| LEAD-05 | List: customer, vehicle of interest, stage, owner, next follow-up; filters stage, owner, overdue; 10 per page (NFR-01) | Must |
| LEAD-06 | Overdue = open stage and `nextFollowUpOn` before today (server date; dealerships have no time zone field) | Should |
| LEAD-07 | Notes are append-only, newest first, with author and time | Must |
| LEAD-08 | Create, stage/owner/date changes, and notes are audited (`LEAD`; `CREATE`, `UPDATE`, `NOTE`); note text is not copied into the audit | Must |
| LEAD-09 | Lead notes and lead data are never sent to AI; the assistant does not read leads in this version | Must |
| CRM-15 | Dealer users can view a tenant-scoped sales funnel report with the count and share of leads in each stage and the won rate | Must |

`WON` does not sell the vehicle. The sale stays the existing DMS sell action, and the customer link stays the existing CRM link.

### Data (logical schema; active definitions in AppDbContext and Program.cs)

The tables are `sales_lead` and `sales_lead_note` because `LEAD` is a reserved word in MySQL 8.

```sql
CREATE TABLE sales_lead (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  dealer_id BIGINT NOT NULL,
  customer_id BIGINT NOT NULL,
  vehicle_id BIGINT NULL,
  owner_username VARCHAR(64) NULL,
  stage VARCHAR(16) NOT NULL,
  next_follow_up_on DATE NULL,
  lost_reason VARCHAR(300) NULL,
  version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_lead_dealer_stage (dealer_id, stage),
  CONSTRAINT fk_lead_dealer FOREIGN KEY (dealer_id) REFERENCES dealer (id),
  CONSTRAINT fk_lead_customer FOREIGN KEY (customer_id) REFERENCES customer (id),
  CONSTRAINT fk_lead_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicle (id)
);

CREATE TABLE sales_lead_note (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  dealer_id BIGINT NOT NULL,
  lead_id BIGINT NOT NULL,
  author_username VARCHAR(64) NOT NULL,
  body VARCHAR(2000) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_lead_note_lead (lead_id),
  CONSTRAINT fk_lead_note_lead FOREIGN KEY (lead_id) REFERENCES sales_lead (id)
);
```

### API (Dealer.User; Admin → 403, as for CRM)

| Method and path | Body / query | Result |
|---|---|---|
| `GET /api/v1/leads` | `q, vehicle, vehicleId, stage, owner, customerId, overdue, sort, page, size` (14 §5.5 owns the shapes) | `PageResponse` of list rows |
| `POST /api/v1/leads` | `customerId` **or** `newCustomer{name,email,phone,homeAddress}`; `vehicleId?, ownerUsername?, nextFollowUpOn?, note?` | 201 lead detail |
| `GET /api/v1/leads/{id}` | — | detail with customer brief, vehicle brief, notes |
| `PATCH /api/v1/leads/{id}` | full editable state: `stage, ownerUsername, nextFollowUpOn, vehicleId, lostReason, version` (null clears a field) | 200; stale `version` → **409** `VERSION_CONFLICT`; changing a final lead → **409** `LEAD_CLOSED` (new code) |
| `POST /api/v1/leads/{id}/notes` | `body` (1–2000) | 201 note; closed leads still accept notes |
| `GET /api/v1/members` | — | 200 array of this dealership's active members, sorted by username; shared by the lead owner select/filter, the work-order assignee select, and the Team page Members tab. The owner or a manager gets the full record `{ username, displayName, source, dealerRole, phone, joinedAt }`; any other member gets the picker fields `{ username, displayName }` only (14 §5.6) |

Lead history is readable with `GET /api/v1/audit?entityType=LEAD&entityId=`.

`GET /api/v1/leads/report/funnel` returns all five lead stages (including zero counts), `totalLeads`, `openLeads`, and `wonRatePercent`. Stage share uses all current dealership leads; won rate uses closed leads only (`WON / (WON + LOST)`), so open leads do not count as losses. The same page shows the vehicle sales summary from `GET /api/v1/vehicles/report/sales`, with a period selector (Today, This week, This month, This year) for that period's sales and a per-salesperson table (14 §4.3b). The lead funnel itself is a current snapshot, not a date-range report.

Backend owner: `backend/dotnet/DealerOps.Core/Lead/LeadService.cs`, using the existing customer service and membership data in `AppDbContext`. Reuse customer validation and preserve the composed transaction.

### UI

- New route `/leads` (`LeadsView`, `roles: ['Dealer.User']`) and menu item **Leads** after CRM. This lifts the old "do not register `/leads`" ban in 13 §2.
- List + right drawer, same pattern as CRM (`DataTable`, `FormDrawer`, `PageState`). Drawer: stage control, owner select (dealership members), follow-up date, notes timeline with an add box, audit at the bottom.
- CRM customer drawer: a small "Leads" list for that customer linking to `/leads?leadId=`.

## 4. Reconditioning work orders (P3)

A work order is one reconditioning task on one in-stock vehicle. It is not a service-garage job: no labour billing, parts, or service customers.

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| WO-01 | Create a work order on an `IN_STOCK` vehicle: task (1–200), optional assignee (active member), optional due date | Must |
| WO-02 | Status `OPEN → IN_PROGRESS → DONE`, or `OPEN → DONE` for a quick job; `OPEN`/`IN_PROGRESS → CANCELLED`. `DONE` and `CANCELLED` are final | Must |
| WO-03 | `DONE` requires a completion note (1–500) and a cost ≥ 0 (CAD) | Must |
| WO-04 | Marking `DONE` adds the cost to the vehicle's `repairCost` in the same transaction, audited as a vehicle `UPDATE` of `repairCost` | Must |
| WO-05 | Selling a vehicle that has an `OPEN` or `IN_PROGRESS` work order → **409** `WORK_ORDERS_OPEN` (new code); work orders on a sold vehicle cannot be created or changed → **409** `SOLD_LOCKED` | Must |
| WO-06 | Create and status changes are audited (`WORK_ORDER`; `CREATE`, `UPDATE`) | Must |
| WO-07 | The DMS list shows an open work-order count per vehicle | Should |

The vehicle keeps its two states (`IN_STOCK`, `SOLD`); no `PREPARING` or `ARCHIVED` state is added.

### Data (logical schema; active definitions in AppDbContext and Program.cs)

```sql
CREATE TABLE work_order (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  dealer_id BIGINT NOT NULL,
  vehicle_id BIGINT NOT NULL,
  task VARCHAR(200) NOT NULL,
  assignee_username VARCHAR(64) NULL,
  status VARCHAR(16) NOT NULL,
  due_on DATE NULL,
  cost DECIMAL(12,2) NULL,
  completion_note VARCHAR(500) NULL,
  completed_on DATE NULL,
  version INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_work_order_vehicle (dealer_id, vehicle_id, status),
  CONSTRAINT fk_work_order_dealer FOREIGN KEY (dealer_id) REFERENCES dealer (id),
  CONSTRAINT fk_work_order_vehicle FOREIGN KEY (vehicle_id) REFERENCES vehicle (id)
);
```

### API (Dealer.User)

| Method and path | Body | Result |
|---|---|---|
| `GET /api/v1/vehicles/{id}/work-orders` | — | list, open first, then newest |
| `POST /api/v1/vehicles/{id}/work-orders` | `task, assigneeUsername?, dueOn?` | 201 |
| `PATCH /api/v1/work-orders/{id}` | full editable state: `status, task, assigneeUsername, dueOn, cost, completionNote, version` (`cost` and `completionNote` read only for `DONE`) | 200; final → **409** `WORK_ORDER_CLOSED` (new code) |

Backend owner: `backend/dotnet/DealerOps.Core/WorkOrder/WorkOrderService.cs`. The `DONE` path calls `VehicleService` to change `repairCost` so the sold lock and the vehicle audit stay in one place; the sell path in `VehicleService` checks open work orders.

### UI

No new route. The DMS vehicle drawer gets a **Work orders** section above the audit: list, `Add work order`, and per-row actions `Start`, `Done` (dialog for note and cost), `Cancel` (second confirmation, as for Sell).

## 5. Self sign-up and sign-in by email, username, or phone (P4)

Users register with a username they choose plus an email and/or phone, and sign in with any of the three and the password. The username is also the stable key for memberships, audit, and the JWT subject. Accounts remain unbound until a Platform.Admin assigns them to a dealership.

**Google sign-in, added 2026-10-15.** The original constraint ruled out every social provider on the grounds that each needs official app registration and review. That holds for sensitive or restricted scopes, but Google's ID-token sign-in uses only the default `openid email profile` scopes, which an unverified app in testing mode serves without review. It also needs no client secret, so it adds no new stored credential. The constraint is therefore lifted for Google only, and `AUTH-19` is superseded by `AUTH-23`. No other provider is built.

Google authenticates an email address and nothing more. It grants no role and no dealership: a Google sign-in for an unknown email creates the same unbound `Dealer.User` that password self-registration creates, so an admin still has to bind it (`AUTH-18`). Tenancy continues to be resolved per request from the membership table, never from the identity provider, which is what keeps the multi-tenant boundary intact.

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| AUTH-16 | `POST /api/v1/auth/register` accepts `username` (3–64 letters, digits, `.`, `_`, `-`, at least one letter), `displayName`, password, and at least one of a valid `email` or phone number (ten digits without `+` are a local North American number stored as `+1` plus the digits; any other number needs its country code). A duplicate username, email, or phone → **409** `USERNAME_TAKEN` / `EMAIL_TAKEN` / `PHONE_TAKEN` (the full name is not unique). Every error names its field in `fieldErrors` with an English message. | Must |
| AUTH-17 | `POST /api/v1/auth/login` accepts `identifier` = email, username, or phone, and the password. Order: `@` → email; else username; else phone | Must |
| AUTH-18 | A new account is active but unbound and can access no dealership data until the admin binds it or the owner of the requested dealership approves its join request (`AUTH-25`) | Must |
| AUTH-19 | ~~No social-provider login buttons, routes, credentials, or integrations are present~~ **Superseded 2026-10-15 by AUTH-23.** Still binding for every provider other than Google | Must |
| AUTH-20 | Admin can create an account with a username and an email and/or phone and bind it; binding an existing account never replaces its credentials | Must |
| AUTH-21 | The platform admin is seeded from `ADMIN_USERNAME` / `ADMIN_PASSWORD`; `ADMIN_EMAIL` / `ADMIN_PHONE` are optional extra sign-in names | Must |
| AUTH-22 | Local registration and first admin-created account are audited (`APP_USER`, `CREATE`, actor = the username) | Should |
| AUTH-23 | `POST /api/v1/auth/google` accepts a Google ID token, verifies it server-side (RS256 against Google's published keys, issuer, audience = the configured client id, expiry, and `email_verified` true), then signs in the account holding that email or creates a new unbound `Dealer.User` for it. The account gets no password, so it can only return through Google. A `Platform.Admin` account is refused and keeps password-only sign-in. An optional `Google:HostedDomain` restricts sign-in to one Google Workspace domain. The button is hidden when no client id is configured. An optional `dealerId` records the join request; an unknown or inactive one → **404** `NOT_FOUND` and nothing is recorded. Audited as `APP_USER` / `CREATE` with `registration = google` | Must |
| AUTH-24 | `POST /api/v1/auth/firebase` accepts a Firebase ID token (SCOPE erratum 9) and signs in the account linked to that Firebase uid, else the account holding that email, else creates an unbound `Dealer.User` (`registration = firebase`). Unverified emails are accepted, but an existing email account is linked to a new uid only when `email_verified` is true (otherwise 409 `EMAIL_TAKEN`). A `Platform.Admin` is refused | Must |
| AUTH-25 | An unbound account may request to join one dealership. The owner of that dealership (AUTH-27) sees the request on `/team` and in the header inbox (`GET /api/v1/dealer/join-requests`) and may approve it (creates the membership as `SALES`, audited `MEMBERSHIP` / `CREATE`) or reject it (SCOPE erratum 10). An account already active at another dealership cannot be approved (**409** `DUP_MEMBER`, one login, one dealership). The request is shown to that dealership only | Must |
| AUTH-26 | Each active membership carries a dealership role, `OWNER`, `MANAGER` or `SALES` (design/15 §2.5). A member who joins through a join request starts as `SALES`. The platform admin sets any of the three on any member (`PUT /api/v1/admin/dealers/{id}/members/{username}/role`), which is how an owner is appointed or replaced; inside the dealership the owner sets a member to `MANAGER` or `SALES` and a manager promotes a sales member to `MANAGER`, never `OWNER` and never themselves (`PUT /api/v1/dealer/members/{username}/role`); all are audited `MEMBERSHIP` / `UPDATE`. Business data access is the same for the three tiers, except the team, audit and payment-ledger rules in AUTH-27 | Must |
| AUTH-28 | Since 2026-11-03 the platform admin binds an account directly only while the dealership has no active owner, and that account becomes its first owner; an empty dealership has nobody to approve a join request, so this bootstrap cannot become one. Otherwise the admin's create-member and bind actions file a join request (AUTH-25) that the owner approves; the response and the Admin page say "Join request sent to the dealership". The admin can edit a pending account's username, email and phone with the registration rules (`PATCH /api/v1/admin/pending-users/{username}`) and soft-delete it (`DELETE /api/v1/admin/pending-users/{username}`, after a confirm dialog) | Must |
| AUTH-27 | A dealership has three tiers, Owner, Manager and Sales (design/15 §2.5; `requirements/iteration-2/CR-Role-Hierarchy-2026-11-03.md`); `admin`, `owner` and `regional manager` all mean the single Owner role, and no cross-dealership regional manager is built. The owner and its managers see `/team` and the inbox; a sales member does not. **Owner only:** the dealership profile (`GET`/`PATCH /api/v1/dealer/profile`), approving or rejecting join requests, setting a manager back to `SALES`, and editing or removing a manager. **Owner or manager:** the member list actions within scope — an owner acts on any member below owner, a manager on sales members only (promote a sales member to `MANAGER`, edit that member's full name and phone with `PATCH /api/v1/dealer/members/{username}`, remove them with `DELETE /api/v1/dealer/members/{username}`) — plus audit data (a record's history `GET /api/v1/audit` and the dealership log `GET /api/v1/dealer/audit`, AUD-17) and reading or correcting a sold vehicle's payment ledger (`GET` and `DELETE …/payments`, PAY-05). Nobody inside the dealership sets `OWNER` or changes their own role; only the platform admin appoints or replaces an owner. A sales member calling any of these → **403**. Sales is a role name only: the sales report still counts every member who sold a vehicle and `sold_by` is not restricted by role | Must |

### Flow and API

| Step | What happens |
|---|---|
| 1 | `/register` collects username, display name, email and/or phone, and a password; frontend and backend validate the formats |
| 2 | dealer-core normalizes email and phone, rejects a duplicate username, email, or phone, hashes the password, and issues the DealerOps JWT |
| 3 | `/login` accepts the email, username, or phone and the password; the server resolves it and returns the same JWT response |
| 4 | Unbound accounts land on `/no-access`; the admin can bind a pending account without changing its sign-in names or password |

Both `POST /api/v1/auth/login` and `POST /api/v1/auth/register` are anonymous through Gateway. No social auth discovery, authorization, or callback routes exist. The Gateway continues to proxy all API routes through its authenticated catch-all; only login, registration, and public VIN decode are anonymous.

The `app_user` table keeps the unique `username` and adds nullable `phone`; unique nullable email and phone constraints prevent duplicate sign-in names. Usernames must contain a letter, so a username can never be mistaken for a phone number. Email is normalized to lowercase; phone formatting separators are removed and an international country code is required. Passwords use BCrypt. The app does not send verification codes or email/SMS: possession verification is not part of this feature.

### UI

- `/login`: one "Email, username or phone number" field + password; no social sign-in buttons.
- `/register`: username, display name, email and/or phone, and password.
- Admin-created staff accounts need an email and/or phone; the seeded platform admin needs only a username.
- `/no-access`: a signed-in user with no dealership, including Google, sees that the account is not provisioned yet, the username, and a way to request one dealership. A member of that dealership approves or rejects it on `/team`. Profile stays closed until that approval; the screen does not link to `/profile`.
- Admin Pending accounts tab: pending accounts show email and phone and can be bound without changing credentials.

## 6. Image Studio (P5)

Vehicle photos with automatic enhancement. The panel opens from the DMS vehicle drawer and, for the selected vehicle, from the Ad compliance page. `ai-manager` and ai-service handle text only, so enhancement is image processing in dealer-core (`java.awt` / `javax.imageio`, no new dependency), not a generative model. The original is always kept.

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| IMG-01 | Upload JPEG or PNG photos to a vehicle: at most 2 MB each (else **400** `VALIDATION`), at most 10 per vehicle (else **400** `VALIDATION`); other types → **415** `UNSUPPORTED_MEDIA_TYPE` | Must |
| IMG-02 | Enhance a photo with a preset: `AUTO` (auto levels / contrast stretch), `BRIGHTEN`, `SHARPEN`. The result is a JPEG at most 1600 px on the long edge; a new enhancement replaces the previous enhanced copy; the original never changes | Must |
| IMG-03 | View the original or the enhanced copy; delete a photo with a second confirmation. Image Studio is reachable from the DMS vehicle drawer and from the Ad compliance page | Must |
| IMG-04 | Upload, enhance, and delete are audited (`VEHICLE_PHOTO`; `CREATE`, `UPDATE`, `DELETE`) | Must |
| IMG-05 | Photos are tenant data: another dealership's vehicle or photo id → **404**. Photos are never sent to AI | Must |

### Data and storage

`V20261008_4__add_vehicle_photos.sql` adds `vehicle_photo` with `original_data` and `enhanced_data` as `MEDIUMBLOB`. Storing bytes in MySQL keeps the single-database rule and needs no new Azure resource; with 2 MB and 10 photos per vehicle the classroom data set stays small. Blob Storage is the upgrade path if volume grows.

### API (Dealer.User)

| Method and path | Result |
|---|---|
| `GET /api/v1/vehicles/{id}/photos` | metadata list, no bytes |
| `POST /api/v1/vehicles/{id}/photos` | multipart field `file`; 201 metadata |
| `GET /api/v1/vehicles/{id}/photos/{photoId}/content?variant=original\|enhanced` | image bytes |
| `POST /api/v1/vehicles/{id}/photos/{photoId}/enhance` | body `{ preset }`; 200 metadata |
| `DELETE /api/v1/vehicles/{id}/photos/{photoId}` | 204 |

The file type is sniffed from the bytes, not the client `Content-Type`. Presets: `AUTO` stretches contrast between the 1st and 99th luminance percentiles, `BRIGHTEN` applies gamma 0.8, `SHARPEN` applies a 3×3 sharpen kernel; output is JPEG quality 0.9 and PNG transparency becomes white. Images above 40 megapixels are refused before decoding (**400** `VALIDATION`). `variant=enhanced` before any enhancement → **404**. Sold vehicles keep their photos (photos are not acquisition fields).

| Config key | Env | Default |
|---|---|---|
| `spring.servlet.multipart.max-file-size` | `PHOTO_MAX_FILE_SIZE` | 2MB |
| `spring.servlet.multipart.max-request-size` | `PHOTO_MAX_REQUEST_SIZE` | 3MB |
| `dealerops.photos.max-per-vehicle` | `PHOTO_MAX_PER_VEHICLE` | 10 |
| `dealerops.photos.max-edge-px` | `PHOTO_MAX_EDGE_PX` | 1600 |

Gateway: the photo paths use their own route `dealer-core-photos` without `CacheRequestBody`, because that filter buffers request bodies as text for logging and is capped at 256 KB ([19-Gateway-and-AI-Engineering.md](19-Gateway-and-AI-Engineering.md)). The browser loads images through the authenticated HTTP client as blobs, because an `<img>` tag cannot send the bearer token.

### UI

An **Image Studio** section in the DMS vehicle drawer, between Work orders and Audit: `Upload photo` (JPEG/PNG and 2 MB checked in the browser first), a large preview with an Original / Enhanced toggle, preset buttons `Auto fix` / `Brighten` / `Sharpen`, `Delete` with a second confirmation, and a thumbnail strip.

## 7. Configurable ad compliance rules

AD-15 is implemented as a platform-admin editor for the existing OMVIC rule catalog. Each rule can be enabled or disabled, changed between `BLOCK` and `REVIEW`, and given a custom finding message. Rule configuration is global and stored in `compliance_rule_override`; dealer users cannot read or modify it. Any saved change increments listing content versions across dealerships, so every prior check becomes stale and must be rerun before Ready or export. The engine retains ownership of the rule logic; this editor only controls how a failed rule is applied and presented.

| Method and path | Result |
|---|---|
| `GET /api/v1/admin/compliance-rules` | Platform-admin catalog with effective settings |
| `PUT /api/v1/admin/compliance-rules/{ruleId}` | Save `enabled`, `severity`, and `message`; unknown rule → 404, invalid severity → 400 |

### 7.1 Iteration 3: dealership registration details, search and admin-defined rules

The client asked for three Admin-level changes on 2026-12-07. The analysis is in [requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md](../requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md). Robin authorized implementation the same day with that document's default answers, which were then ruled final for questions Q1–Q7. API: design/14 §3.1–§3.4b and §3.9.

| ID | Requirement |
|---|---|
| DLR-01 | Dealer number (the OMVIC registration number): required on create, ≤ 20, unique among dealerships that are not deleted, ignoring case (409 `DUP_DEALER_NUMBER`); deleting a dealership frees its number |
| DLR-02 | HST number: required on create; spaces and hyphens removed and letters upper-cased, then nine digits + `RT` + four digits |
| DLR-03 | Mailing address: required on create, ≤ 300, separate from the contact address that the ad check and buyer site use. The form can copy the contact address |
| DLR-04 | Number of staff: optional headcount 0–9999 entered by the admin. The list's **Logins** column keeps showing active memberships |
| DLR-05 | Notes: optional internal notes, ≤ 2000. Audited only as a set/unset flag, so the dealership's own log never shows them |
| DLR-06 | Attachments: PDF, JPEG or PNG, detected from the file content, ≤ 10 MB each, ≤ 10 per dealership; upload, download and delete. Files picked on the create form are uploaded once the dealership exists |
| DLR-07 | The dealership search box (**Dealership name or phone**) matches the legal name, or the phone compared digits only when the query has at least three digits |
| AD-18 | The admin adds, edits, disables and deletes rules that require the ad title and body to contain one of a list of phrases (`MUST_CONTAIN`) or none of them (`MUST_NOT_CONTAIN`), for every ad or one ad type, as BLOCK or REVIEW with the admin's message. Changes make prior checks out of date, like AD-15 |

Common rules:

- DLR-01–DLR-06 are entered and maintained by the platform admin: the admin dealership responses carry them, but the owner's profile, the public dealership list, the ad check and the ad export do not. The audit keeps DLR-01–DLR-04 by value and notes only as a set/unset flag. The dealership's own activity log, which its owner and managers read, shows DLR-01–DLR-04, which are the dealership's own details, and removes the notes flag, including from rows written before the removal existed: the notes (DLR-05) and the attachments (DLR-06) are visible only to the platform admin.
- Dealerships created before these fields existed may be edited while the fields are still blank. Once a registration field is stored, it cannot be cleared.
- Custom rules are stored in `compliance_custom_rule` and evaluated by `ComplianceRuleService.CustomFindings` after the OMVIC engine, which itself does not change. Deleting a custom rule removes its row. Their findings show in the result panel's Rule findings list, not in the disclosure checklist, which maps only built-in codes.
- Playwright: `tests/api/admin-dealer-profile.spec.ts` and `tests/ui/admin-dealers.spec.ts` (DLR), and `tests/api/compliance-custom-rules.platform.spec.ts` and `tests/ui/admin-rules.platform.spec.ts` (AD-18). The `.platform.spec.ts` files run in the `platform` project after the parallel specs, because a rule change makes every check out of date.

## 8. Manual acceptance

The full, current steps are [16-Acceptance-and-Test.md](16-Acceptance-and-Test.md) §5a (EXT-01–EXT-10); this table is the summary.

| Case | Steps | Expected |
|---|---|---|
| EXT-01 VIN | Signed out on `/`, decode `1HGCM82633A004352`; then on `/dms` Add vehicle, decode the same VIN | Facts shown; form gets make/model/year; nothing saved before `Save` |
| EXT-02 Lead | Staff A creates a lead with a new customer and an in-stock vehicle, adds a note, sets `QUALIFIED`, then `LOST` with a reason | Customer appears in CRM; notes newest first; further stage change → `LEAD_CLOSED`; audit rows present |
| EXT-03 Lead isolation | Staff B (other dealership) opens Staff A's lead id | 404 |
| EXT-04 Work order | On an in-stock vehicle, add a work order, start it, try to sell the vehicle, then mark it done with cost 150 | Sell → `WORK_ORDERS_OPEN`; after done, `repairCost` increased by 150 with a vehicle audit row |
| EXT-05 Sign-up | Register with username, name, email and phone, and password; sign in three times, with the email, the username, and the phone | All three sign in and land on `/no-access`; no business API works (403); duplicate username/email/phone → `USERNAME_TAKEN` / `EMAIL_TAKEN` / `PHONE_TAKEN` (the full name is not unique) |
| EXT-06 Binding | Admin binds the registered user from Pending accounts without a password | User signs in with the original password (by email, username, or phone) and lands on `/dms` |
| EXT-07 Sign-in name rules | Register with neither email nor phone, a digits-only username, a malformed email or phone, and a duplicate username; sign in with a phone written with spaces and dashes | Missing contact, digits-only username, malformed values → 400; duplicate → 409; the formatted phone signs in |
| EXT-08 Photo upload | Staff A uploads a 1 MB JPEG and a PNG to an in-stock vehicle, then a 3 MB file, then a text file renamed `.jpg`, then an 11th photo | First two appear; 3 MB → "Photo must be 2 MB or smaller."; fake JPEG → 415; 11th → 400 |
| EXT-09 Photo enhance | Select the JPEG, `Auto fix`, toggle Original / Enhanced, then `Sharpen` | Enhanced differs; original unchanged; `Sharpen` replaces the enhanced copy |
| EXT-10 Photo isolation | Staff B requests Staff A's photo content through the gateway; Staff A deletes a photo | B → 404; after delete the thumbnail disappears and its content → 404 |

## 9. Delivery extensions (2026-10-21)

The user asked for every feasible item from the earlier out-of-scope list: buyer site, real marketplace publishing, payments, contracts, OCR, extra vehicle fields, queues, a second database, a KPI home page, lead stage history, workshop settlement, and a dedicated disclaimer page. Each was decided as follows.

| Item | Decision | Requirement IDs |
|---|---|---|
| Mileage, exterior colour, fuel type, stock number, list price | **Go** — optional vehicle fields; the specification's eight required fields do not change | DMS-18 |
| Payments | **Go, as a ledger** — record payments already taken at the dealership against a sold vehicle; no card processing. A sales member only records; the owner or a manager reads and corrects the ledger | PAY-01–05 |
| Contracts | **Go, as a template** — printable bill of sale from the DMS, CRM, and payment records | SALE-01 |
| KPI home page | **Go** — `/dashboard`; `/dms` stays the post-login page | DASH-01 |
| Lead stage history | **Go** — monthly stage entries from the lead audit trail on the sales report | CRM-16 |
| Workshop settlement | **Go** — work-order cost report by month and assignee | WO-08 |
| Dedicated disclaimer page | **Go** — public `/disclaimer` | AD-14 |
| Buyer site | **Go** — public inventory of ready, passed ads and an inquiry form that files a lead | SHOP-01–05 |
| Social sharing of a listed vehicle (client review 2026-12-02) | **Go, as a demo for client review** — Facebook share link, Instagram through the device share sheet or copy and download; see §10 | SHOP-06–10 |
| Dealer community (client review 2026-12-02) | **Go, as a demo for client review** — Option A forum with channels, polled every 10 seconds; see §10 | COMM-01–12 |
| Real marketplace publishing | **No.** Kijiji and AutoTrader.ca need a partner agreement, a dealer account, and API or feed credentials, which this project does not have. AD-16 keeps the labelled browser simulation; the buyer site is the real publication channel | — |
| Real payment processing | **No.** Charging cards needs a merchant account and a PCI-scoped processor. PAY-01–05 record payments only | — |
| OCR | **No.** The configured AI model reads text only, and no requirement says which document to read (registration, bill of sale, odometer photo). VIN entry already has the vPIC decode | — |
| Message queue, second database | **No.** No requirement needs asynchronous work or a separate store; both would add infrastructure and failure modes to a single-database design (SCOPE-BASELINE: sync REST + one MySQL database) | — |
| Finance-grade audit | **Go** — the user ruled that every platform operation is audited (sign-ins, creates, updates, deletes, ad checks and exports, rule overrides) with the replaced values kept as history versions, an admin platform log on `/admin`, an owner-and-manager dealership log on `/team`, and every record list newest first; sales members see no audit data (AUD-17) | AUD-10–17 (requirements/iteration-1/DealerOps-Requirements.md §7; API design/14 §9; storage design/15 §8.8) |

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| DMS-18 | A vehicle has optional `mileageKm` (0–2,000,000), `exteriorColor` (≤ 40), `fuelType` (`GASOLINE`, `DIESEL`, `HYBRID`, `PLUGIN_HYBRID`, `ELECTRIC`, `OTHER`), `stockNumber` (≤ 20, unique among the dealership's active vehicles, else **400** `VALIDATION` on `stockNumber`), and `listPrice` (≥ 0, two decimals). Patch replaces them (null clears). They are audited like other vehicle fields, locked on a sold vehicle (**409** `SOLD_LOCKED`), and the list search `q` also matches the stock number. The DMS list shows Stock # and List price | Must |
| DMS-19 | Client review 2026-11-09 (requirements/iteration-3). Choosing source `OTHER` on the add or edit form shows a required **Other source** box (trimmed, then ≤ 100) for the user's own category-style source name, with the names already used offered as suggestions that do not restrict input; any other source stores none (`sourceOther` null). Omitted, null, empty and blank count as missing; PATCH replaces the field, so a named `OTHER` vehicle must resend it. An `OTHER` vehicle saved before DMS-19 without one may stay blank while it stays `OTHER` (shown as `Other`, included in **All other**); once a value is saved it cannot be cleared while the source stays `OTHER` (design/14 §4.1). The DMS list gets a **Source** filter; choosing `Other` shows a second dropdown of the dealership's own custom source names (`GET /api/v1/vehicles/source-other-options`, case-insensitive with the latest-created spelling, in-stock and sold, not deleted, independent of Status) with **All other** first; changing the Source filter returns to page 1, and the options reload after a save or delete. The Source column reads `Other: <name>`. Audited, and locked on a sold vehicle (**409** `SOLD_LOCKED`) | Must |
| DMS-20 | Client review 2026-11-09, decided by Robin 2026-11-10 (requirements/iteration-3). Every vehicle, for any source, has optional `acquiredFromName` (the person or business it was acquired from, ≤ 120) and `acquiredFromAddress` (≤ 255), trimmed first and length-checked after trimming (else **400** `VALIDATION` on the field); blank is stored as null. Patch replaces them (omitted, null or blank clears). Once a Source is selected, the add and edit forms show the optional **Acquired from** and **Acquired from address** boxes. Audited on create and patch, and locked on a sold vehicle (**409** `SOLD_LOCKED`). `sourceOther` (DMS-19) stays the category-style name for `OTHER` | Must |
| PAY-01 | `POST /api/v1/vehicles/{id}/payments` records `amount` (> 0, two decimals), `method` (`CASH`, `DEBIT`, `CREDIT_CARD`, `CHEQUE`, `BANK_TRANSFER`, `FINANCING`, `OTHER`), `paidOn`, and an optional `note` (≤ 200) on a sold vehicle. An in-stock vehicle → **400** `VALIDATION` | Must |
| PAY-02 | The paid total cannot exceed the sold price, and `paidOn` must be between the sold date and today; each violation → **400** `VALIDATION` with the field | Must |
| PAY-03 | `GET` returns `soldPrice`, `paidTotal`, `balanceDue`, and the payments newest first; `DELETE …/payments/{paymentId}` removes a mistaken payment from the ledger by soft-deleting it (row kept; design/15 §8.6) | Must |
| PAY-04 | Adding and removing a payment write a `VEHICLE` / `UPDATE` audit row (`paymentAdded` or `paymentRemoved`, `paidOn`), so the vehicle history shows them | Must |
| PAY-05 | Staff may only record a payment: `POST` returns **201** with just the recorded `PaymentItem` (`id, amount, method, paidOn, note, recordedBy, createdAt`), while the owner and a manager get the updated ledger as before. The ledger `GET` and the payment `DELETE` need team access, so the owner or a manager reads and corrects the ledger (a sales member → **403** `FORBIDDEN`). The sales UI shows a record-payment form without the ledger or remove actions and never calls the forbidden routes | Must |
| SALE-01 | A sold vehicle's drawer links to `/dms/{id}/bill-of-sale`: dealer, linked buyer, vehicle (VIN, condition, odometer, colour), sale price, payments, balance due, signature lines, and a notice that it is a template, not a reviewed contract. Printing hides the app chrome | Must |
| DASH-01 | `/dashboard` (Dealer.User) shows in-stock count and invested cost, outstanding work orders, settled workshop cost, sales this month, total sales, gross profit, average days to sell, open pipeline, overdue follow-ups, and win rate, from the existing report endpoints | Must |
| CRM-16 | The funnel report adds `months`: for each of the twelve most recent months with a lead create or stage change, how many leads entered each stage. Source: `LEAD` audit rows carrying `stage` | Must |
| WO-08 | `GET /api/v1/work-orders/report/settlement` returns open, in-progress, and done counts, the settled cost of done work orders, cost by completion month, and per assignee (outstanding, done, settled cost). Cancelled work orders are not counted | Must |
| AD-14 | Public `/disclaimer` explains the limits of the ad check, the AI review, simulated publishing, the bill of sale template, the payment ledger, buyer-site listings, and VIN data. The ad result panel, the buyer site, the landing page, and the bill of sale link to it | Must |
| SHOP-01 | Public `/shop` lists active dealerships as cards showing each dealership's logo and its in-stock and sold vehicle counts; `/shop/{slug}` (the slug derived from the legal name, design/14 §4.6.2) shows the dealership's contact details and every vehicle that is in stock, not deleted, and whose ad is `READY` with a passed check for the current content version | Must |
| SHOP-02 | `GET /api/v1/public/dealers/{dealer}/inventory` is anonymous; `dealer` is the slug or, for older links, the numeric id, and the response carries the slug. A vehicle exposes year, make, model, body type, condition, mileage, colour, fuel type, the ad title and body, and whether it has a photo. No VIN, cost, list price, or customer data | Must |
| SHOP-03 | `GET …/vehicles/{vehicleId}/photo` returns the vehicle's first photo (enhanced copy when present), only while the vehicle is listed; otherwise **404** | Must |
| SHOP-04 | `POST …/inquiries` takes `vehicleId`, `contact` (the four CRM customer fields and their rules), and `message` (1–1000). It reuses the most recently updated active customer of that dealership whose phone **and** name both match — the phone compared digits only, so `(403) 555-0123` and `4035550123` are one number, and the name trimmed and compared case-insensitively — otherwise it creates one. Phone alone is never enough, because people who share a household phone keep separate profiles, and the email is never part of the match: a different or newly typed address neither prevents the match nor overwrites the stored one (14 §12a). When that customer already has an open lead on the vehicle, the message is added to that lead as a note and no lead is created (CR-051); otherwise it creates a `NEW` lead on the vehicle due today with the message as the first note. Only a created lead notifies the dealership. Every member of the dealership, sales members included, sees the inquiry in the header inbox with an **Open lead** link until someone gives the lead an owner or moves it out of `NEW` (notification `BUYER_INQUIRY`, resolved `TAKEN`). Rows are written by actor `buyer-site`; the audit records the contact values (AUD-04). An unlisted vehicle → **404** | Must |
| SHOP-05 | The Gateway lets `GET`/`POST /api/v1/public/**` through without a token; inquiries have their own per-IP limit (`dealerops:rateLimits:inquiryPerMinute`, default 5) | Must |
| SHOP-06 | Client review 2026-12-02, built as a demo (requirements/iteration-3). A public vehicle page `/shop/{slug}/vehicles/{vehicleId}` shows one listed vehicle: its year, make and model, its photo, the SHOP-02 fields, the dealership contact card, the SHOP-04 inquiry form for that vehicle, and a link back to `/shop/{slug}`. A vehicle that is not listed shows `This vehicle is no longer listed.` with the same link. The page is a single-page-app route, so the browser always receives HTTP 200 for it and the message is the user-facing "not found"; the HTTP **404** for an unlisted vehicle comes from the APIs behind it: the SHOP-07 share link, the SHOP-03 photo and the SHOP-04 inquiry. A crawler that follows a shared link therefore reads the 404 from SHOP-07, never the SPA page. Each card on `/shop/{slug}` links to its vehicle page (**View details**). The page reads the SHOP-02 inventory, so it shows no VIN, cost, list price or customer data | Must |
| SHOP-07 | `GET /api/v1/public/dealers/{dealerId}/vehicles/{vehicleId}/share` is anonymous and returns a small server-rendered HTML page with `og:title`, `og:description` (the ad title), `og:image` (the SHOP-03 photo, left out without a photo), `og:url`, `twitter:card` and a canonical link to the SHOP-06 page, then moves a browser on to that page; crawlers run no script and read the tags. Every value is HTML-encoded. Unknown or inactive dealership, or a vehicle that is not listed → **404**. The absolute links come from Core configuration `Share:WebOrigin` and `Share:GatewayOrigin` (design/15 §8.4) | Must |
| SHOP-08 | The DMS list shows a **Share** action only on a vehicle the buyer site lists: every vehicle response carries `listedOnBuyerSite` (SHOP-01 rule) and the row hides Share when it is false, including every sold vehicle and every vehicle of an inactive dealership, which has no buyer site. `GET /api/v1/vehicles/{id}/share` builds the share content (title, caption, page link, share link, photo link) only for a vehicle the buyer site lists (SHOP-01 rule); otherwise it answers **409** `NOT_PASSED` with `Only a vehicle listed on the buyer site can be shared. Mark its ad Ready with a passed check first.`, which the dialog shows if the vehicle stops being listed while the page is open. Sharing therefore cannot bypass the OMVIC check. No list price, VIN, cost or customer data appears in the shared content | Must |
| SHOP-09 | The share dialog offers **Share to Facebook** (opens the Facebook sharer link with the SHOP-07 link), **Share to Instagram**, **Copy link** (the SHOP-06 page) and **Download photo**. Instagram has no web share link: on a device whose browser can share files (phones) the Web Share API passes the photo and caption to the system share sheet; elsewhere (desktops) the caption is copied and the photo downloaded, and the dialog tells the user to post them in Instagram. The caption is the passed ad title, the vehicle and dealership names, and the public page link | Must |
| SHOP-10 | Each share action first calls `POST /api/v1/vehicles/{id}/share` with the channel (`FACEBOOK`, `INSTAGRAM`, `COPY_LINK`, `DOWNLOAD_PHOTO`), which writes a `VEHICLE` / `SHARE` audit row with the vehicle id, dealership id, actor and `{ channel }`. No buyer data is involved | Should |

### Data

`vehicle` gains `mileage_km INT NULL`, `exterior_color VARCHAR(40) NULL`, `fuel_type VARCHAR(16) NULL`, `stock_number VARCHAR(20) NULL`, `list_price DECIMAL(12,2) NULL`, (DMS-19, 2026-11-09) `source_other VARCHAR(100) NULL`, and (DMS-20, 2026-11-10) `acquired_from_name VARCHAR(120) NULL` and `acquired_from_address VARCHAR(255) NULL`. New table `vehicle_payment (id, dealer_id, vehicle_id, amount DECIMAL(12,2), method VARCHAR(16), paid_on DATE, note VARCHAR(200) NULL, recorded_by VARCHAR(64), created_at)` with `idx_vehicle_payment_vehicle (dealer_id, vehicle_id)` and foreign keys to `dealer` and `vehicle`. Core adds both at start-up with the idempotent schema patches in `Program.cs`.

### Acceptance

| Case | Steps | Expected |
|---|---|---|
| EXT-11 Listing details | Add a vehicle with stock number, mileage, colour, fuel type, and list price; add a second with the same stock number; search by the stock number | Values saved and audited; duplicate → "Stock number is already used by another vehicle."; search finds one |
| EXT-12 Payments | Sell the vehicle for 21,000; pay 25,000; pay 6,000 and 15,000; remove one; open the bill of sale and print | 25,000 → "Amount is more than the balance due."; balance 15,000 → 0 → 15,000; audit rows; bill of sale shows the payments and prints without the app chrome |
| EXT-13 Reports | Finish a work order with cost 120.50; open the sales report and the dashboard | Workshop settlement shows 120.50 by month and assignee; stage history shows this month's lead entries; dashboard KPIs match the reports |
| EXT-14 Buyer site | Pass and mark ready an ad; open `/shop/{slug}` signed out; send an empty inquiry, then a complete one | The vehicle is listed without VIN or cost; empty form → field errors; complete form → a `NEW` lead with the message as its note |
| EXT-15 Buyer-site limits | Sell the listed vehicle or edit its ad; request its photo; send an inquiry for it | It leaves the inventory; photo and inquiry → 404 |
| EXT-16 Owner, manager and sales | Admin binds the first account to an empty dealership and then binds a second one; a registered account requests to join and the owner approves it; the owner promotes one member to manager and edits the profile; the manager calls the profile and join-request routes, then promotes and edits a sales member and tries the other manager and the owner; the owner demotes the manager and removes a sales member | The first bind is `OWNER` (201); the second files a join request (202); the approved account joins as `SALES`; the owner and the manager see Team, a sales member → 403 and `/team` redirects to `/dms`; the manager on the profile and join-request routes → 403, and on a `MANAGER` or the `OWNER` target → 403; the profile change shows in the header; after the demotion Team disappears for that member |
| EXT-17 Audit logs | A sales member edits a vehicle's price and an ad, runs a check and exports; the owner opens the Team audit log and filters by `VEHICLE`; the admin opens the Admin audit tab and filters by dealership; a sales member and the admin call each other's log URL | Rows newest first; the price row shows old → new; `LISTING` rows for the update, `CHECK` and `EXPORT`; each row shows the source IP, and the admin log also shows the dealership; a sales member on `/api/v1/dealer/audit` and a dealer user on `/api/v1/admin/audit` → 403 |
| EXT-18 Sign-in audit | Sign in with the right password, with a wrong password, and with an unknown identifier; the admin filters the audit log by `APP_USER` | `LOGIN`, then `LOGIN_FAILED` with the reason under the account's username, then `LOGIN_FAILED` by `anonymous` with entity id 0; the typed unknown identifier appears nowhere |
| EXT-19 Sales restrictions | On a sold vehicle, a sales member records a payment, then calls the ledger `GET`, the payment `DELETE` and `GET /api/v1/audit` for the vehicle, and opens the vehicle drawer; the owner opens the same vehicle | The sales `POST` → 201 with only the payment item; ledger, delete and record history → 403; the sales drawer shows the record-payment form but no ledger, remove action or history, with no 403 in the console; the owner sees the new payment in the ledger, can remove it, and sees the vehicle history |

## 10. Social share and dealer community (client review 2026-12-02)

The client asked for a share button on each inventory vehicle (Facebook and Instagram) and for a community where managers and salespeople of all dealerships share information. The analysis and the open client questions are in `requirements/iteration-3/CR-Community-and-Social-Share-2026-12-02.md`. Both are built as a demo for client review on 2026-12-02; this section is the canonical requirement. The client's answers may change the scope. SHOP-06–SHOP-10 are in the §9 requirement table; API contract: [14](14-Backend-API-Contract.md) §4.9 and §12a (share) and §12b (community); tenancy and gateway: [15](15-Data-Auth-and-Gateway.md) §2.6 and §8.4.

### Decisions

| Topic | Decision |
|---|---|
| Price in shared content | **No list price.** Shared content follows SHOP-02: no price, VIN, cost or customer data. The client may ask for the price later (CR Q6) |
| Which vehicles can be shared | Only a vehicle the buyer site lists (SHOP-01 rule), because a social post is an advertisement and must pass the same OMVIC gate |
| Facebook | The public sharer link `https://www.facebook.com/sharer/sharer.php?u=<SHOP-07 link>`; Facebook reads the SHOP-07 Open Graph tags for the preview. No Meta app or token |
| Instagram | Instagram accepts no post from a web link. Phones use the Web Share API with the photo and caption; desktops copy the caption and download the photo for the user to post |
| Automatic posting as the dealership's page | **Not built.** It needs a Meta app with app review and each dealership's Facebook page or Instagram Business authorisation, which the team does not control; the same reasoning as AD-16 for marketplace publishing |
| Community scope | One platform-wide community, not per dealership. It belongs to no dealership and holds no dealership business data (design/15 §2.6) |
| Community moderation | The platform admin moderates: creates channels and deletes any message. The admin reads but does not post |
| Delivery option | Option A: a **polling forum, not realtime chat**. Channels hold one stream of messages that the page refreshes every 10 seconds, so a new message can take up to 10 seconds to appear for others. No realtime connection (SignalR or WebSocket), no typing or online indicators, no unread counts. Present it to the client this way |
| Content | Text only, 1–2000 characters; no attachments |
| Channel topics (COMM-10) | `General` is free text. `Market talk` and `Tips and tools` each have a fixed topic list, and every post there names one topic, so the three channels differ in what they hold. The topic lists are fixed in Core; a channel the admin creates is free text. Topics never carry customer, vehicle or trade data |
| Community terms | Shown as a `Community rules:` note on the page; no acceptance is recorded |
| Replies (COMM-11) | A forum-style thread under each top-level message, requested by Robin on 2026-12-02: a member replies to any message, the top-level one or a reply. Every reply sits in the top-level message's thread, one indent deep, and a reply to a reply names whom it answers, so threads never nest deeper |
| Later scope (not built) | Message edit (COMM-05), report to moderators (COMM-06), member suspension (COMM-05) and recorded terms acceptance (COMM-08). They wait for the client's answers to CR Q1 and Q4 |

### Requirements (dealer community)

| ID | Requirement | Priority |
|---|---|---|
| COMM-01 | Owners, Managers and Sales members of any active dealership open `/community` from the side menu and read and post. The platform admin opens it to read and moderate but cannot post (**403** `Only dealership members can post in the community.`). A signed-in account with no dealership → **403** | Must |
| COMM-02 | The community has channels. The starter channels `General`, `Market talk` and `Tips and tools` exist on every database; the platform admin creates more (name 1–60, unique ignoring case; description ≤ 200). A member reads every channel and posts in it. The first channel is selected by default | Must |
| COMM-03 | Every message shows the author's display name, the username when it differs from the display name, the dealership name and dealership role as at posting time, and the local posting time. The dealership's current logo is shown before its name when the dealership is active and has one | Must |
| COMM-04 | A message is text only, 1–2000 characters after trimming; line breaks are kept; no attachments. The page loads the latest 100 messages of a channel and polls every 10 seconds for newer ones | Must |
| COMM-05 | The author may delete their own message and the platform admin may delete any message; the message is soft-deleted (row kept) and no longer returned. Message edit and member suspension are **later scope, not built** | Must (delete only) |
| COMM-06 | Reporting a message to moderators is **later scope, not built** (awaiting the client's answer to CR Q4) | Later |
| COMM-07 | Each write (channel create, message post, message delete) writes an audit row: `COMMUNITY_CHANNEL` / `CREATE` with `{ name }` and no dealership; `COMMUNITY_MESSAGE` / `CREATE` with `{ channelId }` and the author's dealership; `COMMUNITY_MESSAGE` / `DELETE` with `{ channelId, moderator }` and the message's dealership. Message text is never written to the audit or the logs | Must |
| COMM-08 | The community rules are shown on the page: `Community rules: Share know-how, not customers. Do not post customer personal information, and do not discuss prices or terms with other dealerships.` Recording an acceptance of the terms is **later scope, not built** | Must (rules note only) |
| COMM-09 | Community records belong to no dealership and carry no tenant filter; no community endpoint returns vehicle, customer, lead or price data of any dealership. The dealership name and role on a message are a snapshot of the author, as in the audit log | Must |
| COMM-10 | Channel topics. `Market talk` has the topics `Auction`, `Wholesale`, `Retail trend`; `Tips and tools` has `Reconditioning`, `Photography`, `Advertising`, `Sales tool`; `General` and every admin-created channel have none. In a channel with topics a post must choose one (**400** `Choose a topic.` on `fieldErrors.topic`); a topic the channel does not list, or any topic in a free-text channel → **400** `Choose one of this channel's topics.` Each message shows its topic. The page offers a **Topic filter** (`All topics` plus the channel's topics) that lists only that topic's messages, polling included; choosing a filter also preselects it as the new post's topic | Must |
| COMM-11 | Replies. A dealer user chooses **Reply** on any message, top-level or a reply, and posts a reply. Every reply joins the thread of its top-level message: replies are listed under that message, oldest first, indented one level, with the same author line as a message (COMM-03) and no topic tag; a reply to a reply also shows `↪ Reply to <display name>` of the answered reply's author as at posting time. A reply takes its thread's topic, so the topic filter keeps a message with its replies. The answered message must be listed in the same channel: not deleted, and for a reply, its top-level message not deleted either (**400** `The message you are replying to is no longer in this channel.` on `fieldErrors.parentId`). The admin does not reply. The author or the admin deletes a reply like a message (COMM-05); deleting a message also hides its replies (their rows are kept). The list holds the latest 100 top-level messages with all their replies, and polling picks up new messages and new replies. The reply's audit row is `COMMUNITY_MESSAGE` / `CREATE` with `{ channelId, topic?, parentId, replyToId? }` (`parentId` is the thread's top-level message, `replyToId` the answered reply) | Must |
| COMM-12 | AI rules check, requested by Robin on 2026-12-02. Before a message or reply is stored, Core sends its text to the AI service (`POST /internal/v1/community-check`), which judges it against the COMM-08 rules. A message that posts customer personal information is rejected with **400** `This message breaks the community rules: do not post customer personal information.`, one that discusses prices or terms with **400** `This message breaks the community rules: do not discuss prices or terms with other dealerships.`, and a block naming no known rule with `This message breaks the community rules.`; all on `fieldErrors.body`, shown under the message or reply box, and nothing is stored or audited. General know-how, market observations without a dealership's prices or terms, and casual text are allowed; when unsure the AI allows. When the AI check is unavailable the message is posted unchecked and left to moderation (COMM-05), so an AI outage never stops the community. The rejection is logged with the rule, never the text | Must |

### Data

New tables `community_channel (id, name VARCHAR(60) unique, description VARCHAR(200) NULL, topics VARCHAR(255) NULL, created_by VARCHAR(64), created_at)` and `community_message (id, channel_id, author_username VARCHAR(64), author_display_name VARCHAR(120), dealer_id, dealer_name VARCHAR(255), dealer_role VARCHAR(16), topic VARCHAR(40) NULL, parent_id NULL, reply_to_id NULL, reply_to_name VARCHAR(120) NULL, body VARCHAR(2000), created_at, deleted_at NULL, deleted_by VARCHAR(64) NULL)` with `idx_community_message_channel (channel_id, id)`, `idx_community_message_parent (parent_id)`, a foreign key to the channel and a foreign key from `parent_id` to the message (COMM-11). Core creates both at start-up, adds the two topic columns and the three reply columns to older tables, inserts the starter channels with `INSERT IGNORE`, and sets the COMM-10 topic lists (`|`-separated) on the two system starter channels on every start. The share feature adds no table; its audit rows use the new action `SHARE`.

### Acceptance

| Case | Steps | Expected |
|---|---|---|
| EXT-20 Share a listed vehicle | Pass and mark ready an ad with a photo; in the DMS choose **Share** on that vehicle; use each channel; open the share link signed out | The dialog shows the photo, the caption without a price and the page link; Facebook opens the sharer; Instagram on a desktop copies the caption and downloads the photo; each channel writes a `VEHICLE` / `SHARE` audit row; the share link carries the Open Graph tags and moves the browser to `/shop/{slug}/vehicles/{id}` |
| EXT-21 Share an unlisted vehicle | Open the DMS row of an in-stock vehicle whose ad is not Ready; call `GET /api/v1/vehicles/{id}/share`; request its public share link and open `/shop/{slug}/vehicles/{id}` | The row has no **Share** action; the API → 409 `NOT_PASSED`; the share link → 404; the page shows `This vehicle is no longer listed.` |
| EXT-22 Community | A sales member of dealership A posts in `General`; a manager of dealership B opens the same channel within 10 seconds; B replies to A's message and A replies to B's reply; B tries to delete A's message; A deletes it; the admin creates a channel, tries to post, and deletes a message | B sees A's message with A's dealership logo, name and role; both replies sit in A's thread, A's showing `↪ Reply to` B; B's delete → 403; A's delete removes the message and its replies; the admin creates the channel, the post → 403, the delete → 204; audit rows for each write without message text |

## 11. Shared inventory and customer files (client review 2026-12-07)

Source: `requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` (requests, Robin's §2 decisions and the INV/CUS acceptance cases).

### Requirements (inventory)

| ID | Requirement | Priority |
|---|---|---|
| DMS-21 | **Shared inventory.** An Owner or Manager switches the DMS page between **My inventory** and **Other dealerships** (tab bar under the page header; hidden for Sales). The second view lists the in-stock and sold, non-deleted vehicles of every other active dealership, never the caller's own, read only: columns Year Make Model (with the DMS-23 photo), **Dealership**, VIN, Stock #, Body, Condition, Mileage, List price, Date added, Date sold, Status; a dealership filter (other active dealerships from the public directory), the search box (VIN, stock #, make, model), the status filter (In stock / Sold), sort and paging of 10. **View** (DMS-22) is the only row action; there is no add, edit, sell, delete, share, ad or photo action. API `GET /api/v1/vehicles/shared?q&status&dealerId&sort&page&size` and `GET /api/v1/vehicles/shared/{id}` return `SharedVehicleResponse`: the vehicle's descriptive fields, list price, sold date and status, the dealership's id, name and contact card, and `coverPhotoId`; the keys `purchaseCost`, `repairCost`, `source`, `sourceOther`, `acquiredFromName`, `acquiredFromAddress`, `soldPrice`, `soldToName` and `soldBy` are never present. A Sales member → **403** `Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.`; the platform admin → **403**; an Owner or Manager of an inactive dealership → **403** with the same message; the caller's own, a deleted, or an inactive dealership's vehicle on the shared detail → **404**. The own-inventory endpoints still answer **404** for another dealership's vehicle. Reads are logged at Debug with the caller's dealership id and username and are not audited | Must |
| DMS-22 | **Vehicle view.** Every row, in My inventory and in Other dealerships, has a **View** action that opens a read-only pop-up (`role="dialog"`, `aria-modal`, labelled by its `{modelYear} {make} {model}` title, focus moved into it) with the vehicle's details and its photo gallery: the first photo large, clickable thumbnails to switch when there are two or more, a `No photos` placeholder when there are none. The caller's own vehicle loads `GET /api/v1/vehicles/{id}` and shows every field, including source, acquired-from name and address, purchase and repair cost, sold price, sold by and sold to; another dealership's vehicle loads `GET /api/v1/vehicles/shared/{id}` and shows only the DMS-21 fields with the dealership's name, phone, e-mail and address. Photos come from the own photo routes or from `GET /api/v1/vehicles/shared/{id}/photos` and `GET /api/v1/vehicles/shared/{id}/photos/{photoId}/content`, which have the DMS-21 Owner/Manager guard and 404 rules (a photo of another vehicle or a deleted photo → 404 as well) and return the photo metadata without the uploader's username. The browser reads each image as a blob and revokes its object URL when the pop-up closes or shows another vehicle. The pop-up closes with **Close**, the overlay or Escape | Must |
| DMS-23 | **Row photo.** Each inventory row, in My inventory and in Other dealerships, shows the vehicle's first photo (gallery order, oldest first) as a small fixed-size thumbnail beside year, make and model, with the year, make and model as its alternative text, or a neutral placeholder when the vehicle has no photo or the image cannot be loaded. The own and shared vehicle responses carry `coverPhotoId` (null without photos; deleted photos never count), computed for a whole page in one query; the browser reads the image as a blob through the own or shared photo content route | Should |

### Requirements (customers)

| ID | Requirement | Priority |
|---|---|---|
| CRM-17 | **Customer export.** The dealership Owner sees **Export CSV** on the CRM page; it calls `GET /api/v1/customers/export` and saves `customers-<yyyy-MM-dd>.csv`: UTF-8 with a byte order mark, RFC 4180 quoting, one row per active (not deleted) customer of the dealership, newest first, with the columns `Name`, `Phone`, `Email`, `Address`, `Notes`, `Linked vehicles` (active links only, `2019 Ram 1500 (VIN)` joined by `; `) and `Created` (`yyyy-MM-dd`). A cell starting with `=`, `+`, `-` or `@` is prefixed with `'` so a spreadsheet shows it as text instead of running it. Manager and Sales members do not see the button, and the API answers them **403** `Only the dealership owner can do this.`; the platform admin also gets **403**. Each export writes one `CUSTOMER` / `EXPORT` audit row with entity id `0` and `{ count }`, never a personal value. CSV opens in Excel and needs no new dependency | Must |
| CRM-18 | **Customer ID documents.** The customer form on the CRM page has an **ID documents** field on create and edit. Files picked on create are listed as waiting and upload one by one after the customer is saved; the page then says `Customer added. 1 file uploaded.` (or `N files uploaded.`), and if a file fails the customer stays saved and the drawer reopens on it with the failed files and their reasons. On edit a picked file uploads at once. JPEG, PNG or PDF decided by the file's content, at most 5 MB each and at most 3 per customer (counted under a lock on the customer, so concurrent uploads cannot pass 3); the browser pre-checks type and size, and the server decides with **400** `VALIDATION` and a `file` field error. Any member who may create or edit a customer may upload. Only the dealership Owner sees the list and downloads or deletes a file (soft delete); a Manager or Sales member sees no list but `Only the owner can view uploaded ID documents.`, and the API answers them **403**. Another dealership's or a deleted customer → **404**. Upload and delete write `CUSTOMER_ATTACHMENT` / `CREATE` and `DELETE` audit rows with `{ customerId, attachmentId, contentType, sizeBytes }`; file names and contents never reach the audit or the logs. API: [14](14-Backend-API-Contract.md) §5.4b | Must |

### Data

`customer_attachment` (CRM-18), created idempotently at Core startup like the other added tables: `id`, `dealer_id` (FK `dealer`), `customer_id` (FK `customer`), `file_name` (255), `content_type` (`application/pdf`, `image/jpeg` or `image/png`), `size_bytes`, `data` (`MEDIUMBLOB`), `uploaded_by`, `created_at`, `deleted_at` (soft delete), with the index `idx_customer_attachment_customer (dealer_id, customer_id)`. Rows are tenant-filtered like `customer`. The seed loader's `--reset` deletes them before `customer`.

## 12. December 2026 design coverage

This index covers all December additions recorded in the repository through 2026-12-14, including post-demo refinements. It preserves the source decisions rather than approving deferred features. [Business flows](00-Current-Development-Design.md) explain user sequences; [development design](DEVELOPMENT-DESIGN.md) identifies owners/transactions; [frontend design](13-Frontend-Engineering.md) defines request and recovery states.

| Source / requirement | Business design | Development/API design | Acceptance and status |
|---|---|---|---|
| [December 2 share request](../requirements/iteration-3/CR-Community-and-Social-Share-2026-12-02.md), SHOP-06 through SHOP-10 | 00 section 7; 21 sections 9-10: eligible vehicle, public detail/preview, caption/photo handoff | 14 sections 4.9, 12a; `VehicleShareService`, `BuyerSiteService`, Shop/DMS share controls | EXT-20/21; demo accepted locally, client questions remain open |
| Same source, COMM-01 through COMM-09 | 00 section 8; 21 section 10: forum roles, channels, posting, deletion, audit, rules | 14 section 12b; 15 section 2.6; `CommunityService` and `CommunityPage` | EXT-22; editing/reporting/suspension/recorded terms acceptance remain deferred |
| December 2 review refinements, COMM-10 and COMM-11 | 00 section 8; 21 section 10: required topics, filter/preset, flat reply threads | 14 section 12b; channel/topic cursor reset, parent validation, reply snapshots | API/UI community specs; demo acceptance is not client sign-off |
| Robin's December 2 addition, COMM-12 | 21 section 10: AI refusal before save, allow on unavailable service | 14 internal community-check and section 12b; existing AI client, field-error mapping, no message body in logs | Community AI acceptance; real-provider cases use the suite's serial project |
| [December 7 admin request](../requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md), DLR-01 through DLR-05 | 00 section 2; 21 section 7.1: registration, staff headcount, private notes | 14 sections 3.1-3.4; dealer service/DTOs, uniqueness and normalization, legacy nulls, audit redaction | Admin-dealer-profile API/admin-dealers UI specs; Q1-Q7 ruled, including the refined activity-log visibility |
| Same source, DLR-06 | 00 section 2; 21 section 7.1: admin-only files after parent create | 14 section 3.4b; dealer attachment service/component and shared content detector | File content, limits, wrong role/dealer, download/delete and partial failure |
| Same source, DLR-07 | 00 section 2; 21 section 7.1: one name/phone search | 14 section 3.1; digit-normalized phone matching with at least three query digits | Formatted/unformatted phone, short query, name and paging cases |
| Same source, AD-18 | 00 section 7; 21 section 7.1: admin phrase-rule lifecycle | 14 section 3.9 and sections 7-8; custom findings after built-in rules; global stale checks | API/UI custom-rule platform specs, including stale Ready/export; no AI-defined rules |
| [December 7 inventory/customer request](../requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md), DMS-21 | 00 section 3; 21 section 11: Owner/Manager read-only other inventory | 14 section 4.3d; 15 section 2.7; shared service/DTO and tab | INV-01 through INV-03; inactive caller/target and restricted fields |
| Same source, DMS-22 | 00 section 3; 21 section 11: own/shared read-only detail gallery | 14 section 4.3d; separate photo routes, parent checks, blob lifecycle | INV-04; own/shared field sets, gallery, dismissal and wrong-photo ids |
| Same source, DMS-23 | 00 section 3; 21 section 11: row image/placeholder | Derived page-level cover ids, oldest active photo, own/shared clients | INV-05; absent/deleted/failed photos and stable cover order |
| Same source, CRM-17 | 00 section 4; 21 section 11: Owner downloads all active customers | 14 section 5.2b; CSV escaping/BOM/formula protection, count-only audit | CUS-01; API/UI export specs and role denial |
| Same source, CRM-18 | 00 section 4; 21 section 11: member upload, Owner read/delete | 14 section 5.4b; customer attachment service, parent-row serialization, async UI invalidation | CUS-02/03 plus CUS-04/05 in 16; limits, partial failure, concurrent uploads and delayed lists |
| [December 9 owner feedback](../requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md), CRM-19 and CRM-20 | 21 section 13: customer status with an in-stock car picker; read-only customer pop-up | 14 sections 5.1-5.4; `customer.status`, list filter, sale sets PURCHASED; `CustomerViewDialog` | CRM-01 through CRM-05 in the CR; customer-status API, CRM list and view UI specs |
| Same source, DMS-24 and DMS-25 | 21 section 13: HST and customer total on sale; return a sold vehicle with a reason | 14 sections 4.3c, 4.5-4.5c; 15 section 3.1; `SalesTax`, `VehicleSaleReturnService`, `vehicle_sale_return` | SALE-01/02 and RETURN-01 through RETURN-04; sale-tax-return API and UI specs, payment specs |
| Same source, DMS-26 | 21 section 13: owner or manager allows a sales member the shared inventory | 14 sections 2, 4.3d, 5.6, 5.8; 15 section 2.7; `membership.shared_inventory_access` | INV-06/INV-07; shared-inventory API and UI specs |
| [December 14 dealer feedback](../requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md), SHOP-11 | 00 section 7; 21 section 14: vehicle search across dealerships on `/shop` | 14 section 12a `GET /public/vehicles?q=`; `BuyerSiteService.Search` | SRC-01 through SRC-05; buyer-site API and shop-search UI specs (SRC-02/03/05 `@serial`) |
| Same source, DMS-27 and DMS-28 | 00 section 9; 21 section 14: sales report for a From–To range, print the report | 14 section 4.3b `from`/`to`, period `CUSTOM` | RPT-01 through RPT-07, RPT-PRINT-01 through RPT-PRINT-03; reports API and dashboard-reports UI specs |
| Same source, DMS-29 and DMS-30 | 00 section 3; 21 section 14: print a vehicle sheet from View; office fee, discount and a printable invoice | 14 section 4.5 `officeFee`/`discount`; 15 section 3.1; `vehicle.sold_office_fee`, `vehicle.sold_discount`, `/me` `dealerHstNumber`, `InvoicePage` | VIEW-PRINT-01 through 03, INVOICE-01 through INVOICE-10; vehicle-view, vehicle-invoice, invoice and sell specs |

### Cross-module acceptance boundaries

- A custom rule mutation invalidates a previously Passed ad, affecting Ready/export and public/share eligibility; verify the dependent operations, not only rule CRUD.
- Shared inventory does not change own-inventory permissions, customer privacy or public listing eligibility. Test those independently.
- Parent creation and multipart uploads are separate requests. A failed file preserves the saved dealer/customer and must not encourage duplicate parent creation.
- Customer-ID and dealer-attachment policies differ in roles, limits and audit metadata. Reusing content detection does not merge those policies.
- Community AI outage permits moderation fallback; advertising AI outage never permits a pass. Verify both outcomes explicitly.

### Verification status

Source change requests record implementation/local review status. This documentation update adds no claim of a new cloud deployment or client acceptance. The customer-file race/limit findings require the focused regression cases in 16; assess current code and test evidence before closing them.

## 13. Customer status, sale tax, returns and shared inventory access (owner feedback 2026-12-09)

Source: `requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md` (the owner's five requests, Robin's delegated decisions in §7 there, and the acceptance cases).

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| CRM-19 | **Customer status.** The CRM customer form replaces **Car(s) purchased** with a required **Status** select, **Test drive** or **Purchased** (`customer.status` `TEST_DRIVE`\|`PURCHASED`, nullable for older customers and customers created from a lead). Once a status is chosen a second select lists the dealership's **in-stock** cars: **Car purchased**, required for Purchased, or **Car test-driven**, optional for Test drive; the chosen car is linked to the new customer (14 §6.1). Choosing Purchased does not sell the car: the price, HST and sale are recorded with **Sell** in DMS, which links that customer as the buyer. The edit form keeps Status (an older customer may keep none); a patch without `status` keeps it. The list shows a Status column and filters by status (`GET /customers?status=`). Every change is audited as the `status` field; a DMS sale to a CRM customer sets them to `PURCHASED` | Must |
| CRM-20 | **Customer view.** Each CRM row has **View**, opening a read-only pop-up (`role="dialog"`, `aria-modal`, titled with the customer's name, focus moved in, closed by Close, the overlay or Escape) with name, status, email, phone, home address, notes, linked vehicles (to DMS), the first 10 leads, and the ID document names for the Owner only (`Only the owner can view uploaded ID documents.` for anyone else). **Edit** opens the customer drawer. It uses the existing customer, lead and attachment routes | Must |
| DMS-24 | **HST and customer total.** The sell pop-up shows **HST (13%)** and **Total cost for customer** as the sold price is typed, from `GET /api/v1/vehicles/sales-tax` (rate in Core configuration `Sales:HstRate`, default 0.13). The sale stores `vehicle.sold_hst` (sold price × rate, rounded to the cent half away from zero); the vehicle returns `soldHst` and `soldTotal`. The DMS drawer, the View pop-up and the bill of sale show HST and the total. The payment ledger's balance is against the HST-inclusive total. Gross profit, revenue and the sales report stay pre-tax. Sales recorded before DMS-24 have no HST (`soldHst` null, total = sold price) | Must |
| DMS-25 | **Return to inventory.** The Owner or a Manager has **Return to inventory** on a sold vehicle's drawer: a pop-up with a required reason (Customer return, Financing not approved, Deal cancelled, Data entry error, Other) and a note (required for Other, at most 500 characters). `POST /api/v1/vehicles/{id}/return-to-inventory` keeps the undone sale in `vehicle_sale_return`, puts the vehicle back in stock with its sale fields cleared, and removes the buyer's link; the customer record and the leads closed by the sale are unchanged. Recorded payments must be removed first (**409** `PAYMENTS_RECORDED`). The vehicle's **Sale returns** (drawer and View pop-up, `GET …/returns`, any member) show the reason, note, who returned it and when, and the undone sale. A Sales member has no action (API **403**). Audit `VEHICLE`/`RETURN` with the reason, never the note or buyer name | Must |
| DMS-26 | **Shared inventory access for sales members.** Other dealerships' inventory (DMS-21) stays visible to Owners and Managers. On Team › Members a column **Other dealerships' inventory** shows `Always` for the Owner and Managers and a checkbox for each Sales member (off by default); the Owner or a Manager turns it on or off (`PUT /api/v1/dealer/members/{username}/shared-inventory`, audited `MEMBERSHIP`/`UPDATE`). An allowed Sales member gets the DMS switch and the shared routes from the next request; `/me` and `/members` carry `sharedInventoryAccess`. The dealership's own inventory is never restricted: Sales need it to sell, link and follow up leads | Must |

### Data

`customer.status VARCHAR(16) NULL`, `vehicle.sold_hst DECIMAL(12,2) NULL`, and `membership.shared_inventory_access BOOLEAN NOT NULL DEFAULT FALSE` are added by the idempotent startup patches. `vehicle_sale_return` (DMS-25) is created at Core startup like the other added tables: `id`, `dealer_id` (FK `dealer`), `vehicle_id` (FK `vehicle`), `reason` (24), `note` (500), `sold_on`, `sold_price`, `sold_hst`, `sold_by`, `buyer_customer_id`, `sold_to_name` (120), `returned_by`, `returned_at`, with the index `idx_vehicle_sale_return_vehicle (dealer_id, vehicle_id)`. Rows are only ever added and are tenant-filtered. The seed loader's `--reset` deletes them before `vehicle`.

## 14. Buyer-site search, sales report range and printing, vehicle sheet and invoice (dealer feedback 2026-12-14)

Source: `requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md` (the five requests, the decisions in its §3) and the invoice template `requirements/iteration-3/INVOICE LAYOUT FOR DESIGNER.pdf`.

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| SHOP-11 | **Search vehicles across dealerships.** `/shop` opens with a vehicle search box above the dealership list; **Open buyer site** on the dashboard opens `/shop`. A search shows the publicly listed vehicles of every active dealership whose year, make or model matches every word, each with the dealership that has it (linked to its page), from `GET /api/v1/public/vehicles?q=` (anonymous, at most 60, newest first). Without a search the dealership list shows as before | Must |
| DMS-27 | **Sales report date range.** The Sales report's period select adds **Custom range** with **From** and **To** dates; `GET /api/v1/vehicles/report/sales?from=&to=` returns that range's totals and salespeople (`period` `CUSTOM`). Both dates are required together, inclusive, `from` ≤ `to`, and are not combined with `period` (**400** `VALIDATION`) | Must |
| DMS-28 | **Print the sales report.** The Sales report page has **Print**; the printout shows the dealership name, the chosen period and the report, without the app navigation and controls | Must |
| DMS-29 | **Print a vehicle sheet.** The DMS View pop-up has **Print** beside **Close**; it prints the dealership name, VIN, year, make, model, list price, stock number, mileage and fuel type, and nothing else | Must |
| DMS-30 | **Invoice for each sold vehicle.** A sold vehicle's drawer links **Open printable invoice** (`/dms/{id}/invoice`), laid out as the client's template: company block with logo and GST/HST registration number (`/me` `dealerHstNumber`), Bill to (the linked buyer, or the typed buyer name), invoice number `INV-{yyyyMMdd}-{vehicleId}`, date and due date (the sold date), terms "Due on receipt", the vehicle line (year make model and colour; body and fuel type, VIN, odometer and stock number) and the office fee line, subtotal, discount, HST, total, payment, balance due and a tax summary. The **Sell** pop-up records an optional **Office fee** and **Discount** (`vehicle.sold_office_fee`, `vehicle.sold_discount`); HST is on sold price + office fee − discount, and the total, the payment ledger, revenue and gross profit use that pre-tax amount. Payment and balance due show only to the Owner and Managers (PAY-05) | Must |

### Data

`vehicle.sold_office_fee DECIMAL(12,2) NULL` and `vehicle.sold_discount DECIMAL(12,2) NULL` are added by the idempotent startup patches; a zero amount is stored as NULL, like a sale recorded before DMS-30. A return to inventory (DMS-25) clears both with the other sale fields and keeps their old values in the `RETURN` audit. The invoice number and dates are derived from the sale; no invoice table or sequence is stored. `/me` adds `dealerHstNumber`, the dealership's existing GST/HST registration number. SHOP-11 adds no table: the search reads the existing listing, check and dealer rows.

## 15. Vehicle title, per-sale tax rate, named sale fees, due balance and the Deal page (dealer feedback 2026-12-15)

Source: `requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md` (the dealer's seven requests and the decisions in its §3).

### Requirements

| ID | Requirement | Priority |
|---|---|---|
| DMS-31 | **Vehicle title.** Every vehicle carries the title it was purchased with: `CLEAN` \| `SALVAGE` \| `REBUILT` \| `AS_IS`, required when a vehicle is added, shown in the drawer and in the View pop-up, and locked once the vehicle is sold like the other purchase fields. A sale records the title the vehicle is **sold** with, separately, because a vehicle bought `AS_IS` can be sold `CLEAN` after reconditioning. The Owner or a Manager corrects a recorded sell title through `PATCH /api/v1/vehicles/{id}/sold-title`; the purchase title is never changed that way. **Unfit** is no longer offered when a vehicle is added or edited; a record already saved with it keeps reading back and the Condition **filter** still lists it, so those rows stay findable | Must |
| DMS-32 | **Per-sale tax rate, picked from a list.** The Sell pop-up offers a list of rates (`Sales:TaxRates`, by default the combined sales tax of each province and territory: 0%, 5%, 11%, 12%, 13%, 14%, 14.975%, 15%) starting at the dealership's configured rate (`Sales:HstRate`, default 13%); the dealer picks one per sale and never types it, and the server refuses any rate not on the list, so a mistyped rate cannot be charged. A rate made of a federal and a provincial tax (GST + PST in SK, BC and MB, GST + QST in QC) is charged and shown as two lines, each rounded on its own and kept with the sale (`vehicle.sold_tax_lines`); the invoice, the bill of sale, the drawer and the View pop-up print them apart. The rate charged is stored on the sale (`vehicle.sold_hst_rate`) and shown wherever the HST is, so an older sale keeps the rate it was taxed at | Must |
| DMS-33 | **Named fee lines replace the office fee.** The Sell pop-up has no fixed **Office fee**. The dealer adds as many fee lines as they need, each with their own name (extended warranty, winter tires, and so on) and amount, at most 20 per sale, names at most 60 characters, amounts ≥ 0 with at most 2 decimals. The lines are taxed with the sold price and become invoice lines of their own; their total is the amount the sale is taxed on with the price | Must |
| DMS-34 | **Due balance on the sale.** The Sell pop-up shows the total the buyer owes and takes an optional **Amount received** with the method it was taken by; the dialog shows the **Due balance** live. The amount received is recorded on the sale's existing payment ledger (§ PAY), so the invoice, the payment panel and the bill of sale all read one balance. It may not exceed the total | Must |
| DMS-35 | **Deal page.** A **Deal** item under **Dashboard** opens `/deals`: the dealership's sold vehicles in the DMS table's layout, drawing the vehicle and the sale from the DMS and the buyer from the CRM. It shows the purchase title beside the sell title, the sold price, the fee total, the discount, the HST with its rate, the total, who sold it and when, with search, a sell-title filter, a rows-per-page choice and the View, Invoice and Bill of sale actions. The Owner and Managers change the sell title in the row (DMS-31); a Sales member reads it | Must |
| DMS-36 | **Other dealerships' list.** The DMS **Other dealerships** view offers 10, 50 or 100 rows per page, and no longer has a **Dealership** column: the dealership filter above the table names it and the View pop-up carries its contact card | Must |
| DMS-37 | **Sell condition.** A sale records the condition the vehicle is sold in, apart from the condition it was bought in, because a vehicle bought `AS_IS` can be sold `CERTIFIED` after reconditioning. The Sell pop-up offers it and defaults to the purchase condition; the Deal page shows both and lets the Owner or a Manager correct the sell one, with the sell title, through `PATCH /api/v1/vehicles/{id}/sold-title`. As on the vehicle form, **Unfit** is not offered | Must |
| CRM-22 | **Test drives are their own record.** A test drive says a customer drove a vehicle; it claims nothing. `vehicle_test_drive` holds one row per drive, with no unique key, so several customers drive the same in-stock vehicle one after another and the history is kept. The DMS vehicle drawer lists them and records another; the CRM customer form's **Car test-driven** choice records one instead of linking the vehicle, and may pick any in-stock car rather than only an unclaimed one. A customer already on file gets the same thing in their drawer: **Record a test drive** picks any in-stock car and lists the drives they have made, beside — and never through — the **Link vehicle** control, which stays ownership. Ownership stays the customer-vehicle link, which the sale creates and which still allows one customer per vehicle (CRM-07), so **Car purchased** still links. A test drive sets a customer with no status to `TEST_DRIVE` and never overwrites `PURCHASED`; a sold vehicle takes no new test drives | Must |
| CRM-21 | **Buyer not in the CRM.** The Sell pop-up's buyer select adds **Add a new customer**, which takes the name, email, phone and home address the CRM requires and creates that customer with the sale, in the same transaction, so the deal links a real customer record. The buyer select is no longer replaced by fixed text when a customer is already linked to the vehicle: the linked customer is what the dialog starts on and the dealer may pick another, and a vehicle linked to someone else still answers `409 VEHICLE_ALREADY_LINKED` until that link is removed. A customer linked to an **in-stock** vehicle is a test drive or a hold, not a buyer, so the DMS **Sold to** column, the View pop-up and the drawer show a buyer only once the sale is recorded | Must |

### Data

`vehicle.title_status VARCHAR(16) NULL`, `vehicle.sold_title_status VARCHAR(16) NULL` and `vehicle.sold_hst_rate DECIMAL(6,5) NULL` are added by the idempotent startup patches. Both titles are nullable because records saved before DMS-31 have none; `title_status` is required on every vehicle added from now on, and `sold_hst_rate` is null on a sale recorded before DMS-32, which used the configured rate.

`vehicle_sale_fee` (DMS-33) is created at Core startup like the other added tables: `id`, `dealer_id` (FK `dealer`), `vehicle_id` (FK `vehicle`, `ON DELETE CASCADE`), `name` (60), `amount DECIMAL(12,2)`, `line_no`, `created_at`, with the index `idx_vehicle_sale_fee_vehicle (dealer_id, vehicle_id)`. Rows are tenant-filtered and replaced whole when a sale is recorded; the seed loader's `--reset` deletes them before `vehicle`. `vehicle.sold_office_fee` keeps its column name and now holds what the lines add up to, so an older sale's office fee still reads back as its fee total; the entity property is `SoldFeeTotal`. The one-time startup patch `sale_fee_lines_2026_12_15` gives every sold vehicle that has a fee total and no lines one line named "Office fee", so the invoice lists what it charges; its marker row in `schema_patch` keeps it to one run, so a dealer who deletes that line does not see it return. A return to inventory (DMS-25) clears the rate and the sell title with the other sale fields and deletes the live fee lines, but it does not destroy what the buyer was charged: `vehicle_sale_return` gains `sold_hst_rate`, `sold_fee_total`, `sold_fees` (a JSON array of `{name, amount}` in the dealer's order), `sold_discount`, `sold_title_status` and `sold_total`, written from the sale before anything is cleared, and the `RETURN` audit keeps the old values too. Those columns are added after the table's own `CREATE TABLE IF NOT EXISTS`, not in the main patch list, because that list only ignores a duplicate column and a database upgraded from before DMS-25 has no such table when the list runs.

`vehicle.sold_condition_code VARCHAR(24) NULL` (DMS-37) is added by the idempotent startup patches, with `sold_condition_code` on `vehicle_sale_return` so an undone sale keeps it; a sale that does not state one is recorded in the condition the vehicle was bought in.

`vehicle_test_drive` (CRM-22) is created at Core startup: `id`, `dealer_id` (FK `dealer`), `vehicle_id` (FK `vehicle`, `ON DELETE CASCADE`), `customer_id` (FK `customer`), `driven_on`, `note` (500), `recorded_by`, `created_at`, with `idx_vehicle_test_drive_vehicle (dealer_id, vehicle_id)` and `idx_vehicle_test_drive_customer (dealer_id, customer_id)`. It has **no** unique key: that is the point, because the single active `customer_vehicle` link was what locked a test-driven vehicle to its first customer. Rows are tenant-filtered, only ever added, and the seed loader's `--reset` deletes them before `customer` and `vehicle`. The list joins the customer with the soft-delete filter ignored, so deleting a customer afterwards does not quietly drop rows from a vehicle's history; both sides of that join are scoped to the dealership in the query itself. Each drive writes a `VEHICLE`/`TEST_DRIVE` audit row carrying the customer and the date, never the note.

DMS-34 adds no table: the amount received is a `vehicle_payment` row recorded through the existing payment service inside the sale's transaction, so a sale with money taken cannot be returned to inventory until that payment is removed (the existing `PAYMENTS_RECORDED` rule). DMS-35 and DMS-36 add no table: the Deal page reads `GET /api/v1/vehicles?status=SOLD`, which gains one filter, `soldTitle=`, so its sell-title filter pages correctly on the server rather than narrowing a page in the browser; the rows-per-page choice is the existing `size` parameter, which the server already clamps to 100.

### Deferred

A database that was in use before CRM-22 may hold `customer_vehicle` links that were made by the old test-drive flow and are therefore exclusive when they should not be. No migration ships: a test drive, a hold and a purchase entered before the sale cannot be told apart with certainty, and a wrong guess removes a real ownership link. The CR's §3a item 13 carries the read-only query that names the unambiguous set, and the per-row fix is the one staff already have — unlink, then record the drive.

Not built from this request: a per-dealership or per-province stored tax rate (the rate is per sale, and the dealership default stays configuration); fee lines on a sale that is already recorded (correcting them means returning the vehicle to inventory and selling it again); editing or deleting a recorded test drive, since the history is the point; a reservation or hold that one customer's test drive places on a vehicle, which is what CRM-22 removes; and changing a sale field other than the sell title and sell condition after the fact.

The first decision on the test-drive lock was display-only: the "sold to" column and the buyer select were corrected and the single owner link was left alone. The external review of 2026-12-15 reopened it, because the lock itself was half the dealer's complaint, and CRM-22 above replaced that decision.
