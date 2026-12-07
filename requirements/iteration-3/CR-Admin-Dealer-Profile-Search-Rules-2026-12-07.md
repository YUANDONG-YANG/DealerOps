# Admin dealership profile, dealership search and new ad rule (2026-12-07)

Status: **implemented 2026-12-07**; the default answers in §4 were confirmed as the final rulings the same day (§7 D5). Canonical requirements: design/21 §7.1; API: design/14 §3.1–§3.4b and §3.9.

## 1. Client feedback (verbatim)

> Admin level:
> 1. as we add a new dealer, we need to include the dealer number, HST number, mailing address, #of stuff, notes & attachment.
> 2. Dealership search: add phone number and keep the name.
> 3. Ad compliance rules: add a new rule.

All three items are about the platform admin (`AppRole.ADMIN`) pages: **Dealerships** and **Compliance rules** in `frontend/react/src/pages/AdminPage.tsx`.

## 2. Behaviour before this change

| Area | What existed before 2026-12-07 | Where |
|---|---|---|
| Dealer record | `legal_name`, `contact_phone`, `contact_email`, `contact_address` (all required), `logo_data_url`, `active`, soft delete | `DealerOps.Core/Dealer/DealerEntity.cs`, AUTH-02 |
| Create / edit | Admin POST/PATCH `/api/v1/admin/dealers`; owner edits the same four fields and the logo through `PatchDealerProfileRequest` | `AdminDealerController.cs`, `DealerAdminService.cs` |
| Dealer search | `q` matches **legal name only** (`LegalName.Contains(q)`); the box is labelled "Dealership name" | `DealerAdminService.List`, `AdminPage.tsx` line ~592 |
| Phone matching helpers | Digit-only phone comparison already exists | `BuyerSiteService.cs` ~145, `OmvicRuleEngine.Digits`, `LoginIdentifiers.cs` |
| File storage | No general attachment storage. Vehicle photos are `MEDIUMBLOB` rows; the logo is a data URL in `MEDIUMTEXT` | `Photo/VehiclePhotoEntity.cs` |
| Compliance rules | 26 built-in rules in `OmvicRuleEngine`. The admin can only **enable/disable**, change **severity** (BLOCK/REVIEW) and change the **message**. An unknown `ruleId` returns 404. The admin cannot add a rule | `ComplianceRuleService.Defaults`, design/21 §7 (AD-15) |

## 3. Interpretation and built behaviour

### 3.1 New dealership fields (DLR-01 – DLR-06)

| ID | Field | Interpretation | Built rule |
|---|---|---|---|
| DLR-01 | Dealer number | The dealership's **OMVIC registration number** (Ontario dealers must be registered). It is not the internal database id | Text, trimmed, ≤ 20. Unique among dealerships that are not deleted, ignoring case, on create and on edit → 409 `DUP_DEALER_NUMBER`. Deleting a dealership frees its number |
| DLR-02 | HST number | CRA business number with the RT program account, e.g. `123456789 RT 0001` | Store normalized as `123456789RT0001`. It must match `^\d{9}RT\d{4}$` after spaces and hyphens are removed and letters are upper-cased, else 400 "Enter a valid HST number (123456789 RT 0001)." |
| DLR-03 | Mailing address | A second address, separate from `contact_address` (the business address that the ad rules and buyer site use) | Text ≤ 300. The form offers **Same as contact address**, which copies the contact address |
| DLR-04 | # of staff | "stuff" is read as **staff**: the headcount that the client enters. It is not the number of DealerOps logins | Integer 0–9999, `employeeCount`. The existing derived `staffCount` stays and its list column is renamed **Logins** |
| DLR-05 | Notes | Internal notes from the platform admin about the dealership | Text ≤ 2000; blank is stored as `null` |
| DLR-06 | Attachments | Files such as the OMVIC certificate, HST registration or a signed agreement | New table `dealer_attachment` (dealer_id, file_name, content_type, size, `MEDIUMBLOB` data, uploaded_by, created_at, deleted_at). PDF, JPEG, PNG, read from the file content rather than its name or declared type (anything else → 415 `UNSUPPORTED_MEDIA_TYPE`). At most 10 MB each and 10 per dealership (400 `VALIDATION`), set by `DealerAttachments` in Core `appsettings.json`. Upload, list, download and soft delete under `/api/v1/admin/dealers/{id}/attachments` |

