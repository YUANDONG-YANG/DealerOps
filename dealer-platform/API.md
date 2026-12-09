# API inventory (via Gateway, prefix /api/v1)

The browser only calls the gateway: `http://localhost:8080` locally, or `terraform output -raw gateway_public_url` on a deployed stack ([deploy/README.md](../deploy/README.md)). core=8081 and ai-service=8082 are not browser-direct, and in Azure the platform refuses them.

**Full request/response/error codes:** [design/14-Backend-API-Contract.md](../design/14-Backend-API-Contract.md) (current v6.1). Do not use the retired [design/archive/04-API-Contract.md](../design/archive/04-API-Contract.md).

This page is an inventory only and lags behind the implementation. The current contract is [design/14-Backend-API-Contract.md](../design/14-Backend-API-Contract.md) together with [openapi.yaml](openapi.yaml); where this page differs from those two, they win.

Shared rules: every `/api/v1` path except the sign-in routes and `GET /api/v1/catalog/**` needs a Bearer token; pagination `{items,page,size,totalElements}` (default size=10); errors `{code,message,requestId}` plus optional `fieldErrors`; writes carry `version` where specified; cross-dealership id → **404** (not 403); ignore client `dealerId`. Staff without valid `membership.active=1` → **403** on everything except `/me`. `SOLD_LOCKED` = **409**. Every route below enters through Gateway `/api/v1/**` and is proxied to dealer-core (photo paths use their own `dealer-core-photos` route).

## Public

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/auth/login` | Anonymous; `{identifier,password}` where identifier is the email, username, or phone → `{accessToken,role,displayName}`; bad credentials → **401** `UNAUTHORIZED` |
| POST | `/api/v1/auth/register` | Anonymous; `{username,displayName,email,phone,password}` with at least one of email or phone; creates an unbound `Dealer.User` and returns the same session response (**201**) |
| POST | `/api/v1/auth/google` | Anonymous; `{idToken,dealerId?}` → `{status: ok\|needs_dealer\|pending_approval, login}` |
| POST | `/api/v1/auth/firebase` | Anonymous; `{idToken,username?,displayName?,phone?}` → `{accessToken,role,displayName}`; creates an unbound `Dealer.User` on first use |
| GET | `/api/v1/catalog/makes` | Anonymous vPIC make options (cached) |
| GET | `/api/v1/catalog/models?make=` | Anonymous vPIC model options for one make |
| GET | `/api/v1/catalog/vin/{vin}` | Anonymous read-only vPIC decode |
| GET | `/api/v1/catalog/dealers` | Anonymous active-dealership directory `[{id,legalName}]` for the Google dealership picker |
| GET | `/api/v1/public/dealers/{dealer}/inventory` | Anonymous buyer site: a dealership's listed vehicles (`{dealer}` is the slug, or the numeric id for older links) |
| GET | `/api/v1/public/dealers/{dealerId}/logo` | Anonymous dealership logo |
| GET | `/api/v1/public/dealers/{dealerId}/vehicles/{vehicleId}/photo` | Anonymous first photo of a listed vehicle |
| GET | `/api/v1/public/dealers/{dealerId}/vehicles/{vehicleId}/share` | Anonymous `text/html` Open Graph preview that sends browsers to the buyer page (SHOP-07) |
| POST | `/api/v1/public/dealers/{dealerId}/inquiries` | Anonymous buyer inquiry about a listed vehicle; creates a lead |
| GET | `/actuator/release` | Anonymous; served by the Gateway itself → `{web,gateway,core,ai}` release times |

## Any signed-in user

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/me` | Identity, dealership display fields, own email/phone, `signInMethod`, Google profile fields; 200 even when unbound |
| PATCH | `/api/v1/me` | `{displayName,phone?}` → same shape as GET; **409** `PHONE_TAKEN` |
| DELETE | `/api/v1/me` | Soft-delete own account → **204**; Platform.Admin → **403** |
| GET POST | `/api/v1/me/join-request` | An unbound account reads (**204** when none) or files its one pending join request `{dealerId}` (AUTH-25) |

