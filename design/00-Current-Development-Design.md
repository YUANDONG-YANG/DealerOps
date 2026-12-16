# DealerOps business flows

Updated: 2026-12-15. Current process overview for all business modules, including the dealer-level title, fee, tax, balance, Deal and test-drive changes. Requirements remain in [21](21-Feature-Extensions.md) and [SCOPE-BASELINE](SCOPE-BASELINE.md); payloads/errors in [14](14-Backend-API-Contract.md); implementation ownership in [DEVELOPMENT-DESIGN](DEVELOPMENT-DESIGN.md).

## 1. Actors and access

| Actor | Business access |
|---|---|
| Visitor | Public dealer directory, listed vehicles, inquiries and VIN decode |
| Signed-in unbound account | Approval/no-access flow; authentication alone grants no dealership |
| Sales | Own dealership operations and community posting; no Team administration or audit history |
| Manager | Sales operations plus permitted Team administration, audit and read-only shared inventory |
| Owner | Manager operations plus profile, join approvals, customer export and ID-document list/download/delete |
| Platform admin | Dealership/account administration, compliance rules, platform audit and community moderation; no private vehicle/customer/ad APIs |

JWT roles are `Platform.Admin` and `Dealer.User`; `OWNER`, `MANAGER`, `SALES` are membership roles. Core enforces every operation. Ordinary cross-dealership record access returns 404. Shared and public inventory use restricted read models, not tenant switching.

## 2. Identity, dealership and team onboarding

1. Sign in through password, Google or Firebase. A new account remains unbound until membership is granted.
2. Admin creates a dealership. Dealer number, normalized HST number and mailing address are required; entered staff headcount and private notes are optional (DLR-01 through DLR-05). Existing blank registration fields can remain blank on edit, but a populated required field cannot be cleared.
3. Selected files upload after the dealership is saved (DLR-06); failure does not undo creation. Admin-only files allow PDF/JPEG/PNG by content, at most 10 MB each and 10 active files.
4. Search matches name or normalized phone, with at least three query digits for phone matching (DLR-07). Entered headcount is separate from the Logins membership count.
5. Admin binds the first Owner directly. Once an Owner exists, binding follows owner approval; Managers cannot approve join requests.
6. Team actions follow the hierarchy in 14 section 5.8. Removing access deactivates membership without deleting history; protect the last-owner rule and refresh session access after role/binding changes.

Admin notes and dealer attachments stay private. Registration values may appear in dealership activity; the notes flag is removed there. Owner/public profile DTOs do not become admin registration forms.

## 3. Inventory, photos and vehicle viewing

Create an in-stock vehicle with the required fields. VIN decode prefills but never saves. VIN is unique within a dealership, including retained deleted vehicles. Versioned edits reject stale changes and ask for reload.

The DMS drawer connects photos, work orders, leads, linked customer, ad, sale, payments and permitted audit. Photo enhancement preserves the original. Gallery/cover order is oldest active photo first with an id tie-breaker; absent/failed row images show a neutral placeholder.

| DMS view | Eligibility and data | Actions |
|---|---|---|
| My inventory | Bound members; normal tenant DTO and photos | Existing permitted operations plus View |
| Other dealerships (DMS-21) | Owner/Manager of an active dealership, or a Sales member the Owner or a Manager allowed (DMS-26); other active dealers' non-deleted in-stock and sold vehicles | Search, dealership/status filters, sort, page and View only |

Shared results include descriptive fields, VIN, list price, sold date/status, cover and dealer contact details. They exclude costs, source/acquired-from details, sold price, salesperson and buyer identity. Own endpoints still reject other-dealership ids.

DMS-24 and DMS-32: selling charges a sales-tax rate picked per sale from a configured list of provincial rates, starting at the dealership's default (13% HST), on the taxable amount; a GST + PST or GST + QST rate is charged and shown as two lines, and the charged rate and lines are stored with the sale. DMS-33 adds up to 20 named fee lines; DMS-30 discount and the fee lines are included in the taxable amount. The sell pop-up, drawer, View, invoice and bill of sale show the stored HST and customer total; DMS-34 records any amount received on the existing payment ledger and shows the due balance. Profit and reports stay pre-tax. DMS-25: the Owner or a Manager can return a sold vehicle without recorded payments to inventory with a required reason; the undone sale keeps the complete sale snapshot, including fees, tax and discount, and the buyer's link is removed.

