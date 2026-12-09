# 03 CRM Customer Management

## 1. Source points (PDF §4, DOC)

- One record per customer, with purchases linked back to DMS vehicle records.
- The DOC requests "lead and customer lifecycle management". Lead follow-up (`LEAD-01–09`) and current sales-funnel reporting are delivery goals.

## 2. Field details

| # | Field | Code | Required | Validation | Source |
|---|---|---|---|---|---|
| 1 | Name | `name` | ✅ | 1–100 chars | PDF |
| 2 | Email | `email` | ✅ | Email format, ≤ 254 chars, stored lower-case | PDF |
| 3 | Phone | `phone` | ✅ | 7–20 digits, allows `+ - ( ) space` | PDF / Derived |
| 4 | Home address | `homeAddress` | ✅ | 1–300 chars, single text field | PDF |
| 5 | Car(s) purchased | `linkedVehicles` | ❌ | Multi-select link to this dealer's DMS vehicles | PDF (no `*`) |

> "Car(s) purchased" sits under the Required fields heading but has no asterisk. It is treated as **optional**: a new customer may not have bought yet. See 07 Q-03.

## 3. Link rules

- Customer : vehicle = 1 : N (a customer can buy several cars).
- Vehicle : customer = 1 : 0..1 (**a vehicle belongs to at most one customer**).
- Only vehicles of **the same dealer** can be linked.
- Any not-yet-linked vehicle can be linked, in stock or already sold (closed A3, commit `128c86b`).
- The link of a sold vehicle cannot be removed (sale records cannot be erased).

## 4. Requirements

| ID | Requirement | Source | Priority |
|---|---|---|---|
| CRM-01 | Add a customer; all four fields are required, with per-field errors | PDF §4 | Must |
| CRM-02 | Edit a customer's four fields | PDF §7 | Must |
| CRM-03 | Customer list: 10 per page with the four fields (home address included), search by name / email / phone | SCOPE / Derived | Must |
| CRM-04 | Customer detail: basic info, linked vehicles (year make model, VIN, status), audit history | PDF §4, §6 | Must |
| CRM-05 | From customer detail, pick and link an unlinked vehicle of the same dealer (in stock or sold) | PDF §4 | Must |
| CRM-06 | The link picker lists only linkable vehicles, never other dealers' or already-linked ones | PDF §4 | Must |
| CRM-07 | Linking a vehicle already linked to another customer returns `VEHICLE_ALREADY_LINKED` | SCOPE | Must |
| CRM-08 | In-stock vehicles can be unlinked; unlinking a sold vehicle returns `SOLD_LOCKED` | SCOPE | Must |
| CRM-09 | Another dealer's vehicle id is always 404 | SCOPE | Must |
| CRM-10 | Navigate from vehicle detail to its customer and back | Derived | Should |
| CRM-11 | Create, edit, link, and unlink all write audit entries | PDF §6 | Must |
| CRM-12 | Customer phone / email / address are **never** sent to AI prompts, audit summaries, or assistant answers | SCOPE (privacy) | Must |
| CRM-13 | Duplicate email/phone handling is unspecified by the customer PDF. A customer email shared inside a dealership is saved with an `emailWarning` (household email); a duplicate phone is still rejected with `PHONE_TAKEN` | Derived | Could |
| CRM-14 | Soft-delete customers from active lists while retaining linked sales, leads, and audit history; apply the configured privacy retention/anonymization policy | Derived / adopted delivery goal | Must |
| CRM-15 | Tenant-scoped sales-funnel reporting: current stage distribution, open pipeline, won rate over closed leads, and vehicle sales summary | DOC / adopted delivery goal | Must |
| CRM-16 | Leads and follow-up tasks | DOC2 / SCOPE erratum 7 | **Returned to scope 2026-10-08**; owned by design/21 as `LEAD-01–09`. Do not cite CRM-15 as excluding leads |
| CRM-17 | The dealership Owner exports every active customer (name, phone, e-mail, address, notes, active linked vehicles, created date) to `customers-<yyyy-MM-dd>.csv`; formula-like cells are prefixed with `'`; Manager and Sales get 403 and no button; each export is audited as `CUSTOMER` / `EXPORT` with the count only. Owned by design/21 §11 | Client review 2026-12-07 | Must |
| CRM-18 | The customer form takes ID documents on create and edit (JPEG, PNG or PDF by content, at most 5 MB each, at most 3 per customer, otherwise 400 with a field error); files picked on create upload after the customer is saved. Any member who may edit customers uploads; only the Owner lists, downloads and deletes, and other members see `Only the owner can view uploaded ID documents.`. Upload and delete are audited as `CUSTOMER_ATTACHMENT` with ids, type and size, never the file name. Owned by design/21 §11 | Client review 2026-12-07 | Must |
| CRM-19 | The customer form has a required **Status**, **Test drive** or **Purchased** (`customer.status`, nullable for older customers and customers created from a lead), and then a picker of the dealership's in-stock cars: **Car purchased** (required) or **Car test-driven** (optional), linked to the new customer. Purchased does not sell the car; **Sell** in DMS records the price and HST and sets a CRM buyer to `PURCHASED`. A patch without `status` keeps it; the list shows a Status column and filters by status; changes are audited as the `status` field. Owned by design/21 §13 | Owner feedback 2026-12-09 | Must |
| CRM-20 | Each CRM row has **View**: a read-only pop-up with name, status, email, phone, home address, notes, linked vehicles (to DMS), the first 10 leads and, for the Owner only, the ID document names (`Only the owner can view uploaded ID documents.` for anyone else); it closes with Close, the overlay or Escape, and **Edit** opens the customer drawer. Owned by design/21 §13 | Owner feedback 2026-12-09 | Must |

## 5. Typical flow

```
Salesperson creates customer → "Link vehicle" on customer detail → pick an unlinked vehicle → save
                             → in DMS, enter sold date + sold price → vehicle becomes SOLD, link is locked
```

> Linking and selling are two steps. Whether linking should prompt "record the sale now" is open; see 07 Q-04.
