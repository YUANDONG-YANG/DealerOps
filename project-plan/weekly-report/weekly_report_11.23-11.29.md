# Weekly report — 23 – 29 November 2026 (ISO week 48)

| Field | Value |
| --- | --- |
| Phase | Sprint 3 close |
| Active days | 23 and 25 November |
| Commits | 15 (`5faa4e7` … `c3c9737`) |
| Contributors | Yuandong Yang (Robin), recorded under `robin` |
| Volume | +3,353 / −361 text lines over 60 files, plus binary PDFs, screenshots, DOCX/PPTX/XLSX files and two deleted PDF exports |
| Milestones | System design page reworked and corrected 23 November; delivery page added 25 November; no commits 26–29 November |

## Progress against the plan

Last week produced the Sprint 3 documentation set. This week went into checking it against the
running system and fixing whatever did not match. The system design page got a traceability spine
and a list of factual corrections, the API contract summary was brought in line with the shipped
code, the Status Report 3 counts were reconciled, and a new delivery page was added and then
corrected. A current-version regression run on the .NET/React stack surfaced three Playwright
failures. All three were defects in the specs, not in the product, and all three were fixed. No
product code changed this week. Work stopped after 25 November.

## Summary of activities

**1. Reworked the system design page around an end-to-end traceability spine.** A new §8.0 follows
one sale from the business goal down to the tables, the gateway route, the owning service, the
enforcement rules and the deployment boundary, and gives the same six columns for every other flow.
The FLOW-01 to FLOW-08 keys now run through the flow headings, the data model and the feature
deep-dives, and §11 gained an entity-relationship diagram (`5faa4e7`). The page now presents itself
as a guided overview, names the canonical design document beside each topic, and gives
implementation, client acceptance and deployment status separately.

**2. Corrected the claims that did not match the running system.** The same review found seven
statements on the design page that were wrong. The VIN conflict is `400 VIN_DUP`. A CRM buyer is
recorded through the `customer_vehicle` link. Optimistic locking covers six entities, not every
write. A platform-level audit row has no `dealer_id`. A dealership has at most one active owner.
EF Core, not Flyway, owns the schema (`5faa4e7`). The API conventions were aligned next: the paged
envelope field is `totalElements`, the error envelope differs between Core and Gateway, and
`work_order` and `sales_lead` were added to the contract's list of versioned writes in
`design/14-Backend-API-Contract.md` (`b51ef64`). The review and a later recheck against the current
version are kept in `design/presentation/DealerOps-System-Design-Review.md` (`b12809e`).

**3. Reviewed and reconciled Status Report 3.** A review of the report was added (`668e8dd`). The
report said seven themes were delivered in its prose and eight in its status table. It now states
that eight of nine are delivered and names the two open client requests the ninth theme holds:
replacing public sign-up with a dealership inquiry, and full VIN-to-model matching. The unqualified
"development is complete" wording was changed to "planned implementation scope is complete". The
two architecture slides were cropped and enlarged by 24 and 29 percent (`2317395`, `9141401`).

**4. Rebuilt the capstone poster and removed stale PDF exports.** The poster now uses committed
local assets (logo, QR codes, screenshots), so it renders without fetching anything, and both poster
PDFs were re-exported. The 16–22 November weekly report was added in the same commit (`f690129`).
`output/pdf` held a stale system-design export and a second copy of the poster. Both were removed,
and the design page's links now point at what the repository still ships (`04ebb9f`, `cc3b8ba`).

**5. Fixed three Playwright specs that failed for test reasons.** Two Leads UI specs still treated
the customer filter as a plain text box. The filter is now a typeahead whose suggestion list covered
the next control, so both specs ran into the 90-second timeout. They now commit the typed text with
Enter (`3299e1f`). The repeat-inquiry API spec (SHOP-04 / CR-051) copied the first buyer's phone and
email but not the name. A returning buyer is matched on phone and name, so Core correctly opened a
second lead. The spec now carries the name over (`5294d41`).

**6. Added the delivery page and corrected it.** `delivery/index.html` (312 lines) was added with
corrections already applied (`c3c9737`). Internal delivery confirmation (self-confirmed,
23 October) is kept separate from client acceptance, which has not been obtained. The CI description
now matches the real path- and branch-filtered triggers and the Terraform job's validation-only
scope. The deploy example defaults to a plain apply, and `--seed` sits behind its own warning. The
test figures are split by date, stack and environment, and the regression is reported as 458 of 463
with the skip reasons.

**7. Separate CPRG-305-B coursework.** The Unit 8–12 submissions were refreshed and given document
analyses (`8612893`). The CPRG-305-B final project report, evidence and attachments were added
(`fb2a28c`, `2e06315`). This coursework belongs to a different class. It touches the capstone in
one way: its current-version regression (463 cases) was run against DealerOps, and that run is
what found the three spec defects in item 5. The report first logged DEF-004 as an open product
defect. It was then corrected to a closed test-suite defect, so the regression now shows no open
application defect.

## What was delivered

- A system design page with an end-to-end traceability spine, an ERD and statements that match the running system, with its review recorded.
- An API contract summary that agrees with `PageResponse.cs`, the error envelopes and the versioned writes.
- A reconciled Status Report 3 and an updated presentation with larger architecture slides.
- A self-contained poster with local assets and re-exported PDFs, with the stale `output/pdf` exports removed.
- Three Playwright specs fixed. The current-version regression ran 463 cases: 458 executed, 458 passed, 0 failed, 5 skipped.
- A new delivery page that keeps internal confirmation separate from client acceptance, and states the CI, deploy and test facts accurately.

## Impediments and how they were handled

- **The documents claimed more than the system does.** A line-by-line recheck of the design page,
  the status report and the delivery page against the code found wrong field names, overstated
  scope and acceptance claims nobody had given. Each was corrected in place, and the reviews were
  recorded.
- **Test failures looked like product defects.** Three regression failures pointed at Leads and the
  repeat-inquiry path. Each was traced to the spec, not the product, before any product code was
  touched, and DEF-004 was withdrawn as a product defect.
- **The AI provider throttled under parallel load.** Three buyer-site and advertising cases were
  skipped when the provider returned `AI_UNAVAILABLE` under six workers. They passed when re-run one
  at a time against the live provider.

## What went well

The fixes went into the review material, not the product. Every product behavior the regression
touched was already correct. The design page, the API contract, Status Report 3 and the delivery
page now describe the same system, with the same numbers. Where a status is still open, such as
client acceptance or VIN-to-model matching, the documents now say so instead of glossing over it.

## Carried into the next week

- Hold a client acceptance session. Client acceptance has not been obtained, and the delivery page records it as pending.
- Settle the two open client requests: the fields and recipient for the dealership inquiry, and the scope of VIN-to-model matching.
- Present the Sprint 3 deck, and keep the design and delivery pages in step with any late changes.
- Back up Azure to the seed before the next destructive deployment.