DMS-29: the View pop-up has **Print** beside **Close**; it prints only the dealership name, VIN, year, make, model, list price, stock number, mileage and fuel type. DMS-30 and DMS-33: the sell pop-up takes a discount and dealer-named fee lines; HST is on sold price + fees − discount. A sold vehicle's drawer opens a printable invoice laid out as the client's template, numbered `INV-{yyyyMMdd}-{vehicleId}` and due on receipt; a Sales member's copy omits Payment and Balance due. DMS-35 adds the read-only Deal page under Dashboard, with purchase and sell title/condition side by side and audited Owner/Manager correction of the sell fields only.

DMS-22 View is a labelled, focused dialog with details and a gallery, thumbnails or No photos; Close, overlay and Escape dismiss it. Shared photos use restricted routes and omit uploader identity. DMS-23 row thumbnails use derived cover ids. Protected images load as blobs through the API client and release object URLs on close/change. Viewing never changes inventory.

## 4. Customers, links, export and ID files

Create/edit requires name, email, phone and address, with optional notes. Possible duplicates ask for confirmation rather than imposing uniqueness; an email warning does not mean the save failed. Link only a same-dealership vehicle: one active customer link per vehicle, several vehicles per customer. Linking does not sell. A sold vehicle can be linked, but its established link cannot be removed. Customer deletion is soft and is refused for a buyer of a sold vehicle. Related leads link to their detail or a prefilled new-lead form.

CRM-19: a new customer has a status, Test drive or Purchased, with an in-stock car required for Purchased and optional for Test drive; Purchased links the car, while Test drive creates a `vehicle_test_drive` history row and does not claim or lock the car. A DMS sale sets the buyer to Purchased. CRM-20: each row has a read-only View pop-up; ID document names appear only for the Owner. CRM-22 gives an existing customer a separate **Record a test drive** action and history list beside the ownership **Link vehicle** action.

CRM-17 export is Owner-only and includes all active customers, independent of the visible filter/page. It contains contact fields, notes, active linked vehicles and creation date, uses UTF-8 BOM, CSV quoting and formula-prefix protection, and audits only the count.

CRM-18 permits customer-editing members to upload ID files. On create, queue files locally, save the customer once, then upload sequentially. Report each failure with filename/reason and retry against the saved id; never recreate the customer to retry a file. Only the Owner lists/downloads/soft-deletes files; other members see the owner-only explanation. Allow JPEG/PNG/PDF by content, 5 MB each, three active documents per customer. Audit ids/type/size, never filenames or bytes.

Limits must hold under concurrent requests. Old list responses must not erase successful uploads or restore deleted files. These requirements need the regression verification in 16; documenting them alone does not establish a fix.

## 5. Leads and buyer inquiries

Select a customer or create customer and lead in one transaction. An optional vehicle must be same-dealership and in stock for a new opportunity; owner must be an active member. Reject duplicate open customer/vehicle opportunities.

Open stages `NEW`, `CONTACTED`, `QUALIFIED` can change among themselves or close as `WON`/`LOST`. Lost requires a reason. Closed leads accept append-only notes, but stage changes require Reopen. A Won lead associated with a sale to its customer is protected. Overdue means an open lead with follow-up before the server's current date. Winning a lead alone does not sell a vehicle.

Public inquiry rechecks listing eligibility. Core matches the most recently updated active customer by normalized phone AND name, without overwriting saved contacts. It adds a note to an existing open opportunity or creates a New lead due today with the message and a buyer-inquiry notification. These writes use actor `buyer-site`; visitors never receive private CRM data. Exact transaction and rate limits are in 14 section 12a.

## 6. Reconditioning, sale and payments

```mermaid
flowchart LR
  I[In-stock vehicle] --> W[Open / In-progress work]
  W --> D[Done: cost and note]
  W --> C[Cancelled]
  D --> R[Repair cost updated atomically]
  R --> S[Sell: no open work orders]
  C --> S
  I --> S
  S --> P[Record payments / print bill of sale]
```

`OPEN` work orders may become `IN_PROGRESS`, `DONE` or `CANCELLED`; `IN_PROGRESS` may become Done/Cancelled. Final orders cannot change. Completion requires a nonnegative two-decimal cost and note, and increments repair cost exactly once in the same transaction. Sold vehicles cannot receive new/changed work orders.

