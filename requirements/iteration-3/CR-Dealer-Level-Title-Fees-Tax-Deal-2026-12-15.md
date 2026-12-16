# CR — Dealer level: vehicle title, fees, tax rate, due balance, Deal page (2026-12-15)

Raised: 2026-12-15 by the dealer, at dealer level, in the DMS and CRM.
Decided and implemented: 2026-12-15. Design: [design/21-Feature-Extensions.md](../../design/21-Feature-Extensions.md) §15. Requirement IDs: DMS-31 to DMS-37, CRM-21 and CRM-22 (DMS-37 and CRM-22 were added the same day by decisions 10 and 11 below).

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

1. **~~Display only; the link rule does not change.~~ Superseded the same day — see decision 10.** The first answer was to fix only the display: show a buyer once the sale is recorded, label a customer linked to an in-stock vehicle as a test drive or hold, and stop replacing the Sell pop-up's buyer select with fixed text. The single owner link, and the `409 VEHICLE_ALREADY_LINKED` it causes, were to stay. The display half of this was built and is kept; the rest was replaced.
2. **The sell title may be corrected, and every change is audited.** The Owner or a Manager changes it on the Deal page through `PATCH /api/v1/vehicles/{id}/sold-title`; the purchase title is never changed that way. Decision 11 later added the sell condition to the same endpoint, and no other sale field may be corrected after the fact.

Taken as asked, with no question needed:

3. **Unfit** is removed from the Condition choices on add and edit only. A record already saved with it keeps reading back and the Condition **filter** still lists it, so those rows stay findable rather than disappearing from the dealer's own inventory.
4. The **title** is required on every vehicle added from now on; existing records have none and stay editable. It is locked once the vehicle is sold, like the other purchase fields.
5. The **tax rate** is per sale, starting from the dealership's configured rate. ~~0% to 50% with at most 3 decimals, typed by the dealer.~~ Changed on 2026-12-16 by decision 16. The rate charged is stored with the sale, so an older sale keeps the rate it was taxed at. A stored per-dealership or per-province rate is deferred; the default stays configuration.
6. **Fee lines** replace the office fee: the dealer names each line, at most 20 per sale, names at most 60 characters. The lines are taxed with the sold price and become invoice lines of their own. An older sale's office fee becomes one line named "Office fee" so the invoice still lists what it charges.
7. The **amount received** at the sale is recorded on the sale's existing payment ledger rather than a second place, so the Sell pop-up, the invoice, the payment panel and the bill of sale all read one balance due.
8. A **new customer** created from the Sell pop-up takes the four fields the CRM requires and is created in the same transaction as the sale.
9. The **Deal** page is read-only apart from the sell title. It is a view of sold vehicles, not a second record of them.

## 3a. Decisions after the external review (same day)

An external code review of commit `8d6563b` was run after the first implementation. It raised seven findings; three were accepted as changes of substance and put back to Robin, who decided:

10. **Test drives become their own record, replacing decision 1.** The review's point was that the dealer reported two faults — the wrong display *and* the permanent lock — and decision 1 only fixed the first. `vehicle_test_drive` now holds one row per drive, with no unique key, so several customers drive the same in-stock vehicle one after another. Ownership stays the single customer-vehicle link, which the sale creates, so the CRM's **Car purchased** choice still links and **Car test-driven** records a drive instead. The DMS vehicle drawer lists the drives and records another. (CRM-22)
11. **A sell condition is recorded too.** The dealer's own words were "purchased as AS-IS and sold as certified", which is the Condition vocabulary, while the drop-down they specified holds the four Title values. Rather than choose between the readings, both are kept: the sale records a title and a condition of its own, and the Deal page offers both. (DMS-37)
12. **The Playwright suite is updated in the same change.** The development-phase bar on writing tests, in `AGENTS.md` and `CLAUDE.md`, was explicitly lifted for this work.

A second review of `9198dd2` followed. Robin narrowed it to three defects and deferred the rest, so the scope stops here:

