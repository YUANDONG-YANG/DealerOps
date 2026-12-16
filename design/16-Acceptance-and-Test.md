# 16 · Acceptance and test design

## Verification policy

Follow [AGENTS.md](../AGENTS.md): feature changes include matching API/UI Playwright coverage, affected builds and focused manual checks on the private e2e stack. Documentation-only changes require consistency/link checks. Do not add separate .NET/React unit or integration projects unless requested. Never weaken acceptance to make failing code pass.

- Status: **current (v6 acceptance)**
- **Conflict order (do not reverse):** course PPT hard items > spec PDF fields and enums > [IMPLEMENTATION-BRIEF.md](IMPLEMENTATION-BRIEF.md) / [00-Current-Development-Design.md](00-Current-Development-Design.md) > [15-Data-Auth-and-Gateway.md](15-Data-Auth-and-Gateway.md) / [14-Backend-API-Contract.md](14-Backend-API-Contract.md) / [13-Frontend-Engineering.md](13-Frontend-Engineering.md) > **this document**
- This document is **use cases and live scripts**. **It does not change the contract**: paths, HTTP, error codes, five states, tenant, and fields follow 14 / 15 / the spec; routes and English copy follow 13. On contradiction, decide in the order above; do not invent new DTOs / routes / error codes here.
- Extension scenarios are documented in [21-Feature-Extensions.md](21-Feature-Extensions.md) EXT-01–EXT-22: VIN decode, leads, work orders, email/phone registration and sign-in, and Image Studio, plus listing details, payments and bill of sale, reports and dashboard, the buyer site, membership roles, audit and sales-restriction scenarios (EXT-11–EXT-19 in design/21), and vehicle sharing and the dealer community (EXT-20–EXT-22 in design/21 §10). These scenarios also guide the matching Playwright coverage required by repository instructions.
- Out of scope: tickets, standalone Audit page, CSV import, payment-provider integration and automatic social posting. Buyer-site and dashboard behavior follow the approved extensions. The assistant only reuses the GitHub component and is read-only.
- **Local-only cannot pass Sprint 2 / Sprint 3 (Review 2 / Review 3) acceptance.** Sprint 1 may explain architecture and four-repo builds on a local machine; S2/S3 must be a **cloud demo** (password sign-in → Gateway → business → real AI on Azure). See section 5.

Numbering: classroom scripts `CL-*`, backend `BE-*` (may serve as [11](11-Requirements-Governance-and-Agile.md) **NN-19** key test table), frontend `FE-*`. Total **26** use cases + 6 classroom scripts (the scripts are not counted in the 26).

---

## 1. Demo accounts and application paths (align 00 / 13)

Class signs in with an email, username, or phone plus password (15 §8); self sign-up is an extension. Routes (13 §2):

| path | Who enters | Default landing |
|---|---|---|
| `/` | not signed in (public landing page) | — |
| `/login`, `/register` | public auth flow | sign-in by email, username, or phone, and registration |
| `/no-access` | signed in, no dealership yet | — |
| `/admin` | `Platform.Admin` | Admin |
| `/dms` | `Dealer.User` | staff |
| `/crm`, `/leads` | `Dealer.User` | — |
| `/ads` | `Dealer.User` (page title **Ad compliance**) | — |

Do not show `/tickets` `/dashboard` `/audit` or buyer pages. A record's history lives at the bottom of its DMS/CRM detail drawer; the platform audit log is a tab on `/admin` and the dealership audit log is on the owner and manager `/team` page (AUD-10, AUD-11). Record history is shown to the owner and managers; sales members see none (AUD-17). There is no separate `/audit` route.

| Account (prepare for class) | Role (`app_user.role`, JWT `roles`) | Bound dealership | Used to demo |
|---|---|---|---|
| Admin (seeded from `ADMIN_USERNAME` / `ADMIN_PASSWORD`, optional `ADMIN_EMAIL` / `ADMIN_PHONE`) | `Platform.Admin` | no membership; `/me` `dealerId` is `null` | create dealerships, bind staff, business calls rejected |
| Staff A | `Dealer.User` | dealership A active only | DMS/CRM/ads/assistant, isolation "can see" |
| Staff B | `Dealer.User` | dealership B active only | isolation "cannot see" |

Browser HTTP **hits Gateway only** (local `http://localhost:8080`, cloud is Gateway HTTPS). Do not let judges see the SPA call core `8081` / ai-service `8082` directly.

---

## 2. Six classroom demo scripts (align 00 acceptance)

Each script states: who signs in, which page, what they must see / must not see. Admin creates both dealerships before scripts 2–6. S2 must run **CL-4 and CL-5** in the cloud; S3 reruns **CL-1–CL-6** entirely in the cloud.

### CL-1 · Admin creates two dealerships and binds one person each (00 item 1 · NN-12)

1. As **Admin**, open `/login` → enter the email, username, or phone + password → `Sign in` → land on **`/admin`**.
2. **See:** top bar `Platform Admin`; menu is **Admin only**; two in-page Tabs: **Dealerships**, **Members**.
3. **Do not see:** DMS / CRM / Leads / Ad compliance in the menu, or the floating assistant; any vehicle VIN, customer-name table, or ad body.
4. Dealerships: `New dealership` creates dealership A and dealership B (four contact fields non-empty).
5. Each dealership's `Staff` drawer: bind one account with `username` + display name + temporary password — Staff A into dealership A, Staff B into dealership B. Each dealership is empty, so this first bind is the direct bootstrap bind and the account becomes that dealership's **`OWNER`** (**201**, AUTH-28; the Role column reads `Owner`). The Members Tab then flattens both people, each under one dealership. A **second** bind into a dealership that already has an active owner is no longer a membership: it returns **202** with a join request that the owner approves from `/team` (the Admin page says `Join request sent to the dealership` and the account appears under `Pending accounts`), so use that path, not a second bind, to add a further member.
6. **Failure shape (optional):** binding the same person again to the same dealership while active → in-page `Staff already bound` (`409 DUP_MEMBER`), not a silent second row.

### CL-2 · Dealership A records a vehicle and customer and links them; dealership B cannot see them (00 item 2 · NN-13/14)

1. **Staff A** signs in → lands on **`/dms`**. Top-bar dealership name is dealership A's `dealerLegalName`.
2. **See:** menu DMS / CRM / Leads / Ad compliance, plus the floating assistant button. `Add vehicle` fills one vehicle with spec-required fields (VIN unique in this dealership).
3. Open **`/crm`**: `Add customer` four fields; `Link vehicle` selects that unlinked vehicle in this dealership; after success the list `linkedVehicle` shows year/make/model.
4. **Do not see:** Admin menu; dealership B vehicles or customers; other-dealership VINs in the link-vehicle dropdown.
5. **Sign out**, **Staff B** signs in → `/dms`, `/crm`.
6. **See:** empty tables or only dealership B's own data (`No vehicles match.` / `No customers match.` if none were created).
7. **Do not see:** the VIN, customer, or link Staff A just recorded. Deep link `/dms?vehicleId=<dealership-A-id>` must not expose dealership A fields (backend 404, frontend `Vehicle not found` / empty detail — not treated as a dealership B vehicle).