Sell is a command with version, date, positive price and the buyer/sales fields specified in 14 section 4.5. Open work blocks it. Core owns related customer/lead effects; the client must not recreate the transaction as separate writes. Sold purchase fields lock, and another sell/delete is rejected.

Payments record money received, not a payment-provider charge. Sales can record payments but cannot read the full ledger or delete entries; Owner/Manager rights follow 14 section 4.3c. Bill of sale is a printable record, not sales-order processing.

## 7. Ads, custom rules, publication and sharing

```mermaid
flowchart LR
  D[Save draft] --> R[Built-in and custom rules]
  R -->|Block| B[Blocked; no AI call]
  R -->|No block| A[AI review]
  A --> C[Persist result and versions]
  C -->|Current Passed result| E[Ready / TXT export]
  E --> G[Check public listing eligibility]
  G --> S[Share link / caption / photo]
  D -->|Content changes| T[Prior check stale]
```

AI failure never becomes Passed. Content, relevant vehicle/dealer fields and rule revisions invalidate prior results as defined in 14. Ready/export/public listing/share recheck eligibility server-side. Compliance is not legal approval.

AD-18 lets Admin add/edit/disable/delete literal phrase rules. `MUST_CONTAIN` requires one phrase in title/body; `MUST_NOT_CONTAIN` requires none. Matching ignores case, treats symbols literally, and applies to every ad type or one selected type. BLOCK skips AI; REVIEW retains review semantics. Rule mutations stale earlier checks platform-wide. Built-in rules cannot be deleted; no executable or AI-authored rules are introduced.

SHOP-06 through SHOP-10 add public vehicle detail and encoded Open Graph share pages. Facebook opens its sharer; supported mobile browsers share files; desktop Instagram copies caption/downloads photo. The user completes posting; the app does not claim external publishing success. The share caption/structured vehicle projection omits price, VIN, costs and customer data; public ad content follows its own contract. Unlisted vehicles have no share action and fail server eligibility checks.

SHOP-11: `/shop` opens with a vehicle search above the dealership list, and **Open buyer site** on the dashboard opens `/shop`. A search lists the publicly listed vehicles of every active dealership whose year, make and model match every word, each with the dealership that has it; without a search the dealership list shows as before.

## 8. Community

COMM-01 through COMM-12 define a platform-wide polling forum. Bound dealership roles read/post; Admin reads, creates channels and moderates but cannot post. General/admin-created channels are free text; Market talk and Tips and tools require fixed topics. A topic filter also presets the composer.

Messages are trimmed text of 1-2000 characters with author/dealer/role snapshots. Replies stay one level below the top-level message; replying to a reply records the answered author's name. Missing/deleted parents are rejected. Author/Admin soft deletion hides the message, and parent deletion hides its thread.

AI checks community rules before save. Violations return a body-field error and store nothing. Unavailable AI allows posting for human moderation, unlike the ad-check failure policy. Bodies never enter audit/log summaries.

Load the latest 100 top-level messages and their replies, then poll for new messages/replies every ten seconds. Reset cursor/state on channel/topic changes; ignore stale responses. Editing, reports, suspension and recorded terms acceptance remain deferred. Local demo acceptance does not close the client's December 2 questions.

## 9. Reports, audit and assistant

Dashboard/Sales report reuse vehicle sales, lead funnel and work-order settlement APIs. Sales periods filter vehicle sales; current funnel is a snapshot. Won rate is Won / (Won + Lost), zero without closed leads. Lead history and completed workshop costs are separate measures. Payments are not added again to sold revenue. DMS-27: the Sales report also takes a custom **From**–**To** range (both days included); the Dashboard keeps the presets. DMS-28: the Sales report prints with the dealership name and the chosen period, without navigation or controls.

Record history and Team activity are Owner/Manager reads; Admin audit is separate. Audit commits with writes and survives soft deletion. Operational logs contain ids/field names, not personal values or secrets.

The floating assistant retrieves authorized resources and links to ordinary pages without mutating records. Failed AI summaries preserve available retrieval cards and show the unavailable-summary state.

## 10. Acceptance and change control

Verify normal flow, denied role, wrong tenant, validation, stale version, related-record effects and recovery after partial failure. [December coverage](21-Feature-Extensions.md#12-december-2026-design-coverage) maps all additions to sources and acceptance. Follow [16](16-Acceptance-and-Test.md) and repository Playwright/build requirements. Preserve separate implemented, verified and client-accepted statuses.
