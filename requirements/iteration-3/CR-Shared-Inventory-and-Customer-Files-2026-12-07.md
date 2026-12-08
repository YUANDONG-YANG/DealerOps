# Shared inventory, vehicle view and customer files — change request (2026-12-07)

Requirement IDs: **DMS-21–DMS-23** (inventory) and **CRM-17–CRM-18** (customers).

**Status (2026-12-07): decided by Robin and implemented the same day.** The canonical requirements are in `design/21-Feature-Extensions.md` §11; the API is in `design/14-Backend-API-Contract.md` (§4.3d shared inventory, §5.2b export, §5.4b ID documents) and `dealer-platform/openapi.yaml`; the cross-dealership read exception is in `design/15-Data-Auth-and-Gateway.md` §2.7; the acceptance cases are automated in Playwright (`design/16-Acceptance-and-Test.md` §5a). Two later additions from review: the shared inventory also refuses the Owner or Manager of an inactive dealership, and a request over 11 MiB to the ID document upload returns 413.

## 1. Client requests

1. "Can we make the inventory public. Means all other owners and managers can see the inventory of other dealers."
2. "Can we add view (pop up screen) that shows car's full info, photos included."
3. "Add one image of the car in the table beside year make model (more for UX)."
4. "Under CRM, owner only should be able to export customers info to a downloadable sheet."
5. "Under CRM, as we add a new customer, we need to allow for an attachment upload (allows: for an ID upload)."

## 2. Decisions (Robin, 2026-12-07)

| Topic | Decision |
|---|---|
| Who sees other dealerships' inventory | Owners and Managers of an active dealership. Sales members do not. The platform admin keeps no business-data access |
| What they see | Read only. In-stock **and sold** vehicles of every other active dealership; deleted vehicles never |
| Hidden fields on another dealership's vehicle | Purchase cost, repair cost, source, custom source, acquired-from name and address, sold price, sold-to name, sold-by, payments, customers, leads, work orders and audit history |
| Customer export format | CSV (opens in Excel); no new dependency |
| Who may export | The dealership Owner only |
| Who may see an uploaded ID file | The dealership Owner only. Any member who may create or edit a customer may upload |
| When files can be added | On create and on edit. The Owner may also delete a file |
| File limits | JPEG, PNG or PDF decided by content, at most 5 MB each, at most 3 files per customer |

## 3. Requirements

| ID | Requirement | Priority |
|---|---|---|
| DMS-21 | **Shared inventory.** An Owner or Manager switches the DMS page between **My inventory** and **Other dealerships**. The second view lists the in-stock and sold vehicles of every other active dealership, read only, with a Dealership column, a dealership filter, the search box and the status filter. It shows only the fields not hidden by §2 and offers no edit, sell, delete, share, ad or photo action. A Sales member does not see the switch; the API answers **403** `Only a dealership owner or manager can see other dealerships' inventory.` Another dealership's vehicle is never reachable through the own-inventory endpoints (still 404) | Must |
| DMS-22 | **Vehicle view.** Every row, in both views, has a **View** action that opens a pop-up with the vehicle's full details and its photos (a large photo with thumbnails to switch). For the caller's own vehicle it shows every field; for another dealership's vehicle it shows the DMS-21 fields and the dealership name and contact. The pop-up is read only and closes with Close or Escape | Must |
| DMS-23 | **Row photo.** Each inventory row, in both views, shows the vehicle's first photo as a small thumbnail beside year, make and model, or a neutral placeholder when the vehicle has no photo. The list response carries `coverPhotoId` | Should |
| CRM-17 | **Customer export.** The Owner sees **Export CSV** on the CRM page; it downloads `customers-<yyyy-MM-dd>.csv` with every active customer of the dealership (name, phone, e-mail, address, notes, linked vehicles, created date). Cells starting with `=`, `+`, `-` or `@` are prefixed with `'` so a spreadsheet does not run them. A Manager or Sales member does not see the button; the API answers **403** `Only the dealership owner can do this.` Each export writes a `CUSTOMER` / `EXPORT` audit row with the row count and no personal values | Must |
| CRM-18 | **Customer ID files.** The customer form has an **ID documents** field on create and edit. Files picked on create upload once the customer is saved. JPEG, PNG or PDF by content, at most 5 MB each, at most 3 per customer (**400** with a field error otherwise). Only the Owner lists, downloads and deletes the files; other members see `Only the owner can view uploaded ID documents.` and can still upload. Upload and delete write `CUSTOMER_ATTACHMENT` audit rows with the file id, type and size; file names and contents are never written to the audit or logs | Must |

## 4. Acceptance

| Case | Steps | Expected |
|---|---|---|
| DMS-21 / INV-01 | Manager of A opens Other dealerships | B's in-stock and sold vehicles are listed with B's name; none of A's; no cost or source fields in the API response |
| DMS-21 / INV-02 | Sales of A calls the shared list | 403; the switch is not shown |
| DMS-21 / INV-03 | Manager of A calls `GET /api/v1/vehicles/{B's id}` | 404, as before |
| DMS-22 / INV-04 | Open View on an own vehicle and on B's vehicle | Own: all fields and photos; B's: restricted fields, B's photos and contact |
| DMS-23 / INV-05 | Open the inventory list | Rows with photos show a thumbnail; rows without show the placeholder |
| CRM-17 / CUS-01 | Owner exports; Manager and Sales try | Owner gets the CSV with all active customers and an audit row; the others get 403 and see no button |
| CRM-18 / CUS-02 | Sales creates a customer with an ID image; Owner opens the customer | The file uploads after create; the Owner downloads and deletes it; Sales sees the owner-only note |
| CRM-18 / CUS-03 | Upload a 6 MB file, a text file renamed `.png`, and a fourth file | Each → 400 with a field error |
