# Dealer Ops delivery scope baseline

Version 1.3 · 2026-12-15 · academic demonstration delivery baseline
Conflict order (read-only): **PPT hard requirements > specification PDF fields > v6 design > UI 12**. `01`–`06` and earlier proposals **are not grading criteria**.

## Delivery baseline

**Customer specification PDF features** (fields, business rules, pages, security, hosting, and backup)
**+ customer DOCX features** (product workflows, VIN decode, landing page, Firebase/Google sign-in, and Image Studio)
**+ academic delivery requirements** (active .NET/React stack, Gateway, tenant security, Azure/IaC/CI, and real AI)
**+ derived capabilities needed to demonstrate the requested product**
The customer’s original PDF and DOCX feature requests are delivery goals. Do not defer a requested
feature solely because this is not a production business or because a real third-party account is
unavailable; use a clearly labeled simulation or local demonstration where practical. Record any
technical exclusion with its reason and a demonstrable alternative when possible.

## In Scope (this course delivery)

| Item | One sentence |
|---|---|
| Multi-tenant | One dealership, one data set; dealership A cannot see dealership B; Admin has **zero** business data after opening stores and binding staff |
| DMS | Specification vehicle fields plus purchase title; VIN unique per dealership; a sale records date, price, buyer, sell title and sell condition, stores who sold it, the per-sale HST rate, named fee lines, discount and amount received, and exposes the due balance on the printable invoice (DMS-24, DMS-30–DMS-37); sold locks purchase fields; an Owner or Manager returns a sold vehicle to stock only through the audited return command (DMS-25) |
| CRM | Name / Email / Phone / Home address; status Test drive or Purchased (CRM-19); ownership links remain one vehicle to one customer, while CRM-22 records test drives in their own repeatable history table without linking or locking the vehicle; sold links cannot be removed except by a DMS-25 return |
| Ad check + TXT export | OMVIC fixed checklist + GitHub AI component; Ready + TXT only when Passed and not Stale |
| Audit | Finance-grade: every sign-in attempt and every platform change (DMS, CRM, leads, work orders, photos, payments, ads, admin) records who, what, when, from which IP and the replaced values; admin platform log, and the owner and manager dealership log, newest first; sales members see no audit data (AUD-01–17) |
| Assistant | In-dealership read-only Q&A; same AI component; no database writes |
| Four repos | `dealer-web` / `dealer-gateway` / `dealer-core` / `ai-service` (plus `dealer-platform` for the shared contract and config; IaC is `deploy/terraform`) |
| Auth | Password, Google, and Firebase sign-in; username is also the key for memberships and the JWT subject; JWT roles only `Platform.Admin` / `Dealer.User`; bind `app_user`→dealership. See [15-Data-Auth-and-Gateway.md](15-Data-Auth-and-Gateway.md) §8 |
| Gateway | Browser traffic only through Gateway; direct core / ai-service access must fail |
| Real AI | `ai-service` embeds the GitHub component in-process; failure must not display Pass |

Classroom demo: two dealerships and two staff isolated; Admin hitting vehicle APIs is rejected; missing price / finance missing APR → Blocked; one real ad through a real model; after a price change the old check cannot be exported.

## Delivery boundaries

Third-party production accounts, paid services, or authorization may be unavailable in an academic demo. Implement the requested workflow and use a clearly labeled simulation when live integration is technically inaccessible. Do not represent simulated activity as real. Keep the architecture within the active .NET 10, React, MySQL, and Gateway stack; do not revive retired Java or Vue implementations.

> C# was listed here while the stack was Java. It is no longer out of scope: the active backend **is** .NET 10 / ASP.NET Core, per [TECHNOLOGY-STACK.md](TECHNOLOGY-STACK.md). The client notes state C# as the preferred language.

### External integration limits

External actions requiring unavailable paid credentials or authorization must be represented honestly in demo mode. The requested workflow remains in scope. API compatibility beyond `/api/v1` and a full observability schema are not customer feature requests and are not required for this delivery.

## Historical proposal differences

The following appeared in early proposals or superseded drafts now under [archive/](archive/). This table records historical design differences only; it does not remove customer-requested functionality from the delivery baseline.