### CL-3 · Admin hitting the vehicle API is rejected (00 item 3)

1. **Admin** is signed in. Change the address bar to **`/dms`** (and `/crm` `/leads` `/ads`).
2. **See:** the guard immediately sends them back to **`/admin`**; the vehicle table is not rendered.
3. **Do not see:** VIN, purchase cost, customer phone.
4. Keep a second terminal (still using the Admin JWT): `GET {Gateway}/api/v1/vehicles` → **403** `FORBIDDEN`, body **must not** contain `vin` / cost or other business fields (14). Do not use "frontend hid the button" as the only evidence.

### CL-4 · Missing price or finance missing APR is blocked (00 item 4 · NN-15)

1. **Staff A** opens **`/ads`** and selects the CL-2 vehicle. With no listing row this is an empty draft (`Select a vehicle to start.` / blank form), **not** a Failed empty table.
2. Write a **CASH** ad: dealership name present but **no asking price in the body** → `Save draft` → `Run check`.
3. **See:** right-pane overall status **Blocked**; `ruleFindings` include a price-class hard miss; `Run check` can finish (HTTP **200**, not 4xx).
4. **Do not see:** **Passed**; the right side must not say it passed. The network panel **must not** show a browser request to `/internal/v1/ad-check` (Blocked **does not call AI**, see BE-09).
5. Change `adKind=FINANCE`, add a price but still **no APR** → check again → still **Blocked** (`FINANCE_APR_MISSING`), still no AI call.

### CL-5 · Real ad copy goes through real AI once (00 item 5 · NN-15/18)

1. Still on **`/ads`** (**must be cloud + real GitHub component**; stubs must not impersonate S2/S3).
2. Write copy that should pass the fixed checklist (dealership name, contact, price, condition wording, year; FINANCE includes APR), `Run check`, wait ≤15s.
3. **See:** after a successful AI response, overall status is **Passed** (soft findings and AI notes do not veto it); `aiStatus` is not `SKIPPED`; `aiNotes` or the summary can **point out missing/risk items** (spec: a real call that can identify missing items).
4. **Do not see:** timeout/failure painted as Passed. If the model is down: right pane **AI unavailable**, check row already persisted (GET listing is still `AI_UNAVAILABLE`), **do not** treat `Mark ready` / `Export TXT` as a pass.

### CL-6 · After a price change the old check cannot export (00 item 6)

Spec / 00: changing vehicle price, condition, or ad body voids the old check. In class, **changing the asking-price digits in the ad body** is the most stable path (increments `contentVersion`; 14 explicitly voids).

1. When **Passed** and versions match, `Mark ready` should become Ready; then `Export TXT` can download plain text (dealership public four fields + vehicle public fields, **no purchase cost, no customer**).
2. `Save draft`: **change the price number in the body** (or change `conditionCode` and return to the ads page) → right pane becomes **Stale** (Stale is only "previously Passed, then invalidated").
3. Click `Mark ready` / `Export TXT` again: **see** `Check is stale. Run check again` (`409 CHECK_STALE`) or `Check has not passed` (`409 NOT_PASSED`).
4. **Do not see:** a successful export using the old check file / old `lastCheckId`. Must `Run check` again and still be **Passed and not Stale** before export.

---

## 3. Backend use-case table (NN-19)

All APIs go through Gateway `/api/v1/**`. Staff tenant comes only from JWT `sub` (the username) → **active membership** (15); **ignore** client `dealerId`. Cross-dealership resources are **404 not 403**. Error body `{code,message}`; no stack/SQL/raw model text.

| ID | Name | Steps (who / which call) | Expect | Not |
|---|---|---|---|---|
| **BE-01** | Cross-dealership 404 | Staff A uses dealership B `vehicleId` / `customerId` / `listingId` for GET/PATCH/check | **404** `NOT_FOUND`; no VIN/cost/customer fields | **403** (anti-probing); 200 empty object that still carries the other dealership's data |
| **BE-02** | No membership | `Dealer.User` JWT, 0 `membership.active=1` rows (after unbind) | business APIs **403** (signed in, no dealership); `GET /me`: `role=Dealer.User`, `dealerId=null` | 401 (does not look unsigned-in); still returns dealership A lists |
| **BE-03** | SOLD lock | After in-stock `POST .../sell` succeeds as a pair, `PATCH` purchase fields (make/model/year/vin/source/cost/addedOn/repair/carfax) | **409** `SOLD_LOCKED`; purchase values in the database unchanged | use PATCH to change `status`/`soldOn`; sell again after sold and overwrite the original sale |
| **BE-04** | Duplicate VIN | Same dealership `POST /vehicles` again with the same VIN | **400** `VIN_DUP` | same VIN across dealerships is wrongly rejected; 200 duplicate rows |
| **BE-05** | Link-vehicle rules | `PUT /customers/{id}/vehicles/{vehicleId}`: ① same dealership + not taken (in stock or sold) → 200; ② already linked → **409** `VEHICLE_ALREADY_LINKED`; ③ cross-dealership id → **404** `NOT_FOUND` | one vehicle one customer (V1 unique key); one customer many vehicles allowed | client `dealerId` links to another dealership; a linked sold vehicle linked again; cross-store returned as 400 |
| **BE-06** | Sold cannot unlink | After linked and `SOLD`, `DELETE /customers/{id}/vehicles/{vehicleId}` | **409** `SOLD_LOCKED`; association remains (15: sale record not erased) | 204 then the sale association disappears. In-stock unlink should still be **204** + audit `UNLINK` |
| **BE-07** | `CHECK_STALE` | listing was Passed; after PATCH body/type/medium (or handbook-specified condition change) `POST .../ready` or `.../exports` | **409** `CHECK_STALE` (lastCheck version ≠ listing) | still 200 export; mark Blocked-then-edited copy as Stale (should be Needs AI) |
| **BE-08** | `AI_UNAVAILABLE` is not Pass | fixed rules passed, AI timeout/failure | HTTP **502** `AI_UNAVAILABLE`; `compliance_check` **already written** `recommendation=UNAVAILABLE`; `checkStatus=AI_UNAVAILABLE` | 200 + Passed; skip persist but let UI treat as pass; browser treats as Pass |
| **BE-09** | Blocked does not call AI | after hard miss (missing price / FINANCE missing APR / empty draft) `POST .../checks` | **200**; `recommendation=BLOCKED`, `aiStatus=SKIPPED`; core **does not** call Gateway `POST /internal/v1/ad-check` | use 4xx for missing price; Blocked still hits the model |
| **BE-10** | Ready/export only Passed and not Stale | call ready and export in Blocked / Needs AI / AI unavailable / no check / Stale | if not "current Passed and versions match" → **409** `NOT_PASSED` or `CHECK_STALE`; only the qualified path → ready 200, export **200** `text/plain` | Stale still READY; export includes purchase cost or customer |
| **BE-11** | Audit has no full PII | after changing customer phone/email/address `GET /audit?entityType=CUSTOMER&entityId=`; link/unlink `CUSTOMER_VEHICLE` | who/what/when present; `fieldSummary` has **no** full phone, email, or address; cross-dealership entity 404 | Admin querying `VEHICLE`/`CUSTOMER` returns a business summary |
| **BE-12** | Assistant at most 5 cards and read-only | Staff A `POST /assistant/ask`; Admin hits the same URL | staff: **200**, `cards.length≤5`, cards have no phone/email/address, ids must fall in this dealership's retrieval set; **do not write** vehicle/customer/listing/check tables. Admin: **403**. Model down: 200 + `summaryAvailable=false`, cards may still exist | 6+ cards; assistant changes inventory; treat AI failure as business 502 Pass |

