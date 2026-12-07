# Client verification: dealership details, phone search and new ad rules (2026-12-07)

This guide covers the three Admin-level changes you asked for on 2026-12-07. You can check them yourself on the cloud demo.

- Site: [https://dealer-ops-dev.azurewebsites.net/](https://dealer-ops-dev.azurewebsites.net/)
- Sign in with the platform admin account you were given, then open **Admin**.
- Please use a test dealership for these steps. Every change you make is real demo data.

## 1. New dealership details

1. On the **Dealerships** tab, click **New dealership**.
2. Fill in the contact fields. Then fill in **Dealer number**, **HST number** (for example `123456789 RT 0001`) and **Mailing address**. **Same as contact address** copies the contact address.
3. Optionally enter **Number of staff** and **Notes**. Under **Attachments**, click **Add files** and pick a PDF, JPEG or PNG of up to 10 MB.
4. Click **Create**.

Expected:

- The dealership appears in the list, and **Dealer no.** shows its number.
- Click **Edit**. Every value you entered is there, and the HST number is shown as `123456789RT0001`.
- Click the file name to download it. **Delete** removes it.
- Each of these blocks the save with a message: leaving the dealer number, HST number or mailing address empty; an HST number in another format; a dealer number that another dealership already uses.
- Dealership owners never see the notes or the files. Only the platform admin does. The dealer number, HST number, mailing address and number of staff are the dealership's own details: they are not on the owner's profile, but the owner's **Activity** log shows when the admin sets or changes them.
- Dealerships created before this change have none of these details yet. You can fill them in with **Edit**. Once a value is saved, it cannot be cleared.

The **Logins** column counts the people who can sign in for the dealership. **Number of staff** is the headcount you enter yourself.

## 2. Search dealerships by phone

1. On the **Dealerships** tab, type a dealership's phone number into **Dealership name or phone**, in any format: `4165550197`, `416-555-0197`, `(416) 555-0197` or `416.555.0197`.
2. Click **Search**.

Expected: the dealership is found. Searching by name still works as before. A phone search needs at least three digits.

## 3. Add your own ad compliance rules

1. Open the **Ad rules** tab and click **Add rule**.
2. Enter a name. Choose whether the ad **must contain at least one** of the phrases or **must not contain any** of them. Enter the phrases one per line. Choose the ad type (or every ad), the severity and the message the salesperson should see. Click **Add rule**.
3. As a dealership user, write an ad that breaks the rule and click **Run check**.

Expected:

- The new rule is listed with a **Custom** tag and a summary of its phrases.
- The ad check shows your message under **Rule findings**. With severity **BLOCK**, the ad cannot be marked Ready or exported. With **REVIEW**, the finding is a warning.
- Phrases are matched in the ad title and body, ignoring upper and lower case.
- **Edit**, the **Enabled** box and **Delete** change or remove the rule. After any rule change, existing ad checks must be run again.
- The built-in rules can still be switched off, but not deleted.

## Questions for you

We built the behavior above from our best reading of your request. Please tell us if any of these answers should be different.

| # | Question | What we built |
|---|---|---|
| Q1 | Is "dealer number" your OMVIC registration number? Must it be unique? | Yes, and unique |
| Q2 | Which new fields are required when a dealership is created? | Dealer number, HST number and mailing address |
| Q3 | Should the dealership owner see or edit these details? | The admin maintains them. Owners never see the notes or the files; they can see their own dealer number, HST number, mailing address and number of staff in their activity log |
| Q4 | Which files and limits do you need for attachments? | PDF, JPEG or PNG, 10 MB each, 10 per dealership |
| Q5 | Did "#of stuff" mean the number of staff? | Yes, a number you enter |
| Q6 | Did "add a new rule" mean one specific rule? If so, which rule? | A tool for adding any rule yourself |
| Q7 | Should the search also find the dealer number or email? | Name and phone only |