| Historical proposal item | Current delivery baseline |
|---|---|
| Visitor buyer site, public ad pages, inquiry form | Public landing page, plus the buyer site added 2026-10-21: `/shop` lists ready ads that pass the current check, and an inquiry files a `NEW` lead (design/21 SHOP-01–05) |
| Staff / Manager roles | JWT roles stay Admin / Dealer.User; since 2026-11-03 a dealership membership is `OWNER`, `MANAGER`, or `SALES` (design/15 §2.5, design/21 AUTH-26–27): the owner and the managers run the team, the owner alone owns join requests and the dealership profile, and an owner or a manager changes a member's role through `/team` within their scope, while the platform admin may also set `OWNER` |
| Recon work orders, sale-ready gates, archive | Vehicle work orders are in the delivery baseline; additional inventory states are not specified by the customer sources |
| Lead funnel, follow-up, deal transactions, sales page | Lead follow-up and current sales-funnel reporting are in the delivery baseline; transaction workflows beyond DMS sale and CRM linking require explicit source detail |
| Dashboard / KPI | Tenant-scoped `/dashboard` KPIs (DASH-01) and the sales report with stage history (CRM-16) and workshop settlement (WO-08); `/dms` remains the post-login page |
| In-app Publish / Unpublish to visitor pages | **Ready + export TXT** plus a simulated marketplace publish/unpublish workflow; no claim of external publication |
| stock #, mileage, color, list price/fees, preset images | Optional stock number, mileage, exterior colour, fuel type, and list price (DMS-18); the specification's required fields are unchanged; no fee fields |
| Single store, no row-level isolation | **Multi-tenant** (specification requires all three modules in the same dealership) |
| Single repo / server-side session | Four repos + Gateway + JWT |
| Async domain events / queues (easy to expand in the proposal) | Sync REST + single database; no Service Bus |

Where original customer sources mention capabilities that need unavailable external authorization or paid infrastructure, provide a demo mode where feasible and document precisely what is simulated. Do not mark customer-requested features Won’t solely to match the original small-MVP scope.

## Specification errata (PPT / v6 win)

1. **Auth = password, with email, username, or phone as the sign-in name**; the user chose this on 2026-10-08. Accounts register with a username plus an email and/or phone. Password hashing and admin-controlled dealership binding remain; the username also keys membership, audit, and the JWT subject. **Google ID-token sign-in was added 2026-10-15 as AUTH-23** (see [21-Feature-Extensions.md](21-Feature-Extensions.md) §6), which grants no role and no dealership, so access still follows erratum 10. See [15-Data-Auth-and-Gateway.md](15-Data-Auth-and-Gateway.md) §8.
2. **Add Assistant as specification section 7** (the specification has no such page; PPT requires a real-AI core feature → in-dealership read-only assistant).
3. **publish = Ready + TXT export** for the original scope. AD-16's later capstone extension adds an explicitly simulated marketplace publish/unpublish flow; it does not claim or perform external publication.
4. **Some OMVIC disclosures are review hints, not blockers** (year, new/used, warranty terms, prior use, finance term, lease term/payment/down). See [AI-PROTOCOL-AND-RULES.md](AI-PROTOCOL-AND-RULES.md) §C.0a.
5. ~~**Containerization** (NN-05: Docker images for the four apps, pushed to a registry, run as Container Apps).~~ **Dropped (2026-10-07), hosting corrected 2026-10-19:** the developer chose **Terraform + Azure Linux App Service**, so there is no Dockerfile, Compose file, container registry, or container host in this project. The three .NET services deploy as .NET 10 app artifacts to Linux App Service. The React SPA is a Linux App Service as well: `pm2 serve` hosts the built `dist/` with SPA fallback (`deploy/terraform/main.tf`). It is not Azure Static Web Apps. Rationale and the trade-offs accepted: [deploy/README.md](../deploy/README.md).

   **What is *not* affected.** NN-06 names "Bicep/Terraform/ARM", so `deploy/terraform` satisfies infrastructure as code on its own terms — that requirement is met, not reversed. NN-04 (live public cloud), NN-07 (CI/CD), and NN-08–11 (JWT/RBAC, HTTPS, Key Vault, no plaintext secrets) are unaffected. **NN-05 is the containerization item changed for this project; Terraform and Azure App Service remain the deployment approach.**