Common rules:
- Existing dealerships have none of these values, so every new column is `NULL`able. A startup schema patch in Core adds them, in the same way as DMS-20.
- On **create**, the client says "we need to include". Built: dealer number, HST number and mailing address are **required on create**. Number of staff, notes and attachments are optional. Edits of older dealerships may leave the three required fields blank until someone fills them in, but once one is stored it cannot be cleared (400 "Must not be blank."). Number of staff and notes can be cleared. This matches the DMS-19.7 legacy pattern.
- Create and edit are audited like the current profile fields, except that notes are recorded only as a set/unset flag. The platform audit log shows the values. The dealership's own audit log, which its owner and managers read, shows the dealer number, HST number, mailing address and number of staff, and removes the notes flag from `DEALER` rows when it is read, so older rows are covered too (Q3). Attachments are audited as `DEALER_ATTACHMENT` `CREATE` / `DELETE` with the dealership id, file name and size in the summary, never the content, and without a row-level dealership id, so only the platform log shows them.
- **Visibility:** the client wrote "Admin level": the platform admin enters and maintains all six fields, and only the admin sees the notes and the attachments. The dealer number, HST number, mailing address and number of staff are the dealership's own details, so its owner and managers may see them in their activity log; the notes are the admin's private remarks and could embarrass the dealership or make the admin write less candidly. The admin endpoints return `AdminDealerResponse`; the owner's profile keeps `DealerResponse`, and its edit (`PatchDealerProfileRequest`) does not change. `DealerPublic` (buyer site, ad check) never exposes any of them.
- Attachments cannot travel in the JSON create body. The create form saves the dealership first, then uploads the files to the new id.

### 3.2 Dealership search by phone (DLR-07)

- One search box, now labelled **"Dealership name or phone"**. `q` matches the legal name (unchanged) **OR** the phone.
- Phone match uses digits only: when `q` has at least 3 digits, the digits of `q` must appear in the digits of `contact_phone`. Spaces, hyphens, brackets, `+` and dots are removed from the stored phone in SQL, so `(416) 555-0100`, `416-555-0100`, `416.555.0100` and `4165550100` all match. `DealerAdminService.List` uses the same `Replace` chain as `BuyerSiteService` and `CustomerService`, with dots added. A query with fewer than 3 digits matches the name only.
- Suggestions under the box show the phone next to the name, so that the user can tell which field matched.
- Pagination, newest-first order and the deleted-dealership exclusion do not change.

### 3.3 New ad compliance rule (AD-18)

"Add a new rule" can be read in two ways:

| Reading | Meaning | Effort |
|---|---|---|
| **A. One specific rule** | The client wants one more OMVIC rule in the built-in engine (for example a new disclosure). The feedback **does not say which rule**. | Small once the rule is known: add it to `OmvicRuleEngine` and `ComplianceRuleService.Defaults`, and add fixtures to design/17. |
| **B. Admin can create rules** | The Compliance rules page gets an **Add rule** button, and an admin defines custom rules without a code change. | Medium to large: this changes AD-15 ("the rules stay in `OmvicRuleEngine`"). |

