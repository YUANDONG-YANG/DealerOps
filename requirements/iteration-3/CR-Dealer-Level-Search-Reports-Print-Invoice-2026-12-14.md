# Dealer-level search, sales report range and printing, vehicle sheet and invoice (2026-12-14)

Status: **implemented 2026-12-14**. Robin delegated the decisions; they are recorded in section 3. The canonical requirements are in `design/21-Feature-Extensions.md` section 14.

Sources: the client's dealer-level feedback (five items, quoted below) and the invoice template `requirements/iteration-3/INVOICE LAYOUT FOR DESIGNER.pdf`.

## 1. Client feedback

1. "For the Dashboard > Open buyer site, we need to have a search textbox to allow the search for a car instead of listing all the dealers. Example: search for a Toyota corolla should show a list of corollas available and who's having it."
2. "Under the sales report, can we have the presented data based on a user preference time frame, example: I would like to view my sales report between date X and Y."
3. "Sales report, can we add print button to allow to print the report."
4. "Under DMS, click on car's view, then we need to add print beside the close button. We need to print, VIN, car year, make, and model, List price, stock number, milage, Fuel type."
5. "Invoice for each sold car. You may use this template." (the PDF above)

## 2. Requirements

| Feedback | ID | Summary |
|---|---|---|
| 1 | SHOP-11 | Vehicle search across every dealership on the buyer site |
| 2 | DMS-27 | Sales report for a chosen date range |
| 3 | DMS-28 | Print the sales report |
| 4 | DMS-29 | Print a vehicle sheet from the View pop-up |
| 5 | DMS-30 | Printable invoice for each sold vehicle, with office fee and discount |

## 3. Decisions

| # | Question | Decision |
|---|---|---|
| 1 | Where does the vehicle search live? | On `/shop`, above the dealership list. **Open buyer site** on the dashboard opens `/shop`. With a search, the page shows the matching cars and the dealership that has each one; without one, it shows the dealerships as before. |
| 2 | Which vehicles does the search return? | Only publicly listed vehicles (the SHOP-01 rule) of active dealerships. Every word must match the year, make or model, as in the existing per-dealership search. At most 60 results, newest first. Served anonymously by `GET /api/v1/public/vehicles?q=`. |
| 3 | How is the date range chosen? | The Sales report page's period select gains **Custom range** with **From** and **To** dates. `GET /vehicles/report/sales?from=&to=` (both dates, inclusive, `from` ≤ `to`, not combined with `period`). The dashboard keeps the presets. |
| 4 | What does Print on the sales report print? | The report as shown, with the dealership name and the chosen period, without the app navigation and controls. |
| 5 | What does the vehicle sheet print? | The dealership name, then VIN, year, make, model, list price, stock number, mileage and fuel type. Nothing else from the View pop-up. |
| 6 | Office fee and discount | Optional amounts entered in the **Sell** pop-up (default 0). HST applies to sold price + office fee − discount; the invoice total and the payment ledger balance use that amount plus HST. Revenue and gross profit use the same pre-tax amount. |
| 7 | Invoice number, dates and terms | `INV-{yyyyMMdd of the sold date}-{vehicle id}`; invoice date and due date are the sold date; terms are "Due on receipt". No stored invoice sequence. |
| 8 | Who sees payments on the invoice? | As on the bill of sale: the Owner and Managers see Payment and Balance due; a Sales member's copy (no ledger access, PAY-05) omits those two lines. |
| 9 | Company details | Legal name, contact address, phone, email and logo from `/me`; the GST/HST registration number is added to `/me` as `dealerHstNumber`. |
| 10 | What is the template's "Vehicle Description" line? | The vehicle's body type and fuel type (for example `Sedan · Gasoline`), above the VIN, odometer and stock number. DealerOps has no separate description field. |