6. **Public landing page and VIN decode (added 2026-10-08, landing entry revised 2026-11-03).** Signed-out visitors at `/` see the product landing page and `Sign in`. The header has no create-account button. The sample ad checks end with **Check your own ads**, which opens `/register`, until a dealership enquiry flow exists. The page also has a public VIN decoder. The decoder and DMS Add vehicle form use dealer-core's vPIC proxy ([14](14-Backend-API-Contract.md) §4.6.1); it stores nothing. No inventory or buyer enquiry is exposed, so this is not the out-of-scope buyer site. Design: [13-Frontend-Engineering.md](13-Frontend-Engineering.md) §2. The requested implementation is part of the academic demo delivery baseline.
7. **Feature extensions from the client notes (added 2026-10-08).** `requirements/Dos Car dealership2.docx` raised five items. Per the user's explicit implementation direction, [21-Feature-Extensions.md](21-Feature-Extensions.md) records VIN decode, lead follow-up, reconditioning work orders without garage billing, local self-registration (username plus email and/or phone, password; sign in with any of them) with dealership access through the bind and join-request path in erratum 10, and Image Studio with MySQL-backed photos and automatic enhancement. Google ID-token sign-in was added 2026-10-15 (AUTH-23, see item 1); no other social provider is in scope. The client notes' Firebase **database** stack is not adopted — MySQL remains the only application database and no Firestore or Realtime Database call exists — but Firebase **Auth** was adopted on 2026-10-16 as an additional sign-in path; see item 9. DealerOps uses .NET, React, and MySQL. These features are part of the academic demo delivery baseline.

8. **Vehicle body type stored as an optional field (added 2026-10-16).** The vPIC decode returns a body class and the client notes list it among the values that seed a vehicle record, so `bodyType` is persisted and offered as a DMS list filter. It is **optional** on create and patch, defaulting to `OTHER`, which keeps the specification's eight required vehicle fields intact. It was briefly required; that made it a ninth required field outside the specification and has been reverted. Engine, country, and manufacturer from the decode stay display-only. See [21-Feature-Extensions.md](21-Feature-Extensions.md) VIN-03.

9. **Firebase Auth as an email/password sign-in path (landed 2026-10-16).** `POST /api/v1/auth/firebase` accepts a Firebase ID token and exchanges it for a DealerOps JWT; Firebase owns the password while DealerOps owns roles and dealership membership. Unverified emails are accepted (decided 2026-10-16; the earlier `email_verified=true` requirement blocked Firebase sign-up), but an existing email account is linked to a Firebase uid only when the email is verified. Platform administrators are refused. An unknown email creates an unbound `Dealer.User`, which gains no dealership access until bound (erratum 10). This uses Firebase Auth only; Firebase Database is not adopted. Three sign-in paths coexist: local password, Google ID token, and Firebase. This sign-in path is included in the academic demo delivery baseline.

10. **The dealership owner approves join requests (decided 2026-10-16, narrowed 2026-11-03).** An unbound account that asks to join a dealership appears in that dealership's owner inbox and on the owner's `/team` Join requests tab (`/api/v1/dealer/join-requests`). The owner approves it, which creates the membership as `SALES`, or rejects it. A manager's Team page is Members and Activity. The platform admin binds an account directly only while the dealership has no active owner, and that account becomes the first owner; afterwards the same admin action files a join request the owner approves. Dealer users still cannot create logins through the admin APIs. Owned by design/21 `AUTH-25`, `AUTH-27` and `AUTH-28`.

## Delivery scope history

On 2026-10-21, the user clarified that all reasonably implementable customer-source features are goals for the academic graduation demonstration. Earlier deferrals are superseded. Current adopted derived workflows include: DMS-17 and CRM-14 soft deletion, CRM-15 sales-funnel reporting, AD-15 global rule editor, AD-16 simulated marketplace publishing, and NFR-07 rate limits/SLO/retention. Do not label these features deferred or Won’t. Report any remaining limitation at the feature level.