The item sits in the "Admin level" list, so **B is the more likely reading**, and B was built (§7 D2):
- Table `compliance_custom_rule` (`CustomRuleEntity`): id (shown as `CUSTOM_<id>`), name (≤ 120), `match_type`, phrases (1–20, ≤ 100 characters each, stored one per line, case-insensitive duplicates dropped), `ad_kind` (one of CASH/FINANCE/LEASE, or `NULL` for every ad), severity BLOCK/REVIEW, message (≤ 500), enabled, `updated_at`, `updated_by`. There is no medium filter.
- Match types: `MUST_CONTAIN` (at least one of the phrases) or `MUST_NOT_CONTAIN` (none of the phrases). A phrase matches as plain text anywhere in the title or body, ignoring case; symbols are matched literally. These checks are deterministic, so a BLOCK result is never left to AI.
- `ComplianceCheckService` adds `ComplianceRuleService.CustomFindings` after the OMVIC engine's findings. `OmvicRuleEngine` itself does not change. A BLOCK finding skips the AI like a built-in one.
- Not built: a **plain-language rule** that the AI checks. If the client wants one later, it should report only REVIEW and reuse the AiService path that COMM-12 uses for community rules.
- Custom rules appear after the built-in rules in the same list, with `custom: true`, and can be edited, disabled or deleted. Delete removes the row. Built-in rules still cannot be deleted.
- Like AD-15, any change makes every earlier ad check out of date. Changes are audited as `CUSTOM_RULE` `CREATE` / `UPDATE` / `DELETE`.
- The result panel's Rule findings list shows custom findings with the admin's message. The TXT export does not list findings for any rule: it needs a Passed check and carries only the ad content and the AD-14 disclaimer.

## 4. Questions for the client

| # | Question | Ruling (built) |
|---|---|---|
| Q1 | Is "dealer number" the OMVIC registration number or a number of your own? Must it be unique? | OMVIC number, unique |
| Q2 | Which of the new fields are mandatory when a dealership is created? | Dealer number, HST and mailing address required; the rest optional |
| Q3 | Should the dealership owner see or edit these fields on their own profile? | Admin-only |
| Q4 | Which files will be attached, and what are the type and size limits? | PDF/JPEG/PNG, 10 MB, 10 files |
| Q5 | Does "#of stuff" mean the number of staff? | Yes, a number that the admin enters |
| Q6 | Rule: one specific new rule (which one?) or an admin "Add rule" feature? | An admin "Add rule" feature with contains / not-contains phrases |
| Q7 | Should the search also match the dealer number or email? | Name and phone only, as requested |

## 5. Impact

| Layer | Change |
|---|---|
| Core | `DealerEntity`, `CreateDealerRequest`, `PatchDealerRequest`, `DealerAdminService` (validation, audit, search), new `AdminDealerResponse` (the owner keeps `DealerResponse`), `DealerAttachmentEntity`, `DealerAttachmentService` and `AdminDealerAttachmentController`, `DealerAttachments` limits in `appsettings.json`, error code `DupDealerNumber`, audit types `CUSTOM_RULE` and `DEALER_ATTACHMENT`, schema patch in `Program.cs`. AD-18: `CustomRuleEntity`, custom-rule methods in `ComplianceRuleService` and `ComplianceRuleController`, and one call in `ComplianceCheckService` |
| Gateway | No change: the catch-all `/api/v1/**` route covers the new paths, and the default 30 MB body limit allows a 10 MB upload. Core caps the upload request at 11 MiB (`RequestSizeLimit` on the controller), so raising `MaxFileSizeMb` also needs that cap raised |
| Frontend | `api/admin.ts`, `api/complianceRules.ts`, the Dealerships section of `AdminPage.tsx`, new `components/DealerAttachmentsField.tsx`, and `components/ComplianceRulesPanel.tsx` (Add rule drawer, Custom rows) |
| Docs | design/13 (Admin page), design/14 (§3.1–§3.4b, §3.9, audit types, error codes), design/16 (acceptance pointer), design/21 §7.1, `dealer-platform/openapi.yaml`, and the client guide `CLIENT-VERIFICATION-2026-12-07.md`. design/17 is unchanged: custom rules are admin data, not built-in fixtures |
| Tests | `playwright/tests/api/admin-dealer-profile.spec.ts` and new cases in `playwright/tests/ui/admin-dealers.spec.ts` (DLR-01–07). `playwright/tests/api/compliance-custom-rules.platform.spec.ts` and `playwright/tests/ui/admin-rules.platform.spec.ts` (AD-18) run in the new `platform` project after the parallel specs. Every spec that creates a dealership sends the new required fields |
| Seed | Not changed. Seeded and cloud dealerships have no registration details until an admin fills them in, which the legacy rule allows |