13. **Links made by the old CRM test-drive flow are migrated only if real data is affected.** Before CRM-22, recording a test drive in the CRM created the exclusive `customer_vehicle` link, so a database in use may hold links that are test drives rather than ownership. No migration ships, because the three cases — a test drive, a hold and a purchase entered before the sale — cannot be told apart with certainty, and a wrong guess destroys a real ownership link. This query names the only set that is unambiguous, and returns nothing on a database that was never used this way:

    ```sql
    SELECT cv.id, cv.dealer_id, cv.customer_id, c.name, cv.vehicle_id, v.vin, v.status, c.status AS customer_status
    FROM customer_vehicle cv
      JOIN vehicle v ON v.id = cv.vehicle_id
      JOIN customer c ON c.id = cv.customer_id
    WHERE cv.deleted_at IS NULL AND v.status = 'IN_STOCK' AND UPPER(c.status) = 'TEST_DRIVE';
    ```

    An empty result means nothing has to be done. Rows mean a dealer may still be blocked from selling one of those vehicles to anybody else, and the fix per row is the one staff already have: unlink in the CRM, then record the drive with **Record a test drive**. A one-time migration will only be written if the count is large enough to make that impractical, and it will soft-delete the link rather than remove it.

14. **Deal corrections disable every row while one is in flight**, rather than tracking a saving state per row. One correction at a time cannot send a stale version against another.

15. **Deferred, with the review's agreement:** clamping the page after a correction empties it, showing the sell condition on the View pop-up, sale-return history and bill of sale as well as the drawer and the Deal page, a request-sequence guard in the test-drive panel, and any change to the office-fee migration, which stays a single run.

The review's other four findings were fixed without a decision being needed: the tax rate is now sent by moving the typed percentage's decimal point instead of dividing by 100, which kept `14.3` from arriving as `0.14300000000000002`; the browser computes HST, the total and the balance in whole cents, so it no longer differs from the server by a cent (10,240.90 at 5% is 512.05 on both sides); a return to inventory archives the whole sale, fee lines included, before clearing it; and `/deals` was added to the sign-in redirect allowlist.

## 3b. Decision after use (2026-12-16)

16. **The tax rate is picked from a list, never typed.** Robin pointed out that a typed rate can be mistyped and charged. The Sell pop-up's **Tax rate** is now a select of the combined sales tax of each province and territory — 0% (exempt), 5% GST (AB, NT, NU, YT), 11% (SK), 12% (BC, MB), 13% HST (ON), 14% HST (NS), 14.975% (QC), 15% HST (NB, NL, PE) — starting at the dealership's 13%. The list is Core configuration (`Sales:TaxRates`), so a rate change needs no release, and the server refuses any rate not on it. This replaces the typed-percentage handling in §3a. (DMS-32 / TAX-01–TAX-05)
17. **GST and the provincial tax are kept apart.** Robin decided the same day that a GST + PST or GST + QST rate is charged as two lines, because the two are remitted to different authorities: each part is rounded to the cent on its own, stored with the sale (`vehicle.sold_tax_lines`, archived on a return) and printed as its own row on the invoice, its tax summary and the bill of sale. HST and GST-only sales keep one line. Whether the dealer collects another province's PST at all on an out-of-province sale is still to be confirmed with the dealer; if not, those rates are removed from `Sales:TaxRates`. (DMS-32 / TAX-06, TAX-07)

## 4. Scope

Sections touched: `DealerOps.Core` vehicle, payment, test-drive and customer services; the React DMS page, the new Deal page, the new test-drive panel, the CRM page, the View pop-up, the invoice, the bill of sale and the sale-return history; the idempotent startup schema updates; the Playwright suite. No change to the gateway, the AI service, or the buyer site.

Not verified in the environment this was written in: the .NET SDK could not be installed there, so the backend was reviewed line by line but never compiled, and the Playwright suite was type-checked but never run. `dotnet build` and a suite run are the outstanding gates.