The same day the earlier out-of-scope list was implemented where feasible ([21-Feature-Extensions.md](21-Feature-Extensions.md) §9): optional listing details (DMS-18), a payment ledger (PAY-01–04), a printable bill of sale (SALE-01), the `/dashboard` KPI page (DASH-01), lead stage history (CRM-16), workshop settlement (WO-08), a public `/disclaimer` page (AD-14), and the buyer site (SHOP-01–05). Not built, with reasons in design/21 §9: live marketplace publishing (needs partner API access and dealer credentials; AD-16 stays simulated), card payment processing (needs a merchant account), OCR (no vision model and no named document), and a message queue or second database (no requirement needs them).

Also on 2026-10-21 the user ruled that, as a finance project, every platform operation must be audited: sign-ins (including failures), creates, updates and deletes, with traceable history versions, and every record query newest first. This adds AUD-10–16 (requirements/iteration-1/DealerOps-Requirements.md §7), the admin and dealership audit logs (design/14 §9.2–9.3), the `previous_values` and `client_ip` audit columns (design/15 §8.8), and acceptance cases EXT-17–18 (design/21 §9). The same day the user ruled that customer and account phone, email and address are recorded in the audit by value, new and replaced (AUD-04); audit reads are limited to managers and the admin (AUD-17), and application logs still never carry contact values.

A further ruling the same day: staff cannot view audit data or the payment ledger and may only record payments. Record history, the dealership log and the platform log are manager-only or admin-only (AUD-17); the ledger read and payment removal are manager-only (PAY-05, design/21 §9, AUTH-27). Acceptance case EXT-19 (design/21 §9) covers it.

On 2026-11-03 those read rules moved onto the membership tiers. A sales member cannot view audit data or the payment ledger and may only record payments. The owner and the managers read record history, the dealership log and the ledger. The platform log stays admin-only (design/15 §2.5, design/21 AUTH-27).

Iteration-3 change requests from the second client review are filed under `requirements/iteration-3/` and indexed in its `README.md`; each file records the request, the decisions and what was not built.

On 2026-12-07 two change requests were added to scope and implemented the same day:

- **Admin dealership profile, search and ad rules** (`requirements/iteration-3/CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md`; design/21 §7.1): DLR-01–DLR-07 and AD-18. The platform admin records the OMVIC dealer number (unique), HST number and mailing address (all three required), staff headcount, private notes and attachments (PDF/JPEG/PNG, 10 MB, 10 files) on a dealership, searches dealerships by name or phone, and defines contains / not-contains phrase rules for ad compliance. Questions Q1–Q7 were ruled as the defaults; notes and attachments are admin-only and are removed from the dealership's own activity log. Not built: a plain-language rule checked by the AI.
- **Shared inventory, vehicle view and customer files** (`requirements/iteration-3/CR-Shared-Inventory-and-Customer-Files-2026-12-07.md`; design/21 §11): DMS-21 (Owners and Managers read other active dealerships' in-stock and sold vehicles, never cost, source, buyer, payment, customer, lead, work-order or audit data), DMS-22 (vehicle View pop-up with photos), DMS-23 (row photo), CRM-17 (Owner-only customer CSV export, count-only audit) and CRM-18 (customer ID documents: JPEG, PNG or PDF by content, 5 MB, 3 per customer, listed and downloaded by the Owner only). This is the one exception to "dealership A cannot see dealership B" (design/15 §2.7). Open client questions: whether list price stays visible to other dealerships, and whether Managers may also export customers or view ID documents.

On 2026-12-09 the dealership owner's feedback (`requirements/iteration-3/CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md`; design/21 §13) was decided by Robin, who was delegated the questions, and implemented the same day (decisions in the CR's §7):

- **CRM-19**: one current status per customer, Test drive or Purchased, with an in-stock car picker (required for Purchased); Purchased is a CRM statement and does not sell the car; a DMS sale to a CRM customer sets Purchased.
- **CRM-20**: a read-only customer View pop-up using the existing customer, lead and attachment routes.
- **DMS-24**: HST and the customer total on the sale, from one configured rate (`Sales:HstRate`, default 0.13); the payment ledger balance is against the HST-inclusive total; gross profit, revenue and the sales report stay pre-tax.
- **DMS-25**: an Owner or Manager returns a sold vehicle to inventory with a required reason; the undone sale is kept in `vehicle_sale_return` and the buyer link is removed.
- **DMS-26**: the Owner or a Manager allows an individual Sales member to see other dealerships' inventory (off by default).