### NN-19 extras (often asked in class / PPT)

| ID | Name | Expect |
|---|---|---|
| **BE-13** | Admin hitting business URLs | `/vehicles` `/customers` `/listings/**` `/audit` `/assistant/ask` → **403** `FORBIDDEN` (15 §2.4), body has no business fields; the admin reads audit only through `/admin/audit` (14 §9.2) |
| **BE-14** | Bypass Gateway | browser or no internal header hitting core `8081`, ai `8082`, `/internal/v1/**` → fail (no CORS / **404**, 15). Gateway + user JWT `/api/v1/**` is the product entry |
| **BE-15** | Sell as a pair | missing either `soldOn`/`soldPrice` → **400** `SOLD_PAIR_REQUIRED`; price `≤0` → 400. Ignore PATCH of sale fields |
| **BE-16** | Ignore client `dealerId` | Staff A creates a vehicle while spoofing dealership B `dealerId` in body/query/header | still written to **dealership A**; cannot switch dealerships via parameters |

---

## 4. Frontend use cases (align 13 routes and copy)

UI is English. Failures **must not look like empty tables**. Optimistic lock `409 VERSION_CONFLICT` → `Refresh and retry`.

| ID | Name | Steps | Expect to see | Expect not to see |
|---|---|---|---|---|
| **FE-01** | Guard `/login` | unsigned-in open `/dms` | go to `/login`, email/username/phone + password form and `Create account` link | business tables or direct access to core |
| **FE-02** | Guard `/admin` | Staff A opens `/admin` | sent back to `/dms` | Dealerships table, bind-staff buttons |
| **FE-03** | Guard `/dms` | Admin opens `/dms` | sent back to `/admin` | vehicle table |
| **FE-04** | Guard `/crm` | Admin opens `/crm` | sent back to `/admin` | customer four-field table |
| **FE-05** | Guard `/ads` | Admin opens `/ads` | sent back to `/admin` | ad form / five states |
| **FE-06** | Guard assistant | Admin opens `/assistant` (retired route) and browses `/admin` | sent back to `/admin`; no floating assistant button | Ask, resource cards |
| **FE-07** | Admin dual Tabs | Admin on `/admin` | one route, two Tabs: Dealerships (Name, Contact, Staff count, Actions; filter dealership name; `New dealership`); Members (Username, Dealership, Role, Contact, Sign-in, Status, Actions — design/12; filter username; data = dealer list + each dealer's members, **no** invented `/admin/members`). Staff / Unbind use the same API set | second Admin sub-route; Vehicles tab |
| **FE-08** | Unlink second confirmation | Staff A clicks `Unlink` on `/crm` detail | `ConfirmDialog` first; cancel sends no request; confirm then `DELETE .../vehicles/{vehicleId}`. Sold: `Sold vehicles cannot be unlinked`. In stock: list Linked vehicle clears | click-to-delete; empty PUT pretending to unlink; copy still says "not provided yet" even though 14 DELETE exists |
| **FE-09** | Empty / error / loading states | walk all five pages and the assistant widget through loading, empty list, API failure, no access | copy follows 13 §10: e.g. `Loading vehicles…` / `No vehicles match.` / `Could not load vehicles.` / `You do not have access to DMS.`; ad AI failure uses the right pane **AI unavailable** | paint 403/502 as empty tables; paint AI failure as Passed |
| **FE-10** | Assistant failure English | Floating assistant panel on any staff page: model down but HTTP 200 (`summaryAvailable=false`, cards still present); whole-page 5xx/network failure | summary area fixed **`Smart summary unavailable`**; whole-page failure **`Could not ask assistant`**; cards ≤5, read-only, navigate `/dms` `/crm` `/ads` | document 10 Chinese wording; phone/email/homeAddress on cards; mutate data on this page |

FE-01–FE-06 match the menu: Admin **renders** Admin only; staff **renders** the four business pages only. Unauthorized access is blocked by the route first, not by hiding buttons.

### Iteration-3 acceptance (DLR-01–DLR-07, AD-18)

Acceptance for the 2026-12-07 client request is in [requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md](../requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md) §6. The automated cases are `playwright/tests/api/admin-dealer-profile.spec.ts`, `playwright/tests/ui/admin-dealers.spec.ts` and the `platform` project files `compliance-custom-rules.platform.spec.ts` and `admin-rules.platform.spec.ts`. Questions Q1–Q7 were ruled on 2026-12-07 as the defaults in that document. DLR-A7 also verifies that Platform Admin retains the admin-only audit values while Owner and Manager Activity responses redact them, including `previous` values from older rows.

---

## 5. Three Reviews: which items must be live-demoed (align 08 + cloud demo)

Align [08](08-DevOps-and-Implementation.md) Sprint definition of done and [11](11-Requirements-Governance-and-Agile.md) NN table. Each person must present their own running evidence; one person must not present everything.

| Review / Sprint | Definition of done (08) | Must demo live | Matching IDs | Environment |
|---|---|---|---|---|
| **Review 1 · Sprint 1** | four repos build independently; architecture diagram; two roles in the JWT | four repos, four pipelines can ship ai-service alone; requests go through Gateway only, direct access fails; explain figure 07; login issues `Platform.Admin` / `Dealer.User` tokens. **Local is allowed.** Two-dealership data and a real ad run are not required | NN-01, NN-02, NN-03; evidence toward BE-14 | **local allowed** |
| **Review 2 · Sprint 2** | **On Azure** sign-in → Gateway → record one vehicle → **real AI** scans one ad; no plaintext secrets | open web over cloud HTTPS; password sign-in; record one vehicle on `/dms` via Gateway; `/ads` runs **CL-4** (Blocked does not call AI) + **CL-5** (real model); the stack exists as `deploy/terraform` and was applied, not clicked together in the portal; release is the documented operator commands with human approval; KV with no secrets in the repo; core/ai unreachable from a browser | NN-04–07, NN-08–11, NN-15/18 (S2+); CL-4, CL-5; BE-08, BE-09 | **must be cloud** |
| **Review 3 · Sprint 3** | two-dealership isolation, CRM links, three-kind checklist ads, export, audit; freeze features | **CL-1–CL-6 full set in the cloud**; CASH / FINANCE / LEASE checklist at least once each (FINANCE missing APR still Blocked; LEASE has statement/APR per 15 pseudocode); `/crm` link + Unlink confirm; export TXT; DMS/CRM drawer audit (no full PII); floating assistant this-dealership Q&A, at most 5 read-only cards. Customer walkthrough signed (NN-20) | NN-12, NN-13, NN-14, NN-16, NN-17, NN-19/20; CL-1–6; BE-01–BE-16; FE-01–FE-10 | **must be cloud** |

### Local-only cannot pass Sprint 2 / 3 acceptance

- Sprint 1: the five local processes and the localhost Gateway **may** pass Review 1 (15: do not force a subscription just for Review 1).
- Sprint 2 / 3: **local HTTP only, local stub AI, or "cloud opened empty Containers while business still hits localhost" all fail.**
- Review 2 must not treat "local HTTP" as a cloud security item (15). No plaintext secrets, HTTPS, and Key Vault references must be pointed out to judges on the **Azure demo resource group**.
- Review 3 isolation / export / audit / assistant must hit **the same cloud Gateway**; do not switch back to a local database "because the cloud has no data".

---

## 5a. Extension cases EXT-01–EXT-22 ([21](21-Feature-Extensions.md))

Manual checks through the gateway (local or cloud). Ids and codes follow [14](14-Backend-API-Contract.md).

| Case | Steps | Expected |
|---|---|---|
| **EXT-01** VIN decode | Signed out on `/`, decode `1HGCM82633A004352`; then on `/dms` **Add vehicle**, decode the same VIN; then a VIN containing `I`; then `GET /api/v1/vehicles` without a token | Facts shown on `/`; the form gets make, model, year, and shows body class, engine, country, manufacturer as reference; nothing saved before `Save`; `I` → "VIN must be 17 letters or digits, without I, O or Q."; vehicles without a token → 401 |
| **EXT-02** Lead | Staff A: **Add lead** with a new customer (four fields), an in-stock vehicle, owner, and a note; set `CONTACTED` with a past follow-up date; then `LOST` without and with a reason; add a note | Customer appears on `/crm`; first note shown; list shows overdue (red) and the **Overdue only** filter returns it; no reason → "A lost lead needs a reason"; with reason → read-only drawer; note still accepted; further PATCH → `409 LEAD_CLOSED`; audit `CREATE` / `UPDATE` / `NOTE` with no note text |
| **EXT-03** Lead isolation | Staff B `GET /api/v1/leads/{A's id}`; admin `GET /api/v1/leads`; create a lead with a sold vehicle id | 404; 403; `400 WRONG_DEALER_OR_SOLD` |
| **EXT-04** Work order | On an in-stock vehicle: add a work order with an assignee, `Start`, try `Sell`, then `Done` with note and cost 150; PATCH the done order; sell; add a work order on the sold vehicle | List column shows 1; sell → `409 WORK_ORDERS_OPEN`; after done `repairCost` +150 with a `VEHICLE` `UPDATE` audit row and the column back to —; PATCH → `409 WORK_ORDER_CLOSED`; sell succeeds; new order → `409 SOLD_LOCKED`; Staff B on A's ids → 404 |
| **EXT-05** Self sign-up | `/register` with username, name, email and phone, and password; then sign in with the email, the username, and the phone in turn | Each lands on `/no-access`; business APIs → 403; duplicate username/email/phone → 409 `USERNAME_TAKEN`, `EMAIL_TAKEN`, or `PHONE_TAKEN` (one code per field, with `fieldErrors`) copy |
| **EXT-06** Binding | Admin → Members → **Pending accounts** → **Add to dealership** for `newuser`, no password | `newuser` signs in with the original password and lands on `/dms`; the pending list no longer shows it |
| **EXT-07** Sign-in name rules | Register with neither email nor phone, a digits-only username, malformed email/phone, and a duplicate username; sign in with a phone written with spaces and dashes | Invalid registration → 400; duplicate → 409; the formatted phone signs in; wrong password → 401 `Invalid sign-in name or password` |
| **EXT-08** Photo upload | Staff A uploads a 1 MB JPEG, a PNG, a 3 MB file, and a text file renamed `.jpg` to an in-stock vehicle; then an 11th photo | First two appear as thumbnails; 3 MB → "Photo must be 2 MB or smaller."; fake JPEG → 415 copy; 11th → 400 |
| **EXT-09** Photo enhance | Select the JPEG, **Auto fix**, toggle Original / Enhanced, then **Sharpen** | Enhanced differs and is at most 1600 px on the long edge; original unchanged; Sharpen replaces the enhanced copy; audit `VEHICLE_PHOTO` `UPDATE` |
| **EXT-10** Photo isolation and delete | Staff B `GET /api/v1/vehicles/{A's id}/photos/{photoId}/content`; Staff A deletes a photo | B → 404; after delete the thumbnail disappears and its content → 404; admin on any photo URL → 403 |

EXT-11–EXT-19 (listing details, payments and bill of sale, reports and dashboard, buyer site, buyer-site limits, owner, manager and sales, audit logs, sign-in audit, sales restrictions) are listed in [21](21-Feature-Extensions.md) §9 Acceptance. They are also automated in `playwright/tests/api/` (`vehicle-details-payments`, `reports`, `buyer-site`) and `playwright/tests/ui/` (`dms-details-payments`, `dashboard-reports`, `shop-disclaimer`); the buyer-site cases that need a passed check skip when the AI service is down.

EXT-20–EXT-22 (vehicle sharing and the dealer community) are listed in [21](21-Feature-Extensions.md) §10 and automated in `playwright/tests/api/` (`vehicle-share`, `community`) and `playwright/tests/ui/` (`vehicle-share`, `community`); the share cases that need a listed vehicle skip when the AI service is down.

INV-01–INV-03 (DMS-21 shared inventory) come from the same 2026-12-07 change request and are automated in `playwright/tests/api/shared-inventory.spec.ts` and `playwright/tests/ui/dms-shared-inventory.spec.ts`:

| Case | Steps | Expected |
|---|---|---|
| **INV-01** Other dealerships | Manager of A opens `/dms` → **Other dealerships**; filters by dealership, status and B's VIN; calls `GET /api/v1/vehicles/shared` | B's in-stock and sold vehicles are listed with B's name and View as the only action; none of A's; deleted vehicles and inactive dealerships never appear; no `purchaseCost`, `repairCost`, `source`, `sourceOther`, `acquiredFromName`, `acquiredFromAddress`, `soldPrice`, `soldToName` or `soldBy` key in the response |
| **INV-02** Sales and admin refused | Sales of A opens `/dms` and calls the shared list; the admin calls it | Sales sees no switch and gets **403** `Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.`; admin → **403** |
| **INV-03** Own routes still isolated | Manager of A calls `GET /api/v1/vehicles/{B's id}` (and its photos, PATCH, DELETE) | **404**, as before |

INV-04 (DMS-22 vehicle view) comes from the same change request and is automated in `playwright/tests/api/shared-inventory-photos.spec.ts` and `playwright/tests/ui/dms-vehicle-view.spec.ts`:

| Case | Steps | Expected |
|---|---|---|
| **INV-04** Vehicle view | Owner of A opens **View** on an own vehicle with two photos, switches the thumbnail and presses Escape; opens **View** on an own vehicle without photos and presses **Close**; opens **Other dealerships** → **View** on B's vehicle; Sales of A and Owner of A (on an own vehicle) call `GET /api/v1/vehicles/shared/{id}/photos` and its content route | Own: every field including source, acquired-from, purchase and repair cost, the large photo and clickable thumbnails, the `No photos` placeholder without photos; the pop-up closes on Escape and Close and its object URLs are revoked. B's: the restricted fields with B's name, phone, e-mail and address and B's photo, no cost, source, acquired-from or sale field or value. Shared photo API: oldest first without `uploadedBy`, bytes unchanged with `Cache-Control: no-store`; Sales → **403**; own, deleted or unknown vehicle and another vehicle's photo → **404** |

VIEW-PRINT-01–03 (DMS-29 vehicle sheet) come from the 2026-12-14 change request (`requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md`, [21](21-Feature-Extensions.md) §14) and are automated in `playwright/tests/ui/dms-vehicle-view.spec.ts`:

| Case | Steps | Expected |
|---|---|---|
| **DMS-29 / VIEW-PRINT-01** Print an own vehicle | Owner of A opens **View** on an own vehicle with every listing field, presses **Print**, then previews print media | **Print** sits beside **Close** and calls `window.print()` once; the printed page shows only A's name and the VIN, year, make, model, list price, stock number, mileage and fuel type; no photo, cost, source or other pop-up field, and none of the app page |
| **DMS-29 / VIEW-PRINT-02** Missing values | Owner of A prints a vehicle without list price, stock number, mileage or fuel type | Those four lines print `Not recorded` |
| **DMS-29 / VIEW-PRINT-03** Another dealership's vehicle | Owner of A opens **Other dealerships** → **View** on B's vehicle and previews print media | The sheet carries B's name, not A's, with B's vehicle values |

INV-05 (DMS-23 row photo: open the inventory list; rows with photos show a thumbnail, rows without show the placeholder, in My inventory and in Other dealerships) comes from the 2026-12-07 change request (`requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md`, [21](21-Feature-Extensions.md) §11) and is automated in `playwright/tests/api/vehicle-cover-photo.spec.ts` and `playwright/tests/ui/dms-row-photo.spec.ts`.

CUS-01–CUS-03 (CRM-17 customer export, CRM-18 customer ID documents) come from the same change request and are automated in `playwright/tests/api/customer-export.spec.ts`, `playwright/tests/ui/crm-export.spec.ts`, `playwright/tests/api/customer-attachments.spec.ts` and `playwright/tests/ui/crm-attachments.spec.ts`:

| Case | Steps | Expected |
|---|---|---|
| **CRM-17 / CUS-01** Customer export | The dealership Owner opens `/crm` and chooses **Export CSV**; a Manager and a Sales member open `/crm` and call `GET /api/v1/customers/export` | The Owner downloads `customers-<yyyy-MM-dd>.csv` with every active customer (no deleted customer, no other dealership's), the active linked vehicles, quoted cells and `'`-prefixed formula cells, and one `CUSTOMER` / `EXPORT` audit row with `{ count }` only; the Manager and Sales member see no button and get 403 `Only the dealership owner can do this.`. Automated in `playwright/tests/api/customer-export.spec.ts` and `playwright/tests/ui/crm-export.spec.ts` ([21](21-Feature-Extensions.md) §11) |
| **CRM-18 / CUS-02** Customer ID documents | A Sales member adds a customer with an ID image in **ID documents**; the Sales member reopens the customer and calls the list, download and delete routes; the Owner opens the customer, downloads the file and deletes it | The file uploads after the customer is saved and the page says `Customer added. 1 file uploaded.`; the Sales member sees `Only the owner can view uploaded ID documents.` and no list, and the API answers 403; the Owner sees the file, downloads the same bytes and deletes it; the `CUSTOMER_ATTACHMENT` / `CREATE` and `DELETE` audit rows carry `{ customerId, attachmentId, contentType, sizeBytes }` and no file name; another dealership's or a deleted customer → 404. Automated in `playwright/tests/api/customer-attachments.spec.ts` and `playwright/tests/ui/crm-attachments.spec.ts` ([21](21-Feature-Extensions.md) §11) |
| **CRM-18 / CUS-03** ID document limits | Upload a 6 MB file, a text file named `.png` and a fourth file to one customer | Each → 400 `VALIDATION` with a `file` field error; the form refuses a wrong type or a file over 5 MB before upload. Automated in the same specs |


CRM-19, CRM-20 and DMS-24 through DMS-26 come from the 2026-12-09 owner feedback (`requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md`, [21](21-Feature-Extensions.md) §13):

| Case | Steps | Expected |
|---|---|---|
| **CRM-19 / CRM-01–CRM-04** Customer status | Add a customer as **Test drive** without a car and as **Purchased** with an in-stock car; patch the status, then patch without it; filter the list by status; sell a car in DMS to a Test drive customer | Purchased requires the car and links it; a new customer requires a status in the form; an omitted status keeps the stored one; an unknown status → 400; the list shows the status and filters by it; the sale makes the buyer `PURCHASED`; another dealership's customer → 404. Automated in `playwright/tests/api/customer-status.spec.ts` and `playwright/tests/ui/crm-list.spec.ts` |
| **CRM-20 / CRM-04–CRM-05** Customer view | The Owner opens **View** on a customer, then closes it with Close, the overlay and Escape; a Sales member opens **View** | Read-only pop-up with name, status, contact fields, notes, linked vehicles, leads, and ID document names for the Owner; the Sales member sees `Only the owner can view uploaded ID documents.`. Automated in `playwright/tests/ui/crm-view.spec.ts` |
| **DMS-24 / DMS-32 / SALE-01–SALE-02** HST and total | Type a sold price and pick a per-sale tax rate in the sell pop-up and sell; read the vehicle, payment ledger and sales report | The pop-up shows the configured default or picked tax rate and **Total cost for customer**; the vehicle stores `soldHstRate`, `soldHst` and returns `soldTotal`; the balance due is against the total; gross profit and revenue stay pre-tax. Automated in `playwright/tests/api/vehicle-sale-tax-return.spec.ts`, `playwright/tests/api/vehicle-details-payments.spec.ts` and `playwright/tests/ui/dms-sale-return.spec.ts` |
| **DMS-25 / RETURN-01–RETURN-04** Return to inventory | A Manager returns a sold vehicle with a reason; retry with no reason, `OTHER` without a note, a stale version, an in-stock vehicle and a vehicle with payments; a Sales member and another dealership try | The vehicle is `IN_STOCK` with sale fields cleared, the buyer unlinked and the sale listed under **Sale returns** with `VEHICLE`/`RETURN` audit; the refusals are 400 `VALIDATION`, 409 `VERSION_CONFLICT` and 409 `PAYMENTS_RECORDED`; Sales sees no action and gets 403; another dealership → 404. Automated in `playwright/tests/api/vehicle-sale-tax-return.spec.ts` and `playwright/tests/ui/dms-sale-return.spec.ts` |
| **DMS-26 / INV-06–INV-07** Shared inventory for a sales member | The Owner ticks **Other dealerships' inventory** for a Sales member on Team › Members, then clears it; a Sales member tries to set it; the Owner tries it on a Manager | The Sales member gets the DMS switch and the shared routes, then loses them; the Owner and Managers show `Always`; Sales → 403; a non-sales target → 400 `VALIDATION`. Automated in `playwright/tests/api/shared-inventory.spec.ts` and `playwright/tests/ui/dms-shared-inventory.spec.ts` |

DMS-27 through DMS-30 come from the 2026-12-14 change request (`requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md`, [21](21-Feature-Extensions.md) §14):

| Case | Steps | Expected |
|---|---|---|
| **DMS-27 / RPT-01–RPT-07** Sales report for a date range | Sell vehicles on dates inside and outside a range; `GET /vehicles/report/sales?from=&to=`; then send only `from`, `from` after `to`, a range with `period`, and `period=CUSTOM`; on **Sales report** pick **Custom range**, enter **From** and **To** and press **Apply** | `period` is `CUSTOM` with the given `from`/`to`; totals and the salespeople table count only sales with `soldOn` in the range (both ends inclusive); each refusal is 400 `VALIDATION` naming the field; the page heading reads `Sales from <from> to <to>` with the range figures, and a refused range shows its message without clearing the rest of the page; the Dashboard keeps only the presets. Automated in `playwright/tests/api/reports.spec.ts` and `playwright/tests/ui/dashboard-reports.spec.ts` |
| **DMS-28 / RPT-PRINT-01–RPT-PRINT-03** Print the sales report | Open **Sales report**; wait for it to load; view it as print media; click **Print** | **Print** is disabled while loading and enabled after; the printout starts with the dealership name and `Period: <period> (<from> to <to>)`, then the report, without the side menu, top bar, period select or **Print**; **Print** opens the browser print dialog (`window.print()`). Automated in `playwright/tests/ui/dashboard-reports.spec.ts` |
| **DMS-30 / DMS-33–DMS-34 / INVOICE-01–INVOICE-06** Named fees and balance | Sell for 20,000 with named fee lines, a discount and an amount received; sell without fee lines; send invalid fee lines, an oversized discount, an over-total amount and a missing payment method; return the sale | The invoice lists each named fee line, discount and stored HST rate; the ledger, invoice and bill of sale show the same amount received and balance due; each refusal is `400 VALIDATION` on the relevant field, and a return with recorded payments is `409 PAYMENTS_RECORDED`. Legacy office fees are read as one `Office fee` line. Automated in `playwright/tests/api/vehicle-invoice.spec.ts` |
| **DMS-30 / DMS-33–DMS-34 / INVOICE-07–INVOICE-10** Printable invoice and Sell pop-up | The Owner opens **Open printable invoice** from a sold vehicle's drawer; a Sales member opens the same invoice; a sale to an **Other** buyer; the **Sell** pop-up with named fees, discount and amount received | The invoice shows the company block with the GST/HST number, Bill to with the buyer's name, address and phone, `INV-{yyyyMMdd}-{id}`, the sold date as date and due date, `Due on receipt`, the vehicle line and one line for each named fee, subtotal, discount, stored-rate HST, total, payment, balance due and the tax summary, with **Print** and **Back to vehicle**; the Sales member's copy has no Payment or Balance due; the Other buyer is billed by the typed name; the Sell pop-up previews the rate, total and due balance and refuses invalid fee, discount or payment input. Automated in `playwright/tests/ui/dms-invoice.spec.ts` and `playwright/tests/ui/dms-sell.spec.ts` |

SHOP-11 comes from the same change request ([21](21-Feature-Extensions.md) §14); the cases that need a listed vehicle (SRC-02, SRC-03, SRC-05) are tagged `@serial`, so they run one at a time after the parallel run, and skip when the AI service is down:

| Case | Steps | Expected |
|---|---|---|
| **SHOP-11 / SRC-01** Anonymous, blank search | Without a token, `GET /api/v1/public/vehicles` with no `q`, an empty `q`, a blank `q` and a word no vehicle has | 200 `[]` each time |
| **SHOP-11 / SRC-02** Search across dealerships | List a 2021 Toyota `{model}` at A and a 2019 one at B; also a draft-only and a listed-then-sold one at A; search `toyota {MODEL}`, `2021 {model}` and `{model} Honda` | Both listed vehicles, newest first, each with its dealership's `dealerId`, `slug` and `legalName`, no VIN; the draft and the sold vehicle never appear; the year narrows to A's vehicle; an unmatched word returns nothing |
| **SHOP-11 / SRC-03** Inactive dealership | List a vehicle at a new dealership, search it, then deactivate the dealership | Found while active, not found after |
| **SHOP-11 / SRC-04** Search box and empty state | Open `/shop` signed out; search a model no vehicle has; press **Clear search** | **Search vehicles** sits above the dealership list; `No vehicles match your search.` replaces the list; clearing brings the dealership list back |
| **SHOP-11 / SRC-05** Results with their dealership | Search a listed vehicle's make and model on `/shop`; follow its dealership link | The card shows the dealership linked to `/shop/{slug}` and **View details** to `/shop/{slug}/vehicles/{id}`, without **Ask about this vehicle**; the link opens the dealership page. The Dashboard **Open buyer site** link opens `/shop` in a new tab |

Automated in `playwright/tests/api/buyer-site.spec.ts`, `playwright/tests/ui/shop-search.spec.ts` and `playwright/tests/ui/dashboard-reports.spec.ts`.

DMS-31 through DMS-37, CRM-21 and CRM-22 come from the 2026-12-15 change request (`requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md`, [21](21-Feature-Extensions.md) §15) and the external review of the same day. Automated coverage is in `playwright/tests/api/vehicle-title-test-drive.spec.ts`, `playwright/tests/api/vehicle-fees-tax-balance.spec.ts`, `playwright/tests/ui/deals.spec.ts`, and the updated `vehicle-invoice`, `dms-sell`, `dms-invoice`, `dms-form` and `dms-shared-inventory` specs. The suite had not been run at the time of writing: the environment that produced these changes had no .NET SDK, so neither the backend build nor the suite could execute there.

| Case | Steps | Expected |
|---|---|---|
| **DMS-31 / TITLE-01–TITLE-04** Purchase title and the Condition list | Add a vehicle without a title, then with `AS_IS`; open an older record saved before the title existed; open the Condition select on the form and then the Condition filter; sell the vehicle and edit it again | The create is refused with 400 `VALIDATION` on `titleStatus` and the form shows `Required`; the saved vehicle carries `titleStatus` in its detail, its View pop-up and the `CREATE` audit; the older record shows `Not recorded` and still saves; the form's Condition select offers Certified, As is and Irreparable only, while the filter still offers Unfit; the sold vehicle's **Title** select is disabled and a PATCH that changes it answers 409 `SOLD_LOCKED` |
| **DMS-31 / TITLE-05–TITLE-07** Sell title and its correction | Sell a vehicle bought `AS_IS` with sell title `CLEAN`; as the Owner change it to `REBUILT` on the Deal page; as a Sales member try the same; send the change for an in-stock vehicle and with a stale `version` | The sale stores `soldTitleStatus` `CLEAN` while `titleStatus` stays `AS_IS`, and the `SELL` audit carries both; the Owner's change answers 200 with a `VEHICLE`/`UPDATE` audit row holding the old and new title, and an unchanged title writes no row; the Sales member gets 403 and sees the title as text; an in-stock vehicle is 400 `VALIDATION` on `titleStatus` and a stale version is 409 `VERSION_CONFLICT` |
| **DMS-32 / TAX-01–TAX-07** Tax rate picked per sale, federal and provincial tax apart | Read `GET /vehicles/sales-tax`; sell for 20,000 at 5%; sell at the configured rate without sending `hstRate`; sell 1,000 at 14.975% and at 0%; sell 10,240.90 at 5%; send 1.3%, 130%, 14.3% and a negative rate; in the Sell pop-up pick QC 14.975% and sell 20,000; open a sale recorded before the rate was stored | The response carries `name`, `rate` 0.13 and the eight provincial `rates`; the 5% sale stores `soldHstRate` 0.05 and `soldHst` 1,000.00; the omitted rate stores the configured one; 14.975% is stored as exactly 0.14975; 10,240.90 at 5% is 512.045 and rounds half away from zero to 512.05 on both sides, because the browser previews in whole cents like the server; every rate that is not offered is 400 `VALIDATION` on `hstRate` and leaves the vehicle `IN_STOCK`; the pop-up's **Tax rate** is a select starting at 13% with no box to type a rate, and the QC sale previews and stores HST 2,995.00; the older sale shows its HST with no rate beside it; the rate shows beside the HST in the drawer, the View pop-up and the invoice's tax summary. TAX-06: a BC sale of 20,000 stores `soldTaxLines` GST 1,000.00 and PST 1,400.00; a QC sale of 10,240.90 stores GST 512.05 and QST 1,021.53, `soldHst` 1,533.58, and the ledger's balance is against that total. TAX-05/07: the QC sale previews **GST amount** $1,000.00 and **QST amount** $1,995.00 with no HST line, the drawer shows both, and the invoice prints a GST and a QST totals row, `GST + QST` on the line items and one tax-summary row each (`playwright/tests/ui/dms-sell.spec.ts`, `playwright/tests/ui/dms-invoice.spec.ts`) |
| **DMS-33 / FEE-01–FEE-05** Named fee lines | Sell for 20,000 with `Extended warranty` 499.00 and `Winter tires` 850.00 at 13%; sell with no fees; send 21 lines, a blank name, a 61-character name and a sub-cent amount; send a discount above price + fees; open the invoice; return the vehicle to inventory | HST 2,775.37 on 21,349.00 and total 24,124.37, `soldFeeTotal` 1,349.00 and `soldFees` in the order entered; with no fees `soldFeeTotal` is null and the DMS-24 numbers are unchanged; each refusal is 400 `VALIDATION` naming `fees`, `fees[i].name` or `fees[i].amount` and leaves the vehicle `IN_STOCK`; the discount refusal names `discount`; the invoice lists each fee as its own line with the vehicle line, and the drawer, View pop-up and bill of sale list them; the return deletes the lines and keeps the total in the `RETURN` audit. A sale recorded before DMS-33 shows one line named `Office fee` carrying its old amount |
| **DMS-34 / DUE-01–DUE-03** Amount received and the due balance | Sell for 20,000 at 13% with 2,000 received by debit; sell with nothing received; send an amount above the total, and an amount above 0 with no method; then try to return a sale that took money | The sale records a 2,000 `DEBIT` payment dated the sold date and the ledger, the invoice and the bill of sale all read a balance of 20,600.00; with nothing received the ledger shows the full total and no payment; the over-total amount is 400 `VALIDATION` on `amount` and the missing method 400 `VALIDATION` on `amountReceivedMethod`, each leaving the vehicle `IN_STOCK`; the return answers 409 `PAYMENTS_RECORDED` until the payment is removed; the pop-up shows the **Due balance** live and refuses an amount above the total before the request |
| **DMS-35 / DEAL-01–DEAL-04** Deal page | Open **Deal** under **Dashboard** as the Owner with one sold and one in-stock vehicle; search a VIN; filter by sell title; change the rows per page; open **View**, **Invoice** and **Bill of sale**; open the page as a Sales member | Only the sold vehicle is listed, with its purchase title beside its sell title, the buyer linked to `/crm?customerId=`, the fee total, the discount, the HST with its rate, the total and who sold it; the search and the sell-title filter narrow the list on the server, so page 2 of a filtered list holds only matching deals, and an empty result reads `No deals match. A vehicle appears here once its sale is recorded in the DMS.`; 10, 50 and 100 rows per page each reload from the server; the three actions open the View pop-up, `/dms/{id}/invoice` and `/dms/{id}/bill-of-sale`; the Sales member sees the sell title as text with no select |
| **DMS-36 / INV-08–INV-09** Other dealerships' list | Open DMS › **Other dealerships**; read the table header; change the rows per page to 50 and 100; use the dealership filter and open **View** | The table has no **Dealership** column; each page size reloads from the server and the pagination matches it, with 100 the highest the server allows; the filter above the table names the dealership and the View pop-up still carries its contact card |
| **DMS-37 / COND-01–COND-03** Sell condition | Sell a vehicle bought `AS_IS` with condition `CERTIFIED`; sell another without stating one; correct it on the Deal page as the Owner and then as a Sales member; filter the Deal page by sell condition | The sale stores `soldConditionCode` `CERTIFIED` while `conditionCode` stays `AS_IS`, and the `SELL` audit carries both; an unstated condition is recorded as the one the vehicle was bought in; the Owner's change answers 200 with a `VEHICLE`/`UPDATE` audit row, the Sales member gets 403 and sees text; the filter is `soldCondition=` on the list, so page 2 holds only matching deals |
| **CRM-22 / TD-01–TD-06** Test drives are their own record | Record test drives of one in-stock vehicle by two customers, and the first customer twice; read the vehicle's and each customer's list; sell the vehicle to a third customer; record a drive on a sold vehicle, for an unknown customer, dated tomorrow and dated before the vehicle was added; read the audit; try the vehicle and the customer from another dealership; open the DMS drawer and the list | All three drives are kept, newest `drivenOn` first, and the vehicle stays `IN_STOCK` with no linked customer, so it sells to the third customer with nothing to unlink; each customer's list covers every vehicle they drove; a customer with no status becomes `TEST_DRIVE` and one who has `PURCHASED` keeps it; the sold vehicle answers 409 `SOLD_LOCKED` and the three bad requests 400 `VALIDATION` naming `customerId` or `drivenOn`; the audit row is `VEHICLE`/`TEST_DRIVE` with the customer, the date and `hasNote`, never the note itself; the other dealership gets 404 on all three routes; the drawer's **Test drives** panel lists the drive and the DMS **Sold to** column stays `—` while the vehicle is in stock |
| **CRM-21 / BUY-01–BUY-04** Buyer not in the CRM, and the test-drive display | Sell with **Add a new customer**, giving the four CRM fields; send `newCustomer` with a missing field; send both `buyerCustomerId` and `newCustomer`; link an in-stock vehicle to a customer in the CRM and read the DMS list, the View pop-up and the drawer; then sell that vehicle to a different customer | The new customer is created with the sale in one transaction, linked to the vehicle, with its own `CUSTOMER`/`CREATE` audit row, and the deal shows them as the buyer; the missing field is 400 `VALIDATION` naming it and creates no customer; both buyers at once is 400 `VALIDATION` on `newCustomer`; while the vehicle is `IN_STOCK` the **Sold to** column and the View pop-up show `—` and the drawer reads `Linked customer (test drive or hold)`; the Sell pop-up offers a buyer select that starts on the linked customer, and selling to another answers 409 `VEHICLE_ALREADY_LINKED` until that link is removed |

### December regression and integration acceptance

The complete December scope is indexed in [21 section 12](21-Feature-Extensions.md#12-december-2026-design-coverage); business flows are in [00](00-Current-Development-Design.md). The cases below supplement existing acceptance, without claiming a new passing run.

| Case | Steps | Required result / existing suite |
|---|---|---|
| CRM-18 / CUS-04 concurrent file limit | Start with two active IDs; send two valid uploads concurrently, then list as Owner | Exactly one 201 and one 400 VALIDATION on `file`; three active files and only the successful CREATE audit. Regression belongs to `playwright/tests/api/customer-attachments.spec.ts` (existing title uses CUS-03) |
| CRM-18 / CUS-05 delayed list and selection | Hold the initial attachment response, finish an upload, then release the old response; repeat while changing selected customer | Successful upload remains listed; previous-customer results and notices never appear for the new customer. `playwright/tests/ui/crm-attachments.spec.ts` (existing titles use CUS-02) |
| CRM-18 partial create failure | Save a new customer with valid and rejected files; retry a failed file after correcting it | One customer remains saved, successes stay stored, each failure is named; retry does not recreate the customer |
| DLR-01 through DLR-07 | Create with registration values, edit a legacy blank record, upload files, search formatted phone and inspect Owner/public responses | Required/normalization/uniqueness rules, entered headcount vs Logins, parent persistence after failed upload, admin-only notes/files and phone matching are preserved; admin-dealer-profile/admin-dealers suites |
| AD-18 dependent operations | Pass an ad, then add/edit/disable/delete a custom rule and try Ready/export/public eligibility again | Old checks are stale; rule scope and BLOCK/REVIEW apply on recheck. Custom-rule platform specs run after ordinary tests |
| SHOP-06 through SHOP-10 | Open eligible detail/share pages, exercise available handoff, then make the vehicle ineligible | Encoded preview and correct page link; no private vehicle fields; no automatic external-post claim; ineligible routes refuse as contracted. Existing vehicle-share API and DMS-share UI specs |
| COMM-10/11 | Filter topics, reply to parent and reply, delete parent, change channels with a response in flight | Required topics and thread identity preserved; deleted thread absent on reload; stale response cannot populate another channel |
| COMM-12 | Submit prohibited content, then exercise provider-unavailable fallback | Violation stores/audits nothing; outage permits posting for moderation. Separately verify ad-check outage cannot pass. Real-provider community cases run in serial project |
| DMS-21 through DMS-23 | Compare own/shared detail and photos as Owner/Manager/Sales; deactivate target/caller; delete cover photo | Guards, restricted DTOs, own-route 404, gallery ordering and fallback agree; existing shared-inventory/photo/cover API and DMS UI suites |

Do not equate source coverage with execution evidence. Report commands, pass/fail/skip counts, runtime blockers and whether cloud/client acceptance was performed.

---

## 6. Explicitly out of scope (anti-regression)

- Do not restore social-provider authentication beyond Google and Firebase, tickets, CSRF sessions, Service Bus, a second database, or a dealership switcher. Buyer `/public/**` routes exist only as design/14 §12a; leads exist only in the design/21 form, with buyer-site inquiries filed as `NEW` leads (SHOP-04).
- Implement acceptance coverage in the existing Playwright API/UI suites; do not create legacy JUnit projects. Exact API behavior follows 14.
- Retired `01`–`06` (including old archived `06-Delivery-and-Test-Plan.md` under [archive/](archive/)) are not current acceptance.

---

## 7. Count check (for the implementation group)

| Group | Count | Primarily serves which Review |
|---|---|---|
| Classroom scripts CL-1–CL-6 | 6 | S2 first CL-4/5; S3 full set |
| Backend BE-01–BE-12 | 12 | NN-19 core; S3 live sample, S2 samples BE-08/09 |
| Backend extras BE-13–BE-16 | 4 | S1 leans BE-14; S3 leans BE-13/16 |
| Frontend FE-01–FE-10 | 10 | S3 guards, five pages and the assistant widget; S2 at least `/login`+`/dms`+`/ads` four states |

| Extension cases EXT-01–EXT-22 | 22 | Manual, after design/21 lands (EXT-11–19 in design/21 §9; EXT-11–16 also automated in Playwright) |

**26 use cases total** (16 backend + 10 frontend), plus 6 classroom scripts and 19 extension cases. The focused manual checks in requirements/analysis/06 (AT-24–28) reuse these flows and are not new implementation features.
