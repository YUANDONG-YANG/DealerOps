# Client update: car search, sales report dates and printing, vehicle sheet and invoice (2026-12-14)

This note covers the five requests in the dealer-level feedback of 2026-12-14. For each one it says what we built, how it works and how you can check it yourself on the cloud demo. Some details were not specified in the feedback, so we chose a reasonable default; each choice is listed under **Our choices** at the end. Tell us if any of them should change.

- Site: [https://dealer-ops-dev.azurewebsites.net/](https://dealer-ops-dev.azurewebsites.net/) (these features appear there after the next deployment)
- Sign in with a dealership account for requests 2 to 5. Request 1 is on the public buyer site and needs no sign-in.
- Please use test data. Every change you make on the demo is real demo data.

## Summary

| Your request | What you get |
|---|---|
| 1. Search for a car on the buyer site instead of listing all the dealers | A **Search vehicles** box at the top of the buyer site; the results show each matching car and the dealership that has it |
| 2. The sales report between date X and Y | **Custom range** in the Sales report's period list, with **From** and **To** dates |
| 3. A print button on the sales report | A **Print** button on the Sales report page |
| 4. Print a car's VIN, year, make, model, list price, stock number, mileage and fuel type from DMS View | A **Print** button beside **Close** in the View pop-up |
| 5. An invoice for each sold car, using your template | An **Open printable invoice** link on every sold vehicle, laid out like your template, with an office fee and a discount on the sale |

## 1. Car search on the buyer site

**How it works.** **Open buyer site** on the Dashboard opens the buyer site in a new tab. At the top there is a **Search vehicles** box, above the list of dealerships.

- Type words such as *Toyota Corolla* or *2021 Corolla* and press **Search**. Every word must match the car's year, make or model.
- The results replace the dealership list. Each car shows its photo, its details and the dealership that has it; the dealership name opens that dealership's page and **View details** opens the car's page, where the shopper can send an inquiry.
- Only cars that are already public on the buyer site are found: in stock, with a Ready ad that passed the compliance check, at an active dealership. Cars in draft, sold cars and cars of deactivated dealerships never appear.
- No VIN, cost or customer information is shown.
- **Clear search** brings back the dealership list.

**To check:**

1. Without signing in, open the buyer site and search for the make and model of a car that one of your dealerships lists.
2. Click the dealership name on one of the results.
3. Go back, search for a model no dealership has, then press **Clear search**.

Expected: step 1 lists every listed car of that make and model from all dealerships, newest first, each with its dealership. Step 2 opens that dealership's page. Step 3 shows *No vehicles match your search.*, then the dealership list again.

## 2. Sales report for your own dates

**How it works.** On the **Sales report** page, the period list now ends with **Custom range**. Choosing it shows **From** and **To** dates and an **Apply** button.

- Both dates are included. A sale made on the From date or the To date counts.
- The totals and the salesperson table both cover the range you chose. The heading reads *Sales from (From) to (To)*.
- If a date is missing, or From is after To, the page says so and keeps the report you had before.
- The Dashboard keeps its quick periods (Today, This week, This month, This year).

**To check:** on **Sales report**, choose **Custom range**, pick the first and last day of last month, and press **Apply**.

Expected: the heading shows those two dates and the figures count only the sales in that month.

## 3. Print the sales report

**How it works.** The **Sales report** page has a **Print** button. It opens your browser's print window, where you can print on paper or save as PDF.

- The printout starts with your dealership's name and the period, for example *Period: Custom range (2026-11-01 to 2026-11-30)*, followed by the report as shown on screen.
- The menu, the top bar, the period list and the buttons are left out.
- **Print** is greyed out while the report is still loading.

**To check:** open **Sales report**, choose a period, press **Print** and look at the print preview.

## 4. Print a vehicle sheet from View

**How it works.** In **DMS**, the **View** pop-up of a vehicle has **Print** beside **Close**. The printed sheet shows only:

- your dealership's name;
- VIN, year, make, model, list price, stock number, mileage and fuel type.

A value that was never entered prints as *Not recorded*. Photos, costs and the other details of the pop-up are not printed. The same button works on a vehicle in the **Other dealerships** tab, and then the sheet carries that dealership's name.

**To check:** in **DMS**, click **View** on a vehicle with a list price and stock number, press **Print**, and look at the print preview.

## 5. Invoice for each sold car

**Office fee and discount.** The **Sell** pop-up has two new optional fields, **Office fee** and **Discount** (both $0 if left empty).

- HST is calculated on sold price + office fee − discount, and the **Total cost for customer** updates as you type.
- The discount cannot be more than the sold price plus the office fee; the pop-up says so before saving.
- The balance due in **Payments**, revenue and gross profit all use the same amount: sold price + office fee − discount (revenue and profit stay before tax).

**The invoice.** On a sold vehicle, the vehicle details have an **Open printable invoice** link. The invoice follows your template:

- your company name, address, phone, e-mail, GST/HST registration number and logo;
- **Bill to**: the buyer's name, address and phone (or the typed name, for an Other buyer);
- **Invoice #** `INV-(sold date)-(vehicle number)`, for example `INV-20261214-505`, with the sold date as **Date** and **Due date**, and **Terms** *Due on receipt*;
- the vehicle line (year, make, model, colour, description, VIN, odometer, stock number and price) and the **Office Fee** line;
- **Subtotal**, **Discount**, **HST**, **Total**, **Payment** and **Balance due**, and the **Tax summary**.

Press **Print** on the invoice to print it or save it as PDF. Owners and Managers see **Payment** and **Balance due**; a Sales member's copy leaves those two lines out, because Sales members cannot see the payment records.

**To check:**

1. Sell an in-stock car for $20,000 with an office fee of $500 and a discount of $1,000.
2. As the Owner, record a payment of $5,000 on it, then click **Open printable invoice**.
3. Open the same invoice as a Sales member.

Expected: in step 1 the pop-up shows HST $2,535.00 and a total of $22,035.00. In step 2 the invoice shows a subtotal of $20,500.00, discount $1,000.00, HST $2,535.00, total $22,035.00, payment $5,000.00 and balance due $17,035.00. In step 3 there are no Payment or Balance due lines.

## Quality checks

- Every request is covered by automated tests, including the role differences (Owner, Manager, Sales) and the refusals (a missing date, a discount that is too large).
- We compared the printed invoice with your template section by section.

## Our choices (please confirm)

1. **Which cars the search finds.** Only cars already public on the buyer site, at most 60 results, newest first.
2. **Dates in the report.** Both the From and To days are included. The Dashboard keeps its quick periods without a custom range.
3. **Office fee and discount.** Both are taxed together with the price: HST is on price + office fee − discount. The discount applies to the whole sale, not to one line.
4. **Invoice number.** Built from the sold date and the vehicle number, so it never changes and needs no separate counter. It is not a continuous sequence.
5. **Dates and terms.** The invoice date and due date are the sold date, and the terms are *Due on receipt*.
6. **Vehicle description.** DealerOps has no separate description field, so the invoice shows the body type and fuel type, for example *Sedan · Gasoline*.
7. **Buyer address.** DealerOps keeps the customer's address as one field, so street, city, province and postal code print on one line.
8. **Printing.** Printing uses your browser's print window, which can also save a PDF. The system does not e-mail invoices or keep a list of past invoices.
