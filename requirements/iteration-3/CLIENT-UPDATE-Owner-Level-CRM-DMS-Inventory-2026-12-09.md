# Client update: customer status, customer view, HST, vehicle returns and inventory access (2026-12-09)

This note covers the five requests in the owner-level feedback of 2026-12-09. For each one it says what we built, how it works and how you can check it yourself on the cloud demo. Some details were not specified in the feedback, so we chose a reasonable default; each choice is listed under **Our choices** at the end. Tell us if any of them should change.

- Site: [https://dealer-ops-dev.azurewebsites.net/](https://dealer-ops-dev.azurewebsites.net/) (these features appear there after the next deployment)
- Sign in with a dealership account. Some steps need an **Owner**, some a **Manager** or **Sales** member; each section says which.
- Please use test data. Every change you make on the demo is real demo data.

## Summary

| Your request | What you get |
|---|---|
| 1. Replace the purchased-car field with a Test drive / Purchased status and a car picker | A required **Status** on the customer form; once a status is chosen, a list of your in-stock cars |
| 2. A pop-up with the customer's full information | A **View** button on every CRM row |
| 3. HST and the customer's total when a car is sold | **HST (13%)** and **Total cost for customer** in the sell pop-up, the vehicle details and the bill of sale |
| 4. Return a sold car to inventory, with a reason | A **Return to inventory** button on a sold vehicle, for Owners and Managers |
| 5. Inventory for Owners and Managers, with a way to allow or restrict Sales | A per-member switch on **Team › Members** for other dealerships' inventory |

## 1. Customer status

**How it works.** When you add a customer on the **CRM** page, the old **Car(s) purchased** field is gone. Instead there is a required **Status**: **Test drive** or **Purchased**.

- After you choose a status, a second list shows your dealership's **in-stock** cars. For **Purchased** it is called **Car purchased** and is required. For **Test drive** it is called **Car test-driven** and is optional.
- The chosen car is linked to the customer. Choosing **Purchased** does **not** sell the car: the price, HST and sale are still recorded with **Sell** on the DMS page.
- When a car is sold in DMS to a CRM customer, that customer's status becomes **Purchased** automatically.
- The CRM list has a **Status** column and a status filter. Customers added before this change, or created from a lead, may have no status until you set one in **Edit**.

**To check:**

1. As any staff member, open **CRM** and click **Add customer**. Fill in the contact fields and choose **Purchased**, then pick a car and save.
2. Add another customer with **Test drive** and no car.
3. Use the status filter above the list.
4. Sell a car in DMS to the Test drive customer.

Expected: step 1 refuses to save without a car; after saving, the car appears in the customer's row and stays **In stock** in DMS. Step 2 saves without a car. Step 3 shows only customers with that status. After step 4 the customer's status is **Purchased**.

## 2. Customer view pop-up

**How it works.** Every row on the **CRM** page has a **View** button. It opens a read-only pop-up with the customer's name, status, e-mail, phone, home address, notes, linked vehicles (each links to the vehicle in DMS), the latest leads, and the ID documents. **Edit** in the pop-up opens the usual edit form.

As before, only the **Owner** sees the ID document names. Other staff see *Only the owner can view uploaded ID documents.*

Close the pop-up with **Close**, by clicking outside it, or with the Escape key.

**To check:** as the Owner, click **View** on a customer with linked vehicles and an ID document, then press Escape. Then do the same as a Sales member.

## 3. HST and the customer's total

**How it works.** When you click **Sell** on a vehicle, the pop-up shows **HST (13%)** and **Total cost for customer** as soon as you type the sold price. The system records the HST with the sale.

- The vehicle details, the **View** pop-up and the printed bill of sale show the sold price, the HST and the total.
- The **Payments** section counts the balance due against the total including HST.
- Gross profit, revenue and the sales report stay **before tax**, because HST is collected for the government, not earned by the dealership.
- Cars sold before this change show *Not recorded (sold before HST was tracked)*, and their total equals the sold price.

**To check:** sell an in-stock car for $20,000.

Expected: the pop-up shows HST $2,600.00 and a total of $22,600.00 before you confirm. After the sale, the vehicle's **Payments** section shows a balance due of $22,600.00.

## 4. Return a sold car to inventory

**How it works.** On a sold vehicle, Owners and Managers see **Return to inventory**. It asks for a **Return reason** (Customer return, Financing not approved, Deal cancelled, Data entry error, or Other) and an optional note. The note is required for Other.

- The vehicle goes back to **In stock**, and the link to the buyer is removed. The customer record and the leads closed by the sale stay as they were.
- The original sale is not lost: the vehicle's **Sale returns** list shows the sale date, price, HST, buyer and seller, the reason, the note, and who returned it and when.
- If payments were recorded on the sale, refund them and remove them from the **Payments** section first. The system refuses the return until then.
- Sales members do not see the button, and the system refuses it for them. Every return is recorded in the **Activity** log with its reason.

**To check:**

1. As an Owner or Manager, open a sold vehicle without payments, click **Return to inventory**, choose a reason and confirm.
2. Try the same on a sold vehicle that has a payment.
3. Open the same sold vehicle as a Sales member.

Expected: after step 1 the vehicle is **In stock** and **Sale returns** lists the undone sale. Step 2 is refused with a message asking you to remove the payments first. In step 3 there is no **Return to inventory** button.

## 5. Inventory access for Sales members

**How it works.** Your own dealership's inventory stays visible to every staff member, including Sales. They need it to sell cars, link cars to customers and follow up leads.

Other dealerships' inventory (the **Other dealerships** tab from the 2026-12-07 update) is always visible to Owners and Managers, and hidden from Sales by default. On **Team › Members**, the column **Other dealerships' inventory** shows *Always* for Owners and Managers and a checkbox for each Sales member. Ticking the box gives that Sales member the **Other dealerships** tab, and clearing it takes the tab away again. Every change is recorded in the **Activity** log.

**To check:**

1. As the Owner or a Manager, open **Team › Members** and tick the box for a Sales member.
2. Sign in as that Sales member and open **DMS**.
3. Clear the box again and reload the Sales member's page.

Expected: in step 2 the **Other dealerships** tab is there. After step 3 it is gone.

## Quality checks

- Every request is covered by automated tests that sign in as Owner, Manager and Sales, and check both what each role can do and what it cannot.
- During testing we found and fixed one issue before this release: right after a new customer was saved with a car, the edit form could briefly still offer that car as available to link.

## Our choices (please confirm)

1. **One status per customer.** A customer can have several cars, but one current status. Every status change is kept in the activity history.
2. **HST rate.** One rate of 13% (Ontario) for every dealership. It is a system setting, so it can be changed without a new release, but it is not set per dealership or per province.
3. **Total cost.** Sold price plus HST only. Licensing, fees, warranty, financing and trade-in are not included.
4. **Payments and returns.** A sale with recorded payments cannot be returned until the payments are removed; there is no refund workflow in DealerOps.
5. **Sales access.** Only other dealerships' inventory can be restricted, per Sales member. Your own inventory cannot be hidden from Sales, because they could no longer sell or follow up leads.
