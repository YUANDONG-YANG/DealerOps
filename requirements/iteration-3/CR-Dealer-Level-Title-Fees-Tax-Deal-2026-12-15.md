# CR — Dealer level: vehicle title, fees, tax rate, due balance, Deal page (2026-12-15)

Raised: 2026-12-15 by the dealer, at dealer level, in the DMS and CRM.
Decided and implemented: 2026-12-15. Design: [design/21-Feature-Extensions.md](../../design/21-Feature-Extensions.md) §15. Requirement IDs: DMS-31 to DMS-36, CRM-21.

## 1. The request, as received

DMS, **Add vehicle**

- The Condition drop-down should no longer offer **Unfit**.

DMS, **View**

- Add the car title, required: Clean, Salvage, Rebuilt, As is.

DMS, **Sell car**

- HST should be user-defined, not a fixed 13%.
- Remove the office fee and make it fees: the dealer should be able to add as many fee types as they want, name them, and have them on the invoice. A dealer may sell an extended warranty, winter tires and so on. Do not build a fixed list of them all; let the dealer decide how many they need and what each is called.
- Customer not in CRM: allow adding a new customer.
- Add the due balance.

**Deal tab under Dashboard**

- Add a Deal tab. The deal takes its data from the CRM and the DMS. The difference is that a car can be purchased AS-IS and sold certified, so both have to be kept: the purchase status under the DMS and the sell status under the Deal. Add a drop-down with the title Clean, Salvage, Rebuilt, As is. It can have the same design as the DMS but for sold cars.

CRM

- When a car goes for a test drive it becomes locked and no one else can test it, forever. Under the DMS it also becomes sold to the customer who test drove it, while the status is still in stock.

DMS, **Other dealerships**

- Make the list more flexible: let the user view 10, 50 or 100 cars.
- Remove the Dealership column from the table.

## 2. Questions put to the dealer side

Two points were open; Robin was delegated the decision and answered on 2026-12-15.

1. **The test-drive lock.** A vehicle's link to a customer is the single ownership link (CRM-07), so the first customer to be linked for a test drive holds the car and the DMS **Sold to** column shows them. Three ways to fix it were put: track test drives separately so the link is only made on a sale; allow several customers to be linked to one in-stock vehicle; or change the display only and leave the link rule alone.
2. **Correcting the sell title.** Whether the Deal page may change a recorded sale's title, or whether it is locked once the sale is recorded.

## 3. Decisions

1. **Display only; the link rule does not change.** The DMS **Sold to** column, the View pop-up and the vehicle drawer show a buyer only once the sale is recorded; a customer linked to an in-stock vehicle is labelled as a test drive or hold. The Sell pop-up no longer replaces the buyer select with fixed text when a customer is linked: the linked customer is what the dialog starts on, and the dealer may pick another. One vehicle still carries one link, so selling to a different customer still answers `409 VEHICLE_ALREADY_LINKED` until the first link is removed. A test-drive record of its own is deferred.
2. **The sell title may be corrected, and every change is audited.** The Owner or a Manager changes it on the Deal page through `PATCH /api/v1/vehicles/{id}/sold-title`; the purchase title is never changed that way, and no other sale field may be corrected after the fact.

Taken as asked, with no question needed:

3. **Unfit** is removed from the Condition choices on add and edit only. A record already saved with it keeps reading back and the Condition **filter** still lists it, so those rows stay findable rather than disappearing from the dealer's own inventory.
4. The **title** is required on every vehicle added from now on; existing records have none and stay editable. It is locked once the vehicle is sold, like the other purchase fields.
5. The **tax rate** is per sale, 0% to 50% with at most 3 decimals, starting from the dealership's configured rate. The rate charged is stored with the sale, so an older sale keeps the rate it was taxed at. A stored per-dealership or per-province rate is deferred; the default stays configuration.
6. **Fee lines** replace the office fee: the dealer names each line, at most 20 per sale, names at most 60 characters. The lines are taxed with the sold price and become invoice lines of their own. An older sale's office fee becomes one line named "Office fee" so the invoice still lists what it charges.
7. The **amount received** at the sale is recorded on the sale's existing payment ledger rather than a second place, so the Sell pop-up, the invoice, the payment panel and the bill of sale all read one balance due.
8. A **new customer** created from the Sell pop-up takes the four fields the CRM requires and is created in the same transaction as the sale.
9. The **Deal** page is read-only apart from the sell title. It is a view of sold vehicles, not a second record of them.

## 4. Scope

Sections touched: `DealerOps.Core` vehicle, payment and customer services; the React DMS page, the new Deal page, the View pop-up, the invoice and the bill of sale; the idempotent startup schema updates. No change to the gateway, the AI service, or the buyer site.