Deferred or not built from that request: a per-dealership or per-province tax rate; licensing, fees, warranty, financing and trade-in in the customer total; a refund workflow (a vehicle with recorded payments cannot be returned until the payments are removed); and any restriction on a dealership's own inventory, which Sales members always keep because they need it to sell, link customers and follow up leads.

On 2026-12-14 the dealer-level feedback (`requirements/iteration-3/CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md`; design/21 §14) was decided by Robin, who was delegated the questions, and implemented the same day (decisions in the CR's §3):

- **SHOP-11**: a vehicle search on `/shop` across every active dealership's publicly listed vehicles, each shown with its dealership; anonymous `GET /api/v1/public/vehicles?q=`.
- **DMS-27**: the sales report for a custom From–To date range, both days included.
- **DMS-28**: print the sales report with the dealership name and period.
- **DMS-29**: print a vehicle sheet (dealership name and eight listing fields) from the DMS View pop-up.
- **DMS-30**: a discount on the sale and a printable invoice for each sold vehicle in the client's template layout.

Deferred or not built from that request: a stored invoice sequence or invoice history (the number is derived from the sold date and vehicle id), invoice e-mail or PDF generation on the server (printing uses the browser), and other invoice lines such as licensing, warranty or trade-in.

On 2026-12-15 the dealer-level feedback (`requirements/iteration-3/CR-Dealer-Level-Title-Fees-Tax-Deal-2026-12-15.md`; design/21 §15) was decided by Robin, who was delegated the questions, and implemented the same day (decisions in the CR's §3):

- **DMS-31**: the title a vehicle is purchased with (`CLEAN` / `SALVAGE` / `REBUILT` / `AS_IS`), required on every vehicle added, and the title it is sold with, recorded separately because a vehicle bought `AS_IS` can be sold `CLEAN`; the Owner or a Manager corrects a recorded sell title. **Unfit** is no longer offered when a vehicle is added or edited, and stays in the Condition filter so older rows remain findable.
- **DMS-32**: the sales-tax rate is picked per sale from a configured list of provincial rates, starting from the dealership's configured rate, and is stored with the sale.
- **DMS-32 / DMS-33**: the dealer picks the per-sale tax rate (federal and provincial tax shown apart), and the fixed office fee is replaced by as many named fee lines as the dealer needs (at most 20), taxed with the sold price and listed on the invoice.
- **DMS-34**: money received when the sale is recorded goes on the sale's payment ledger, and the Sell pop-up shows the due balance.
- **DMS-35**: a **Deal** page of sold vehicles, in the DMS layout, with the buyer from the CRM and the sell title editable by the Owner and Managers.
- **DMS-36**: other dealerships' inventory offers 10, 50 or 100 rows per page and drops the Dealership column.
- **DMS-37**: the condition a vehicle is sold in is recorded apart from the condition it was bought in, so a vehicle bought `AS_IS` can be sold `CERTIFIED`; the Owner or a Manager corrects it on the Deal page with the sell title.
- **CRM-21**: a buyer who is not in the CRM is added from the Sell pop-up and created with the sale; a customer linked to an in-stock vehicle is shown as a test drive or hold, not as the buyer.
- **CRM-22**: a test drive is its own record in `vehicle_test_drive`, so several customers drive the same in-stock vehicle one after another and none of them holds it; ownership stays the single customer-vehicle link the sale creates.

Deferred or not built from that request: a stored per-dealership or per-province tax rate; editing a recorded sale's fee lines, price or buyer (only the sell title and sell condition may be corrected); editing or deleting a recorded test drive; and invoice lines beyond the dealer's own fee names.

The test-drive lock was first decided display-only and reopened by the external review the same day; CRM-22 above is what was built.

| Role | Name | Repo focus |
|---|---|---|
| A | Bedgel Fadhil Ndam Woukouo | `dealer-web` (5 pages + floating assistant) |
| B | Jackson Warga | `ai-service` + platform first draft |
| C | Logan Jones | `dealer-gateway` + `dealer-core` |
| Lead | Yuandong Yang (Robin) | Full stack across all repositories, Terraform and release |
