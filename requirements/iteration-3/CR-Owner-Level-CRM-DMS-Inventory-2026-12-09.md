# Owner-level CRM, DMS and inventory access feedback (2026-12-09)

Status: **implemented 2026-12-09**. Robin delegated the section 4 decisions; they are recorded in section 7, and the canonical requirements are in `design/21-Feature-Extensions.md` section 13. Sections 1-6 keep the original analysis; where they differ from section 7, section 7 applies (for example, AUTH/DMS-26 shipped as DMS-26).

Source: [Teams message from Omar Wahdan](https://teams.microsoft.com/l/message/19%3Af8b4c314b7cc4c3e91cfcb104587fc6b%40thread.v2/1796777194368?context=%7b%22contextType%22%3a%22chat%22%7d).

Canonical documents to update after approval:

- [Current development design](../../design/00-Current-Development-Design.md)
- [Feature extensions](../../design/21-Feature-Extensions.md)
- [Backend API contract](../../design/14-Backend-API-Contract.md)
- [Data, auth and gateway rules](../../design/15-Data-Auth-and-Gateway.md)
- [Frontend engineering](../../design/13-Frontend-Engineering.md)
- [Acceptance and test](../../design/16-Acceptance-and-Test.md)

## 1. Client feedback

The Owner-level feedback contains five related requests:

1. In CRM, while adding a customer, remove the current purchased-car field and replace it with a status dropdown containing **Test drive** and **Purchased**. After **Purchased** is selected, show another dropdown containing vehicles from inventory.
2. Add a pop-up view showing the customer's full information.
3. When DMS marks a vehicle as sold, show HST and the customer's total cost in the pop-up.
4. Allow a sold vehicle to be returned to inventory and capture the return reason.
5. Inventory should be visible only to Owners and Managers, with a way for them to restrict access for Sales members.

## 2. Current implementation and gap summary

| Area | Current behaviour | Gap against this feedback |
|---|---|---|
| CRM customer create | The form has a **Car(s) purchased** selector and can link an unlinked vehicle after customer creation | No customer status with `Test drive` / `Purchased`; vehicle selection is not conditional on status |
| CRM customer details | The edit drawer shows contact fields, notes, linked vehicles, leads, ID documents and permitted audit history | No separate read-only customer view dialog |
| DMS sell dialog | Shows cost, work-order spend, list price, sold date, sold price and buyer | No HST, tax rate or customer total |
| Sold vehicle lifecycle | `SOLD` is locked; a vehicle cannot be sold again or changed back to stock | No return-to-inventory command, reason, reversal rules or return audit event |
| Shared inventory | Owners and Managers can view other dealerships read-only; Sales cannot see the shared-inventory tab | No configurable restriction for Sales beyond the existing role rule |
| Tax configuration | Dealerships store an HST registration number | No tax rate or tax calculation configuration |

Relevant existing implementation owners include `CrmPage`, `DmsPage`, `CustomerService`, `VehicleService`, the customer/vehicle API clients, and the existing vehicle view dialog.

## 3. Provisional requirements for review

### CRM-19 — Customer status and vehicle selection

Proposed behaviour:

- The customer create flow has a `Status` select with:
  - `TEST_DRIVE`
  - `PURCHASED`
- When the status is `PURCHASED`, the form shows a required `Select vehicle` control.
- The vehicle selector lists vehicles belonging to the caller's dealership and follows the approved inventory eligibility rule.
- When the status is `TEST_DRIVE`, vehicle selection is optional or hidden, subject to the product decision below.
- The API must validate the same rules server-side; hiding a field in React is not authorization or validation.
- Existing customer and vehicle-link behaviour must remain compatible until the new status model is approved.

Important modelling concern: the current `customer_vehicle` link represents a customer relationship and is also used to identify the buyer of a sold vehicle. A single status on `customer` would not preserve multiple test drives, multiple purchased vehicles, or status history. The preferred model is an append-only customer-vehicle activity or relationship record, unless the Owner confirms that only one current status is needed.

### CRM-20 — Customer full-information view

Proposed behaviour:

- Add a `View` action to each CRM row.
- Open a read-only dialog with:
  - name, email, phone and home address;
  - notes;
  - customer status, if CRM-19 is approved;
  - linked vehicles and their status;
  - related leads;
  - created and updated timestamps;
  - permitted audit history.
- Keep editing, linking, unlinking and deletion behind the existing edit drawer and permission checks.
- Do not expose ID-document contents to users who cannot view them.
- Preserve the existing Owner/Manager audit visibility rule; Sales members must not gain audit access as a side effect of the dialog.

The existing customer edit drawer already loads most of this data. The implementation should extract or reuse the existing data-loading and display helpers rather than introduce a second customer API model.

### DMS-24 — HST and customer total in the sale dialog

Proposed display:

```text
Vehicle price
HST
Total customer cost
```

Proposed calculation:

```text
HST = taxable sale price × configured tax rate
Total customer cost = taxable sale price + HST + explicitly approved taxable fees
```

Rules to preserve:

- The backend owns the calculation and returns the calculated amounts.
- HST must not be added to inventory cost or gross-profit calculations.
- Payment-ledger `soldPrice`, `balanceDue` and receipt semantics must be explicitly aligned with either the pre-tax amount or the tax-inclusive total.
- The HST registration number is not itself a tax rate and must not be used as one.
- Tax values must not be hardcoded in frontend code.

### DMS-25 — Return a sold vehicle to inventory

Proposed command:

```http
POST /api/v1/vehicles/{id}/return-to-inventory
```

Proposed request:

```json
{
  "reason": "CUSTOMER_RETURN",
  "note": "Optional explanation",
  "version": 3
}
```

Suggested controlled reasons:

- `CUSTOMER_RETURN`
- `FINANCING_NOT_APPROVED`
- `DEAL_CANCELLED`
- `DATA_ENTRY_ERROR`
- `OTHER`

Proposed rules:

- The reason is required; `OTHER` should require an explanation.
- Use optimistic locking and reject stale updates with the existing version-conflict contract.
- Restore the vehicle to `IN_STOCK` only through this command.
- Preserve the original sale as history. Do not overwrite the original sold date, sold price or salesperson without an auditable reversal record.
- Write a `VEHICLE / RETURN_TO_INVENTORY` audit event containing the reason and ids, not personal values.
- Re-evaluate public listing eligibility and remove any sold-state listing automatically.
- If payments were recorded, do not silently refund them. Block the return or mark it as requiring an explicit refund workflow; this decision is required before implementation.
- Reconcile the buyer/customer relationship. The current rule that sold vehicles cannot be unlinked conflicts with returning a vehicle to stock and must be redesigned rather than bypassed.

Preferred data direction: represent the sale and any return as a transaction/history record, or extend the customer-vehicle relationship with explicit states such as `INTERESTED`, `PURCHASED` and `RETURNED`. Simply changing `vehicle.status` from `SOLD` to `IN_STOCK` would lose sale history and conflict with the existing buyer-protection rules.

### AUTH/DMS-26 — Inventory visibility and Sales restriction

Current approved behaviour already makes cross-dealership inventory read-only for Owners and Managers and hides it from Sales members. The new phrase about restricting Sales access is ambiguous.

Two possible interpretations:

1. **Shared inventory only:** Sales must not see other dealerships' inventory. This is already implemented by DMS-21 and needs no new permission.
2. **The dealership's own inventory:** Owners or Managers can stop selected Sales members, or all Sales members, from viewing their own dealership inventory. This requires a new member/dealership permission and must also cover DMS list/detail APIs, CRM vehicle pickers, leads and sale flows.

Recommendation: keep the current shared-inventory rule as the default. Add a configurable Sales restriction only if the Owner confirms that Sales should lose access to the dealership's own inventory. The permission must be enforced in Core and reflected in the UI; hiding a menu item alone is insufficient.

## 4. Decisions required before implementation

1. Is `Test drive` / `Purchased` a current customer status, a customer-vehicle relationship status, or an activity history?
2. Can one customer have multiple purchased vehicles?
3. Does `Test drive` require a selected vehicle?
4. Does `Purchased` mean a CRM intention or a completed DMS sale?
5. Which vehicles can be selected: only `IN_STOCK`, or also sold/unlinked historical vehicles?
6. Is HST fixed at 13%, configurable per dealership, or determined by province/tax jurisdiction?
7. Does total customer cost include only sale price plus HST, or also licensing, fees, warranty, financing and trade-in adjustments?
8. Should the payment ledger use the pre-tax sale price or the tax-inclusive total?
9. Can a sold vehicle with payments be returned, and if so, what is the refund workflow?
10. After return, should the buyer link become `RETURNED`, remain as historical purchase data, or be removed from the active customer-vehicle view?
11. Does inventory restriction apply only to other dealerships' inventory, or also to the Sales member's own dealership inventory?
12. Is restriction dealership-wide or configurable per Sales member?

## 5. Suggested acceptance coverage

### CRM

- `CRM-19 / CRM-01`: selecting `Test drive` does not show or require a purchased vehicle.
- `CRM-19 / CRM-02`: selecting `Purchased` shows the vehicle selector and requires a valid same-dealership vehicle.
- `CRM-19 / CRM-03`: invalid, cross-dealership, already-conflicting or unauthorized vehicle selections are rejected by the API.
- `CRM-20 / CRM-04`: Owner, Manager and Sales see only the customer fields and actions allowed by their existing permissions.
- `CRM-20 / CRM-05`: the read-only dialog opens, shows full permitted information, and closes with Close, overlay or Escape.

### DMS sale and return

- `DMS-24 / SALE-01`: sale dialog shows backend-calculated HST and total with two-decimal CAD formatting.
- `DMS-24 / SALE-02`: tax calculation uses configured tax rules and does not change gross-profit or inventory-cost values.
- `DMS-25 / RETURN-01`: a sold vehicle returns to inventory with a required reason and a new audit event.
- `DMS-25 / RETURN-02`: stale version, missing reason, repeat return and cross-dealership ids are rejected consistently.
- `DMS-25 / RETURN-03`: payment-bearing sales follow the approved refund/blocking rule.
- `DMS-25 / RETURN-04`: customer relationship, sale history, leads and public listing state remain internally consistent after return.

### Inventory access

- `AUTH/DMS-26 / INV-06`: Sales cannot call shared-inventory APIs.
- `AUTH/DMS-26 / INV-07`: if an own-inventory restriction is approved, API and UI denial cases cover list, detail, CRM vehicle picker, lead creation and sale flows.
- `AUTH/DMS-26 / INV-08`: Owner/Manager changes to the restriction take effect on the next authorized request and are audited without exposing personal data.

## 6. Implementation and documentation impact

If approved, the change will require updates to:

- Core customer, vehicle, sale/return, tax and permission services;
- MySQL startup schema updates and `AppDbContext`;
- Gateway routes and OpenAPI;
- React CRM and DMS pages, API clients and dialogs;
- audit and structured logging fields;
- design documents listed at the top of this file;
- Playwright API and UI coverage under `playwright/tests/api` and `playwright/tests/ui`.

Do not update the canonical design or implement the return workflow until the decisions in section 4 are resolved. The current `SOLD_LOCKED` and customer-vehicle rules are intentionally strict and should not be weakened by a frontend-only change.

## 7. Decisions and implementation (2026-12-09)

Answers to the section 4 questions, as implemented:

| # | Decision |
|---|---|
| 1 | `Test drive` / `Purchased` is one current status on the customer (`customer.status`), nullable for older customers and customers created from a lead. Changes are audited as the `status` field, which keeps the history. |
| 2 | Yes. A customer can have several linked vehicles; the status is per customer, not per vehicle. |
| 3 | No. The car picker is optional for Test drive and required for Purchased. |
| 4 | A CRM statement only. Choosing Purchased links the car but does not sell it; the sale, price and HST are recorded with **Sell** in DMS, and a DMS sale to a CRM customer sets them to `PURCHASED`. |
| 5 | Only the dealership's `IN_STOCK` cars. |
| 6 | One rate in Core configuration `Sales:HstRate`, default 0.13, served by `GET /api/v1/vehicles/sales-tax`. Not per dealership or province. |
| 7 | Sale price plus HST only. Fees, warranty, financing and trade-in are out of scope. |
| 8 | The payment ledger balance is against the HST-inclusive total. Gross profit, revenue and the sales report stay pre-tax. |
| 9 | No. A vehicle with recorded payments cannot be returned (**409** `PAYMENTS_RECORDED`); remove the payments first. There is no refund workflow. |
| 10 | The undone sale is kept in `vehicle_sale_return`; the vehicle goes back to `IN_STOCK` with its sale fields cleared, and the buyer's link is removed. The customer and the leads closed by the sale are unchanged. |
| 11 | Only other dealerships' inventory. The dealership's own inventory is never restricted, because Sales need it to sell, link and follow up leads. |
| 12 | Per Sales member, off by default; the Owner or a Manager turns it on or off on Team › Members. |

Implemented as CRM-19, CRM-20, DMS-24, DMS-25 and DMS-26 in `design/21-Feature-Extensions.md` section 13, with the API in `design/14-Backend-API-Contract.md` and `dealer-platform/openapi.yaml`, and the acceptance cases in `design/16-Acceptance-and-Test.md`. Playwright coverage: `playwright/tests/api/customer-status.spec.ts`, `playwright/tests/api/vehicle-sale-tax-return.spec.ts`, `playwright/tests/api/shared-inventory.spec.ts`, `playwright/tests/api/vehicle-details-payments.spec.ts`, `playwright/tests/ui/crm-list.spec.ts`, `playwright/tests/ui/crm-view.spec.ts`, `playwright/tests/ui/dms-sale-return.spec.ts` and `playwright/tests/ui/dms-shared-inventory.spec.ts`.
