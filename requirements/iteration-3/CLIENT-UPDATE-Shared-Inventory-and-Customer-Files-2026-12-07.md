# Client update: shared inventory, vehicle view and customer files (2026-12-07)

This note covers the five requests you sent on 2026-12-07: what we built, how each one works, and how you can check it yourself on the cloud demo.

- Site: [https://dealer-ops-dev.azurewebsites.net/](https://dealer-ops-dev.azurewebsites.net/)
- Sign in with a dealership account. Some steps need an **Owner**, some a **Manager** or **Sales** member; each section says which.
- Please use test data. Every change you make on the demo is real demo data.

## Summary

| Your request | What you get |
|---|---|
| 1. Make the inventory public to other owners and managers | A read-only **Other dealerships** view on the Inventory page for Owners and Managers |
| 2. A pop-up with the car's full info and photos | A **View** button on every inventory row that opens the details and a photo gallery |
| 3. A car image beside year, make and model | A small photo in every inventory row |
| 4. Owner-only customer export | An **Export CSV** button on the CRM page, for the Owner only |
| 5. ID upload when adding a customer | An **ID documents** field on the customer form, when adding and when editing |

## 1. Shared inventory

**How it works.** Owners and Managers now see two tabs on the Inventory page: **My inventory** and **Other dealerships**. The second tab lists the in-stock and sold vehicles of every other active dealership. It is read only: you can search, filter by dealership and status, and open a vehicle, but you cannot edit, sell, delete or share another dealership's vehicle.

To protect each dealership's business, these details of another dealership's vehicle are never shown: purchase cost, repair cost, where and from whom the vehicle was acquired, sale price, buyer, and the salesperson who sold it. Customers, leads, payments and work orders also stay private.

Sales members do not see the **Other dealerships** tab. An Owner or Manager of a deactivated dealership cannot open it either.

**To check:**

1. Sign in as an Owner or Manager and open **Inventory**.
2. Click **Other dealerships**. Use the search box, the dealership filter and the status filter.
3. Sign in as a Sales member and open **Inventory**.

Expected: in step 2 you see other dealerships' vehicles with a **Dealership** column and never your own. The only action on a row is **View**. In step 3 there is no **Other dealerships** tab.

## 2. Vehicle view pop-up

**How it works.** Every row, in **My inventory** and in **Other dealerships**, has a **View** button. It opens a read-only pop-up with the vehicle's details and its photos: a large photo with thumbnails underneath to switch between them.

- For your own vehicle, the pop-up shows every field, including costs, source and sale details.
- For another dealership's vehicle, it shows the public details plus that dealership's name, phone, e-mail and address, so you can contact them.

Close the pop-up with **Close** or the Escape key.

**To check:** click **View** on one of your own vehicles that has photos, click a thumbnail, then press Escape. Then do the same on a vehicle under **Other dealerships**.

## 3. Photo in the inventory table

**How it works.** Each inventory row shows the vehicle's first photo as a small image beside year, make and model, in both tabs. A vehicle without photos shows a grey **No photo** box, so the rows stay aligned.

**To check:** open **Inventory**. Vehicles with photos show their picture; vehicles without show the placeholder. Add a photo to a vehicle and its row shows it.

## 4. Customer export (Owner only)

**How it works.** The Owner sees an **Export CSV** button on the **CRM** page. It downloads `customers-<date>.csv`, which opens in Excel, with one row per customer: name, phone, e-mail, address, notes, linked vehicles and the date the customer was added. Deleted customers are left out.

- A cell that starts with `=`, `+`, `-` or `@` gets a `'` in front of it. This stops a spreadsheet from running it as a formula. That is why phone numbers starting with `+1` appear as `'+1…`.
- Every export is recorded in the dealership's **Activity** log with the number of customers exported. No customer details are written to the log.
- Managers and Sales members do not see the button, and the system refuses the export for them.

**To check:**

1. Sign in as the Owner, open **CRM** and click **Export CSV**. Open the file in Excel.
2. Sign in as a Manager or Sales member and open **CRM**.

Expected: in step 1 the file lists your dealership's customers. In step 2 there is no **Export CSV** button.

## 5. Customer ID documents

**How it works.** The customer form on the **CRM** page has an **ID documents** field, both when adding and when editing a customer. Click **Add files** and pick a JPEG, PNG or PDF.

- Each file can be up to 5 MB, and a customer can have up to 3 files. The system checks the file's real content, not only its name.
- When adding a new customer, the files you pick are uploaded as soon as the customer is saved.
- Any staff member can upload. Because an ID is sensitive, **only the Owner** can see the list of files, download them or delete them. Other staff see the note *Only the owner can view uploaded ID documents.* after uploading.
- Every upload and delete is recorded in the **Activity** log with the file type and size, never the file name or content.

**To check:**

1. Sign in as a Sales member. On **CRM**, add a customer, attach an ID image under **ID documents**, and save.
2. Sign in as the Owner and open that customer with **Edit**.
3. Try a file over 5 MB, a non-image file, and a fourth file on the same customer.

Expected: in step 1 the page confirms *Customer added. 1 file uploaded.* and shows no file list. In step 2 the Owner sees the file and can download and delete it. In step 3 each attempt is refused with a message.

## Quality checks

- Every request is covered by automated tests that sign in as Owner, Manager and Sales, and check both what each role can do and what it cannot.
- During review we fixed two issues in the ID documents feature before this release: two uploads at the same moment could exceed the 3-file limit, and a file uploaded while the list was still loading could disappear from view.

## Known limits

- The row photo uses the full-size photo, because there is no separate small version yet. With very large photos the list can load a little slower.
- The export file name uses your computer's date. Around midnight it can differ by a day from the date the server records.

## Questions for you

1. Should other dealerships also see the **list price** in **Other dealerships**? It is shown today. Tell us if you want it hidden.
2. Should Managers also be able to export customers or view ID documents? Today only the Owner can.
