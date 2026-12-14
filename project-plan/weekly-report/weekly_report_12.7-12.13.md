# Weekly report — 7 – 13 December 2026 (ISO week 50)

| Field | Value |
| --- | --- |
| Phase | Iteration 3 — client change requests |
| Active days | 7 and 9 December |
| Commits | 26, including 2 merges (`8f859a8` … `2119f9f`) |
| Contributors | Yuandong Yang (Robin), recorded under `robin` (15) and the GitHub account `YUANDONG-YANG` (11) |
| Volume | +9,322 / −895 text lines over 161 files, plus 2 binary files (the peer review sheet and last week's report PDF) |
| Milestones | Three client change requests built: admin dealership details and ad rules (7 December), shared inventory and customer files (7 December, deployed 8 December), owner feedback on customer status, HST and returns (9 December); first full-suite run of the iteration, 570 of 610 passed |

## Progress against the plan

Last week ended with the share and community demo waiting for the client, the dealership-inquiry
request still open, and a full Playwright run owed after COMM-12. This week the client answered with
three rounds of feedback instead of one, and all three were built: the admin's dealership
registration details, phone search and ad rules on 7 December; shared inventory, a vehicle view
and customer files the same evening, deployed to Azure on 8 December with a client update; and the
owner's five requests on customer status, sale tax, returns and Sales access to shared inventory on
9 December. The full suite was run for the first time since the iteration began. It found one real
UI bug, which was fixed the same morning. Client acceptance is still pending, and each request ends
with questions the client has yet to confirm.

## Summary of activities

**1. Built the admin's dealership details, phone search and ad rules (DLR-01 – DLR-07, AD-18).**
A new dealership now records its OMVIC dealer number, HST number and mailing address, with
**Same as contact address** to copy it. The admin sees the staff headcount, keeps private notes and
attachments on each dealership, and can search dealerships by phone. The admin can also add phrase
rules an ad must or must not contain, for every ad or one ad type, as Block or Review; they run
after the fixed OMVIC checklist, and a rule change makes earlier checks out of date. `CR-Admin-Dealer-Profile-Search-Rules-2026-12-07.md`
records the client's rulings on Q1–Q7, and `CLIENT-VERIFICATION-2026-12-07.md` walks the client
through checking each change on the cloud demo (`8f859a8`, docs aligned in `eed9ba7`, remaining
acceptance cases in `f35995a`).

**2. Settled who sees the dealership details in the activity log (Q3).** The first pass hid the
dealer number, HST number, mailing address, headcount and notes from the dealership's own audit
log, including older rows (`418aea6`). Robin then refined the ruling: those details are the
dealership's own, so its owner and managers see them again, and only the admin's notes stay
private, with even the set/unset flag removed from older rows (`d9f5d3b`). Notes and attachments
remain visible only to the platform admin. The same change moved the AI-dependent COMM-12 cases to a
serial Playwright project that runs after the parallel specs, so the provider's rate limit no
longer skips them.

**3. Built shared inventory, the vehicle view and customer files (DMS-21 – DMS-23, CRM-17,
CRM-18).** The change request `CR-Shared-Inventory-and-Customer-Files-2026-12-07.md` was written and
decided the same evening (`f93755e`, `af7d64e`). Owners and Managers can now browse other
dealerships' in-stock and sold vehicles read only, without cost, source or buyer fields; every
vehicle has a View pop-up with its details and photos; and each inventory row shows a photo beside
year, make and model (`5a8fda3`, merged in `77f5278`). On the customer side the Owner can export
customers to CSV and attach up to three ID documents to a customer, JPEG, PNG or PDF of at most 5 MB,
listed and downloaded by the Owner only (`1dc393e`, merged in `b969214`). Review follow-ups checked
the document limit under a customer lock so two uploads cannot both pass it, kept the document list
current, aligned the row photos, and fixed an API spec (`9855e7b`, `dc12aa9`, `45daa38`). The
requirements were marked implemented and the design documents refreshed (`0f4c4ce`, `76cf6bd`). The
build was deployed to Azure on 8 December with the client update
`CLIENT-UPDATE-Shared-Inventory-and-Customer-Files-2026-12-07.md`.

**4. Built the owner's feedback (CRM-19, CRM-20, DMS-24 – DMS-26).** `CR-Owner-Level-CRM-DMS-Inventory-2026-12-09.md`
records the five requests and the decisions Robin took on the client's behalf. A customer now has a
required **Status**, Test drive or Purchased, with a picker of in-stock cars, and a read-only View
pop-up. The sell pop-up shows HST at 13% and the customer's total, which the drawer, the View pop-up
and the bill of sale repeat, and the payment ledger balances against that total. An Owner or
Manager can return a sold vehicle to inventory with a required reason; the undone sale is kept as
history and audited. On Team › Members the Owner or a Manager can let an individual Sales member see
other dealerships' inventory. The work came in seven commits titled only "update cr": the feature
and its specs (`3fadbc5`, 70 files), the contract and acceptance cases (`b0a48de`), a CRM fix
(`be8eab0`), the client update, API summary, scope baseline and delivery page (`7eaf902`), spec and
analysis touch-ups (`f7048a2`), the design page, frontend engineering and Playwright README
(`9e659ae`), and a contract correction (`77e565a`).

**5. Ran the full Playwright suite.** On 9 December the whole suite of 610 tests ran on the private
e2e stack: 570 passed, 1 failed, 24 were skipped and 15 did not run, because the AI service was down
for the serial COMM-12 cases. The failure was real: right after a car was linked, the customer edit
drawer still offered it (CRM-19, AT-29). `be8eab0` fixed it, and the CRM specs then passed 49 of 49
twice. `2119f9f` pointed the e2e stack's Core at the same AI service the gateway health check uses,
so the AI-dependent cases see the service the health check reports.

**6. Project records.** Last week's report and the delivery page's 7 December state were committed
(`7b1fa4d`), and the capstone peer review sheet was filled in (`2e4a10e`).

## What was delivered

- Dealership registration details, phone search, admin notes and attachments, and admin-defined ad rules, with a client verification guide.
- A settled audit-log rule: the dealership sees its own registration details; the admin's notes never appear in its log.
- Read-only shared inventory, a vehicle View pop-up, row photos, Owner-only customer CSV export and customer ID documents, deployed on 8 December.
- Customer status and view, HST and the customer's total on every sale, audited returns to inventory, and per-member Sales access to shared inventory.
- Three change requests with their decisions, two client updates, and updated contract (`design/14`, `openapi.yaml`), tenancy (`design/15`), requirements (`design/21`), acceptance (`design/16`), delivery page and design page.
- A full-suite run (570 of 610 passed), its one failure fixed and re-run 49 of 49.

## Impediments and how they were handled

- **Three requests in one week.** Each was written down as a change request with its decisions
  before any code, so the client can see what was assumed. Where the client delegated, Robin decided
  and the decision is recorded for the client to confirm.
- **The Q3 ruling changed the same afternoon.** The first reading hid too much from the dealership.
  The refined rule keeps the dealership's own details and hides only the admin's notes, applied to
  older rows when the log is read rather than by rewriting history.
- **Shared inventory is a second exception to the tenant rule.** It is read only, drops cost, source
  and buyer fields, refuses the Owner or Manager of an inactive dealership, and is written into `design/15` §2.7 with its own
  isolation cases.
- **The AI provider limits the test run.** Under the parallel run the provider rate-limits, so the
  AI-dependent cases moved to a serial project; on 9 December the service was down, and those 15
  cases remain to be run.
- **Seven commits say only "update cr".** They carry the owner-feedback feature and its documents,
  and are described here by the files they changed.

## What went well

Three rounds of client feedback were each turned into a written change request and a working build
within a day. Each landed with its contract, requirements and Playwright cases in the same change,
and the first full-suite run of the iteration caught a real bug before the client did.

## Carried into the next week

- Run the full suite again with the AI service up, so the serial COMM-12 cases run.
- Get the client's answers on the open questions in the three change requests, and on the share and community demo.
- Hold the client acceptance session that is still pending from Sprint 3.
- Prepare the final capstone showcase and the technical handoff archive.
- Back up Azure to the seed before the next deployment that uses `--seed`.
