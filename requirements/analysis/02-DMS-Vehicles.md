# 02 DMS Vehicle Management

## 1. Source points (PDF §3)

One record per vehicle, tracked from acquisition through sale.

## 2. Field details

| # | Field | Code | Required | Type | Validation | Source |
|---|---|---|---|---|---|---|
| 1 | Make | `make` | ✅ | Text | 1–50 chars, trimmed | PDF |
| 2 | Model | `model` | ✅ | Text | 1–50 chars | PDF |
| 3 | Year | `modelYear` | ✅ | Integer | 1900 ≤ year ≤ current year + 1 | PDF / Derived |
| 4 | VIN | `vin` | ✅ | Text | 17 chars, upper case, no I / O / Q; **unique within a dealer** | PDF / SCOPE |
| 5 | Car source | `source` | ✅ | Enum | `TRADE_IN` / `AUCTION` / `PRIVATE_PURCHASE` / `OTHER` | PDF ("etc." → OTHER) |
| 6 | Purchase cost | `purchaseCost` | ✅ | Money | ≥ 0, two decimals, CAD | PDF |
| 7 | Date added to garage | `addedOn` | ✅ | Date | Not after today | PDF / Derived |
| 8 | Vehicle condition | `conditionCode` | ✅ | Enum | `CERTIFIED` / `AS_IS` / `UNFIT` / `IRREPARABLE` | PDF |
| 9 | Repair cost | `repairCost` | ❌ | Money | ≥ 0 | PDF |
| 10 | Carfax report link | `carfaxUrl` | ❌ | URL | `http(s)://`, ≤ 500 chars | PDF |
| 11 | Date sold | `soldOn` | ❌ | Date | ≥ date added, not after today | PDF / Derived |
| 12 | Sold price | `soldPrice` | ❌ | Money | > 0 | PDF |

System fields (not in the source, needed to build): `id`, `dealerId`, `status` (`IN_STOCK` / `SOLD`), `version` (optimistic lock), `createdAt`, `updatedAt`.

**No extra required fields**: mileage, exterior colour, fuel type, stock number and list price exist only as **optional** listing details (design/21 DMS-18, added 2026-10-21); the specification's required set is unchanged.

These stored additions come from SCOPE-BASELINE errata 7–8 and later client reviews, not from this document:

| Field | Code | Required | Notes |
|---|---|---|---|
| Body type | `bodyType` | ❌ | Optional, defaults to `OTHER`; prefilled by the vPIC decode and offered as a list filter (erratum 8, design/21 VIN-03) |
| Other source | `sourceOther` | Only when source is `OTHER` | Trimmed, then ≤ 100 chars; the user's own category-style source name (for example "Lease return"), offered as a second-level list filter; an `OTHER` vehicle saved before DMS-19 may keep it blank (client review 2026-11-09, design/21 DMS-19) |
| Acquired from | `acquiredFromName` | ❌ | Trimmed, then ≤ 120 chars; the person or business the vehicle was acquired from, for any source (client review 2026-11-09, design/21 DMS-20) |
| Acquired from address | `acquiredFromAddress` | ❌ | Trimmed, then ≤ 255 chars; that person's or business's address, for any source (design/21 DMS-20) |
| Photos | — | ❌ | Image Studio upload and enhancement, stored in MySQL (`IMG-01–05`) |

## 3. Vehicle status

```
[new] ──► IN_STOCK ──(enter sold date + sold price)──► SOLD
```

- Only two states; no reconditioning, sale-ready, or archive **state**. Reconditioning work orders (`WO-01–07`, design/21 §4) attach to an in-stock vehicle without adding a state, but an open work order blocks the sale (`WORK_ORDERS_OPEN`) and a completed one adds its cost to `repairCost`.
- The server derives status: both sale fields present → `SOLD`, otherwise `IN_STOCK`.
- Undoing a sale is not supported in this release (see 07).

## 4. Requirements