`/me` is exempt from the membership gate, so an unbound `Dealer.User` can read, edit, and delete its own account.

## Admin (Platform.Admin)

| Method | Path |
|---|---|
| GET | `/api/v1/admin/dealers` |
| POST | `/api/v1/admin/dealers` |
| GET | `/api/v1/admin/dealers/{id}` |
| PATCH | `/api/v1/admin/dealers/{id}` |
| GET | `/api/v1/admin/dealers/{id}/members` |
| POST | `/api/v1/admin/dealers/{id}/members` |
| DELETE | `/api/v1/admin/dealers/{id}` (soft delete; unbinds every member, 14 §3.4a) |
| GET POST | `/api/v1/admin/dealers/{id}/attachments` (DLR-06; PDF, JPEG or PNG, multipart part `file`) |
| GET | `/api/v1/admin/dealers/{id}/attachments/{attachmentId}/content` (download, `no-store`) |
| DELETE | `/api/v1/admin/dealers/{id}/attachments/{attachmentId}` (soft delete) |
| PATCH | `/api/v1/admin/dealers/{id}/members/{username}` (sign-in email and phone) |
| DELETE | `/api/v1/admin/dealers/{id}/members/{username}/account` |
| PUT | `/api/v1/admin/dealers/{id}/members/{username}/password` |
| PUT | `/api/v1/admin/dealers/{id}/members/{username}/role` |
| GET | `/api/v1/admin/pending-users` |
| PATCH DELETE | `/api/v1/admin/pending-users/{username}` |
| GET | `/api/v1/admin/compliance-rules` |
| PUT | `/api/v1/admin/compliance-rules/{ruleId}` (configure a built-in rule) |
| POST | `/api/v1/admin/compliance-rules/custom` (AD-18) |
| PUT DELETE | `/api/v1/admin/compliance-rules/custom/{id}` (built-in rules can only be disabled) |
| GET | `/api/v1/admin/audit` (platform audit log, AUD-10) |

The dealership delete is a soft delete; there is no undelete. Platform.Admin may call only `/api/v1/me` (except `DELETE`), `/api/v1/admin/**`, and the anonymous routes; every business URL below returns **403** `FORBIDDEN` with no business fields.

## Dealer.User (tenant only from JWT + membership)

