# Second client review

This folder records the client feedback received after the iteration-2 delivery, starting 2026-11-09.

The earlier requirements remain the baseline: `requirements/iteration-1/DealerOps-Requirements.md`, as changed by `requirements/iteration-2/`. Each file below records one piece of feedback, how the team interpreted it, and the decisions taken.

| File | Feedback | Requirement | Status |
|---|---|---|---|
| `CR-Vehicle-Source-Other-2026-11-09.md` | Add a custom source for vehicles acquired from "Other", and filter by it; legacy blank, PATCH and trim-then-length rules settled after review | DMS-19 (design/21) | Implemented |
| `CR-Vehicle-Source-Other-2026-11-09.md` | Record the name and address of whoever the vehicle was acquired from, for any source (the client's original request) | DMS-20 (design/21) | Implemented 2026-11-10 |
| `REVIEW-Vehicle-Source-Other-2026-11-10.md` | Review of DMS-19 (findings R1–R6) | DMS-19, DMS-20 | Resolved 2026-11-10 |
| `CR-Community-and-Social-Share-2026-12-02.md` | Share each inventory vehicle to Facebook and Instagram | SHOP-06–SHOP-10 (design/21) | Demo built and accepted locally by Robin 2026-12-02; client review pending |
| `CR-Community-and-Social-Share-2026-12-02.md` | Community chat for managers and salespeople of all dealerships | COMM-01–COMM-11 (design/21) | Demo built and accepted locally by Robin 2026-12-02; client review pending |
| `CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md` | Admin: dealer number, HST number, mailing address, staff count, notes and attachments on a dealership; search dealerships by phone as well as name; add a new ad compliance rule | DLR-01–DLR-07, AD-18 (design/21 §7.1) | Implemented 2026-12-07; Q1–Q7 ruled the same day as the defaults |
| `CLIENT-VERIFICATION-2026-12-07.md` | Steps for the client to verify DLR-01–DLR-07 and AD-18 on the cloud demo, with questions Q1–Q7 | DLR-01–DLR-07, AD-18 | Sent with the 2026-12-07 deployment |
| `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` | Owners and managers see other dealerships' inventory, read only | DMS-21 (design/21 §11) | Implemented 2026-12-07 |
| `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` | A pop-up with a vehicle's full details and photos | DMS-22 (design/21 §11) | Implemented 2026-12-07 |
| `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` | A photo of the vehicle beside year, make and model in the inventory table | DMS-23 (design/21 §11) | Implemented 2026-12-07 |
| `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` | The owner exports customers to a downloadable sheet | CRM-17 (design/21 §11) | Implemented 2026-12-07 |
| `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` | Attach an ID document when adding or editing a customer | CRM-18 (design/21 §11) | Implemented 2026-12-07 |
| `CLIENT-UPDATE-Shared-Inventory-and-Customer-Files-2026-12-07.md` | For the client: how DMS-21–DMS-23, CRM-17 and CRM-18 work and how to check them on the cloud demo, with two open questions | DMS-21–DMS-23, CRM-17, CRM-18 | Sent with the 2026-12-08 deployment |
| `CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md` | Owner-level feedback: CRM customer status and view, sale HST/total, sold-vehicle return and Sales inventory restriction | CRM-19, CRM-20, DMS-24–DMS-26 (design/21 §13) | Implemented 2026-12-09; decisions in its §7 |
| `CR-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md` | Dealer-level feedback: search cars across dealerships on the buyer site, sales report for a date range and its print, print a vehicle sheet from View, an invoice for each sold car (template `INVOICE LAYOUT FOR DESIGNER.pdf`) | SHOP-11, DMS-27–DMS-30 (design/21 §14) | Implemented 2026-12-14; decisions in its §3 |
| `INVOICE LAYOUT FOR DESIGNER.pdf` | The client's invoice template for DMS-30 (client source; the invoice page follows its layout) | DMS-30 | Received 2026-12-14 |
| `CLIENT-UPDATE-Dealer-Level-Search-Reports-Print-Invoice-2026-12-14.md` | For the client: how SHOP-11 and DMS-27–DMS-30 work and how to check them on the cloud demo, with the choices to confirm | SHOP-11, DMS-27–DMS-30 | Draft, to send with the next deployment |
| `CLIENT-UPDATE-Owner-Level-CRM-DMS-Inventory-2026-12-09.md` | For the client: how CRM-19, CRM-20 and DMS-24–DMS-26 work and how to check them, with open questions | CRM-19, CRM-20, DMS-24–DMS-26 | Draft, to send with the next deployment |

## Current business and development design

All December additions through 2026-12-09, including COMM-12 AI moderation added after the initial community request, are indexed in [design/21 section 12](../../design/21-Feature-Extensions.md#12-december-2026-design-coverage). Use [business flows](../../design/00-Current-Development-Design.md), [development design](../../design/DEVELOPMENT-DESIGN.md), [frontend design](../../design/13-Frontend-Engineering.md), and [acceptance](../../design/16-Acceptance-and-Test.md) together. Source decisions and deferred client questions remain authoritative; a design refresh does not change their acceptance status.