| ID | Requirement | Source | Priority |
|---|---|---|---|
| DMS-01 | A dealer user can add a vehicle; all 8 required fields must be present, with per-field errors when missing | PDF §3 | Must |
| DMS-02 | Repair cost and Carfax link are optional | PDF §3 | Must |
| DMS-03 | VIN is unique within a dealer (`VIN_DUP` on duplicate); different dealers may hold the same VIN | SCOPE | Must |
| DMS-04 | VIN is upper-cased and validated as 17-character format | Derived | Should |
| DMS-05 | Car source and condition are dropdowns limited to the enum values; a new vehicle has neither pre-selected | PDF §3 | Must |
| DMS-06 | Vehicle list: paged (10 per page by default), newest first | SCOPE | Must |
| DMS-07 | The list supports keyword search on VIN / make / model and filters on status and condition | SCOPE | Should |
| DMS-08 | Vehicle detail shows all fields, the linked customer, and audit history | PDF §3, §6 | Must |
| DMS-09 | All fields of an in-stock vehicle can be edited | PDF §7 | Must |
| DMS-10 | Selling: sold date and sold price **must be entered together**; entering only one returns `SOLD_PAIR_REQUIRED` | SCOPE | Must |
| DMS-11 | After sale, acquisition fields are locked (make, model, year, VIN, source, purchase cost, date added, repair cost, Carfax); edits return `SOLD_LOCKED` | SCOPE | Must |
| DMS-12 | A sold vehicle cannot be sold again | SCOPE | Must |
| DMS-13 | Concurrent edits: writes carry `version`; a mismatch returns `VERSION_CONFLICT` and the UI asks the user to refresh | SCOPE | Should |
| DMS-14 | Create, edit, and sell all write audit entries | PDF §6 | Must |
| DMS-15 | Changing vehicle condition turns the vehicle's passed ad check Stale; other vehicle/profile fields are outside the demo invalidation scope (deferred A5) | SCOPE | Must |
| DMS-16 | Derived values such as profit (sold price − purchase cost − repair cost) may be shown on detail, not stored | Derived | Could |
| DMS-17 | Soft-delete vehicles from active inventory while retaining sales, work-order, listing, and audit history | Derived / adopted delivery goal | Must |
| DMS-19 | Source `OTHER` takes a required custom source name; the list filters by source and, under Other, by the custom names already entered (design/21 DMS-19) | Client review 2026-11-09 | Must |
| DMS-20 | Any vehicle may record who it was acquired from (`acquiredFromName`) and their address (`acquiredFromAddress`); both optional, audited, and locked after sale (design/21 DMS-20) | Client review 2026-11-09, Robin 2026-11-10 | Must |
| DMS-21 | An Owner or Manager switches the DMS page to **Other dealerships**: the in-stock and sold, non-deleted vehicles of every other active dealership, read only, with a Dealership column, dealership, search and status filters, and no cost, source or sale fields; Sales → 403 `Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.`; the own-inventory endpoints still answer 404 for another dealership's vehicle (design/21 DMS-21) | Client review 2026-12-07 | Must |
| DMS-22 | Every row, in My inventory and in Other dealerships, has a **View** action: a read-only pop-up with the vehicle's details and a photo gallery (large photo, thumbnails to switch, placeholder without photos) that closes with Close or Escape; an own vehicle shows every field, another dealership's vehicle only the DMS-21 fields with the dealership's name and contact, its photos read through the shared photo routes (design/21 DMS-22) | Client review 2026-12-07 | Must |
| DMS-23 | Each inventory row, in My inventory and in Other dealerships, shows the vehicle's first photo as a small thumbnail beside year, make and model, or a neutral placeholder without photos; the vehicle and shared vehicle responses carry the derived `coverPhotoId` (not stored; design/21 DMS-23) | Client review 2026-12-07 | Should |
| DMS-24 | The sell pop-up shows **HST (13%)** and **Total cost for customer** as the sold price is typed, from `GET /vehicles/sales-tax` (Core configuration `Sales:HstRate`, default 0.13); the sale stores `soldHst` (sold price × rate, rounded to the cent half away from zero) and the vehicle returns `soldTotal`; the drawer, View pop-up and bill of sale show both; the payment balance is against the total, while gross profit, revenue and the sales report stay pre-tax; sales recorded before DMS-24 have no HST (design/21 DMS-24) | Owner feedback 2026-12-09 | Must |
| DMS-25 | The Owner or a Manager returns a sold vehicle to inventory with a required reason (Customer return, Financing not approved, Deal cancelled, Data entry error, Other) and a note (required for Other, ≤ 500 characters); the undone sale is kept in `vehicle_sale_return` and listed under **Sale returns**, the vehicle is `IN_STOCK` with its sale fields cleared and the buyer unlinked, the customer and closed leads are unchanged; recorded payments block it (409 `PAYMENTS_RECORDED`); Sales → 403; audited `VEHICLE` / `RETURN` with the reason only (design/21 DMS-25) | Owner feedback 2026-12-09 | Must |
| DMS-26 | The Owner or a Manager allows a Sales member, per member and off by default, to see other dealerships' inventory (Team › Members column **Other dealerships' inventory**, `PUT /dealer/members/{username}/shared-inventory`, audited `MEMBERSHIP` / `UPDATE`); an allowed Sales member gets the DMS-21 switch and shared routes from the next request, others still get 403 `Only a dealership owner or manager, or a salesperson they allow, can see other dealerships' inventory.`; the dealership's own inventory is never restricted (design/21 DMS-26) | Owner feedback 2026-12-09 | Must |
| DMS-27 | The Sales report's period select adds **Custom range** with **From** and **To** dates; `GET /vehicles/report/sales?from=&to=` returns that range's totals and salespeople with `period` `CUSTOM`; both dates are required together, inclusive, `from` ≤ `to`, and not combined with `period` (400 `VALIDATION`); the Dashboard keeps the presets (design/21 DMS-27) | Dealer feedback 2026-12-14 | Must |
| DMS-28 | The Sales report page has **Print**: the printout shows the dealership name, the chosen period and the report, without the app navigation and controls (design/21 DMS-28) | Dealer feedback 2026-12-14 | Must |
| DMS-29 | The DMS View pop-up has **Print** beside **Close**: it prints the dealership name, VIN, year, make, model, list price, stock number, mileage and fuel type (`Not recorded` when missing) and nothing else (design/21 DMS-29) | Dealer feedback 2026-12-14 | Must |
| DMS-30 | The **Sell** pop-up records an optional **Office fee** and **Discount**; HST is on sold price + office fee − discount, and the total, payment ledger, revenue and gross profit use that pre-tax amount; a sold vehicle links **Open printable invoice** (`/dms/{id}/invoice`) laid out as the client's template, with invoice number `INV-{yyyyMMdd}-{vehicleId}`, due on receipt; Payment and Balance due show only to the Owner and Managers (design/21 DMS-30) | Dealer feedback 2026-12-14 | Must |

## 5. Edge cases

- Year = current year + 1 (early model-year release) is allowed; + 2 is rejected.
- Purchase cost of 0 (e.g. trade-in credit) is allowed.
- Sold price below cost is allowed (selling at a loss is real) and not blocked.
- After a linked vehicle is sold, its customer link cannot be removed (see CRM-08).
- `IRREPARABLE` vehicles can still be entered and sold (sold for parts), but ad compliance must disclose the condition truthfully.