| Method | Path | Notes |
|---|---|---|
| GET POST | `/api/v1/vehicles` | query: `q` `make` `model` `modelYear` `status` `condition` `bodyType` |
| GET | `/api/v1/vehicles/source-other-options` | Custom source names of this dealership's `OTHER`-source vehicles (DMS-19) |
| GET | `/api/v1/vehicles/report/sales` | Sales summary (units, revenue, gross profit; pre-tax) |
| GET PATCH DELETE | `/api/v1/vehicles/{id}` | sold vehicles cannot change purchase fields; `DELETE` is a soft delete (DMS-17) |
| POST | `/api/v1/vehicles/{id}/sell` | `{soldOn,soldPrice,version}` and a buyer (`buyerCustomerId` or `buyerName`); missing date/price or price ≤ 0 → **400** `SOLD_PAIR_REQUIRED`; stores `soldHst` (DMS-24); a CRM buyer becomes `PURCHASED` (CRM-19) |
| GET | `/api/v1/vehicles/sales-tax` | Any member; `{name,rate}` for the sell pop-up's HST preview, rate from Core configuration `Sales:HstRate` (default 0.13) (DMS-24) |
| POST | `/api/v1/vehicles/{id}/return-to-inventory` | Owner or manager; `{reason,note?,version}` → **204**; the undone sale is kept, the vehicle is `IN_STOCK` and the buyer unlinked; not sold or `OTHER` without a note → **400** `VALIDATION`; payments recorded → **409** `PAYMENTS_RECORDED`; Sales → **403**; audit `VEHICLE`/`RETURN` (DMS-25) |
| GET | `/api/v1/vehicles/{id}/returns` | Any member; the vehicle's undone sales, newest first (DMS-25) |
| GET POST | `/api/v1/vehicles/{vehicleId}/payments` | GET ledger (owner or manager; balance against the HST-inclusive total); POST records a payment (every member) |
| DELETE | `/api/v1/vehicles/{vehicleId}/payments/{paymentId}` | Owner or manager; soft delete |
| GET | `/api/v1/vehicles/shared` | Other dealerships' in-stock and sold vehicles, read only; query `q` `status` `dealerId` `sort`; owner, manager, or a Sales member allowed under DMS-26, otherwise **403** (DMS-21) |
| GET | `/api/v1/vehicles/shared/{id}` | One vehicle of another dealership for the View pop-up (DMS-22) |
| GET | `/api/v1/vehicles/shared/{id}/photos` | Photo metadata of another dealership's vehicle (DMS-22) |
| GET | `/api/v1/vehicles/shared/{id}/photos/{photoId}/content` | Image bytes of another dealership's vehicle photo (DMS-22) |
| GET POST | `/api/v1/customers` | query: `q` `linked` `status` (`TEST_DRIVE`\|`PURCHASED`, CRM-19); POST takes an optional `status`; the CRM form then links the chosen in-stock car with the link route below |
| GET | `/api/v1/customers/duplicates` | Fields of a draft customer that match another customer (CRM-13) |
| GET | `/api/v1/customers/export` | Dealership owner only; every active customer as `customers-<yyyy-MM-dd>.csv`; audit `CUSTOMER`/`EXPORT` (CRM-17) |
| GET PATCH DELETE | `/api/v1/customers/{id}` | PATCH without `status` keeps it (CRM-19); `DELETE` is a soft delete (CRM-14) |
| GET POST | `/api/v1/customers/{id}/attachments` | ID documents (CRM-18): list is owner only; upload (JPEG, PNG or PDF, ≤ 5 MB, ≤ 3 per customer) by any member |
| GET | `/api/v1/customers/{id}/attachments/{attachmentId}/content` | Owner only; download, `no-store` |
| DELETE | `/api/v1/customers/{id}/attachments/{attachmentId}` | Owner only; soft delete |
| PUT | `/api/v1/customers/{id}/vehicles/{vehicleId}` | link vehicle |
| DELETE | `/api/v1/customers/{id}/vehicles/{vehicleId}` | **unlink → 204**; sold **409 SOLD_LOCKED**; audit UNLINK |
| GET PATCH | `/api/v1/vehicles/{id}/listing` | GET with no row = virtual empty draft, not persisted; first PATCH uses `''` |
| POST | `/api/v1/listings/{id}/checks` | Blocked=200; AI down=502 |
| POST | `/api/v1/listings/{id}/ready` | 409 `CHECK_STALE` / `NOT_PASSED` |
| POST | `/api/v1/listings/{id}/exports` | `text/plain` |
| GET POST | `/api/v1/vehicles/{id}/share` | GET: public share links and caption of a listed vehicle; POST `{channel}` records a `VEHICLE`/`SHARE` audit row (204); not listed → **409** `NOT_PASSED` (SHOP-08–10) |
| GET POST | `/api/v1/community/channels` | any bound member and the admin read; only the admin creates (COMM-01, COMM-02) |
| GET POST | `/api/v1/community/channels/{id}/messages` | `?afterId=` for polling, `?topic=` to filter by channel topic; only dealership members post; `parentId` in the body replies to any message, joining its top-level message's thread (COMM-03, COMM-04, COMM-10, COMM-11) |
| DELETE | `/api/v1/community/messages/{id}` | the author or the admin; **204** (COMM-05) |
| GET | `/api/v1/audit?entityType=&entityId=` | this dealership only |
| GET | `/api/v1/dealer/audit` | Owner or manager; the dealership audit log (AUD-11) |
| POST | `/api/v1/assistant/ask` | `{text}`; does not write business tables |
| GET | `/api/v1/members` | Active members of this dealership, for the lead/work-order assignee pickers and the Team page. Role-dependent payload: an `OWNER` or `MANAGER` gets the full record (`source`, `dealerRole`, `phone`, `joinedAt`, `sharedInventoryAccess`), any other member gets `username` and `displayName` only — 14 §5.6 |
| GET POST | `/api/v1/leads` | List/filter leads or create a lead with an existing or new customer |
| GET | `/api/v1/leads/report/funnel` | Current lead stage distribution |
| GET PATCH | `/api/v1/leads/{id}` | Read or update an open lead |
| POST | `/api/v1/leads/{id}/reopen` | Reopen a won or lost lead (CR L4) |
| POST | `/api/v1/leads/{id}/notes` | Append a note; notes are newest first |
| GET POST | `/api/v1/vehicles/{vehicleId}/work-orders` | List/create vehicle reconditioning work orders |
| PATCH | `/api/v1/work-orders/{id}` | Update work order; completing it adds cost to vehicle repair cost; open work blocks sale |
| GET | `/api/v1/work-orders/report/settlement` | Work-order costs by month and assignee |
| GET POST | `/api/v1/vehicles/{vehicleId}/photos` | List/upload vehicle photos (multipart upload) |
| GET | `/api/v1/vehicles/{vehicleId}/photos/{photoId}/content` | Authenticated original/enhanced image bytes |
| POST | `/api/v1/vehicles/{vehicleId}/photos/{photoId}/enhance` | Generate enhanced JPEG from a supported preset |
| DELETE | `/api/v1/vehicles/{vehicleId}/photos/{photoId}` | Delete photo and enhanced copy |
| GET | `/api/v1/dealer/join-requests` | Pending Google join requests to this dealership (array, newest first) |
| POST | `/api/v1/dealer/join-requests/{username}/approve` | Bind the account to this dealership → **204** |
| POST | `/api/v1/dealer/join-requests/{username}/reject` | Clear the request → **204** |
| GET | `/api/v1/dealer/notifications?includeResolved=` | Dealer-wide inbox (array); unresolved only by default |
| GET PATCH | `/api/v1/dealer/profile` | Owner only; the own dealership's profile (14 §5.8) |
| PATCH DELETE | `/api/v1/dealer/members/{username}` | Owner or manager; edit a member's full name and phone, or remove the member (14 §5.8) |
| PUT | `/api/v1/dealer/members/{username}/role` | Owner or manager; set another member to `MANAGER` or `SALES` |
| PUT | `/api/v1/dealer/members/{username}/shared-inventory` | Owner or manager; `{allowed}` → **204**; lets a `SALES` member see other dealerships' inventory or stops it (off by default); an owner or manager target → **400** `VALIDATION`; audit `MEMBERSHIP`/`UPDATE` (DMS-26) |

## Internal only (core → ai-service at `AiService:BaseUrl`, browser 404)

| Method | Path |
|---|---|
| POST | `/internal/v1/ad-check` |
| POST | `/internal/v1/assistant` |
| POST | `/internal/v1/community-check` |

Request shapes: 14 §11. **Internal success/failure JSON and sold-link codes: PROTOCOL wins** (`design/AI-PROTOCOL-AND-RULES.md` §A.1 / §B) over 14 §11 sketches and any older `{failed,reason}` drafts.

Full route/schema inventory: `openapi.yaml`; business rules and exact extension DTOs: [design/14](../design/14-Backend-API-Contract.md) and [design/21](../design/21-Feature-Extensions.md).
If public-path details conflict, 14 wins. If internal AI or `WRONG_DEALER_OR_SOLD` vs 404 conflict, PROTOCOL wins.