## 6. Acceptance

| Case | Steps | Expected |
|---|---|---|
| DLR-A1 | Create a dealership with all new fields | Saved; detail shows them; the platform log's `DEALER` `CREATE` row lists the values, with notes only as `true`/`false` |
| DLR-A2 | Create without dealer number / HST / mailing address | 400 `VALIDATION` per field |
| DLR-A3 | HST `123456789 rt 0001` / `12345RT0001` | First stored as `123456789RT0001`; second 400 |
| DLR-A4 | Two dealerships with the same dealer number, also in another letter case | Second → 409 `DUP_DEALER_NUMBER`; after the first is deleted the number can be used again |
| DLR-A5 | Edit an older dealership with the new fields blank | Saved. Manual only: the API cannot create such a dealership any more, so check it against a seeded or cloud dealership |
| DLR-A6 | Upload a PDF, download it, delete it; upload an empty file, a file over 10 MB, an 11th file, a `.exe` and a text file named `.pdf` | Round trip works; empty, oversized and 11th file → 400 `VALIDATION`; `.exe` and fake PDF → 415 `UNSUPPORTED_MEDIA_TYPE` |
| DLR-A7 | The admin edits the details; the owner opens their profile and the dealership's own activity log; the buyer site dealer data is read | The profile and the buyer site show none of the six. The activity log shows the dealer number, HST number, mailing address and number of staff, but never the notes, not even whether they changed |
| DLR-A8 | Search `4165550100`, `(416) 555`, and part of the name | Each finds the dealership; `0100` alone (3+ digits) also matches |
| DLR-A9 | Non-admin calls the new endpoints | 403 |
| DLR-A10 | A stored dealer number, HST number or mailing address is cleared on edit | 400 "Must not be blank." on that field |
| AD-18-A1 | Admin adds "must contain 'plus HST'" as BLOCK for CASH ads | Earlier checks are out of date; a CASH ad without the phrase is blocked with the admin's message; other ad types are not affected |
| AD-18-A2 | Admin adds a MUST_NOT_CONTAIN rule, then disables, edits and deletes it | The ad using the phrase is blocked; after each change earlier checks are out of date and the rule follows its new settings |
| AD-18-A3 | Invalid name, match type, phrases, ad type, severity or message | 400 with a field error; nothing saved |
| AD-18-A4 | A dealer user calls the rule endpoints | 403 |

## 7. Decisions (Robin, 2026-12-07)

| # | Question | Decision |
|---|---|---|
| D1 | Build before the client answers Q1–Q7? | Yes, with the default answers in §4. Change the behavior if the client answers differently |
| D2 | Item 3: one rule or an editor? | The admin editor (reading B). It covers any specific rule the client names, which a single built-in rule could not ("more, never less") |
| D3 | Where do custom findings appear? | In the result panel's Rule findings list and the stored check. The disclosure checklist maps only built-in codes |
| D5 | Final client rulings Q1–Q7 | Confirmed as the defaults in §4 (2026-12-07). Q3 refined by Robin: the notes and the attachments are admin-only; the other registration details are the dealership's own and may appear in its activity log. Only the notes flag is removed from that log |
| D4 | How do rule tests avoid breaking parallel ad specs? | `*.platform.spec.ts` files run in the `platform` Playwright project, which depends on `chromium`; run one alone with `--no-deps` |
