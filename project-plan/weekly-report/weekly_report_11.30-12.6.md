# Weekly report — 30 November – 6 December 2026 (ISO week 49)

| Field | Value |
| --- | --- |
| Phase | Iteration 3 — client change requests |
| Active days | 30 November and 2 December |
| Commits | 11 (`d52d0f5` … `0638ba1`) |
| Contributors | Yuandong Yang (Robin), recorded under `robin` |
| Volume | +5,238 / −118 text lines over 70 files, plus 30 binary files (DOCX, XLSX, PDF, PNG and the Status Report 3 Office files) |
| Milestones | Vehicle sharing and dealer community built as a client-review demo and accepted locally 2 December; AI rules check added the same day; no commits 3–6 December |

## Progress against the plan

Last week closed Sprint 3 with the documents matching the running system, and left client
acceptance and the open client requests as the next steps. This week the client's second review
produced two new requests: a share button on each inventory vehicle for Facebook and Instagram, and
a community where managers and salespeople of all dealerships can exchange information. Both were
analysed, built on 2 December as a demo the client can try before answering the open questions,
covered by Playwright, and accepted locally by Robin the same day. An AI check of community messages
against the community rules was added on top. The delivery page, design page and deploy guide were
brought in step. Client acceptance is still pending, and the scope questions for the new features are
still open.

## Summary of activities

**1. Analysed the two client requests and recorded the open questions.**
`requirements/iteration-3/CR-Community-and-Social-Share-2026-12-02.md` sets out what exists today,
the platform limits (Facebook accepts a share link; Instagram accepts no post from a web link), the
risks of a cross-dealership space (competitors discussing prices, customer personal information,
moderation) and three delivery options for the community: a polled forum, realtime chat, or an
external Slack or Discord space. It ends with six questions for the client (Q1–Q6). A separate
fastest-path review sits beside it (`REVIEW-Community-and-Social-Share-2026-12-02.md`). Both were
added in `94b9725`.

**2. Built vehicle sharing (SHOP-06 – SHOP-10).** A public vehicle page
`/shop/{slug}/vehicles/{vehicleId}` shows one listed vehicle with its photo, the dealership card and
the inquiry form. A server-rendered share route returns Open Graph tags so Facebook shows a preview.
The DMS list shows **Share** only on a vehicle the buyer site lists, so a social post cannot bypass
the OMVIC ad check, and the shared content carries no list price, VIN or cost. The dialog offers
Facebook, Instagram through the device share sheet, copy link and download photo, and every share
writes an audit row with its channel. Core gained `Share:WebOrigin` and `Share:GatewayOrigin`, set by
Terraform in the cloud and by `e2e-stack.sh` in tests. Automatic posting as the dealership's page is
not built: it needs Meta app review and each dealership's credentials (`94b9725`).

**3. Built the dealer community (COMM-01 – COMM-11).** `/community` is one platform-wide forum for
the owners, managers and salespeople of every active dealership. It has three starter channels, and
the platform admin moderates: it creates channels and deletes any message but cannot post. Each
message shows the author, dealership, logo and role as at posting time. Text only, up to 2,000
characters; the page refreshes every 10 seconds and is not a realtime chat. After the first demo
review the same day, `Market talk` and `Tips and tools` gained fixed topic lists with a filter
(COMM-10), and every message gained a one-level reply thread (COMM-11) (`94b9725`, `570ae13`). This
is the first data shared across dealerships, so `design/15-Data-Auth-and-Gateway.md` §2.6 records it
as a narrow exception to the tenant rule, and the Gateway now lets the platform admin reach
`/api/v1/community`. Edit, report, member suspension and recorded terms acceptance are later scope.

**4. Added an AI check of community messages (COMM-12).** Before a message or reply is stored, Core
sends its text to the AI service, which judges it against the community rules. A message that posts
customer personal information, or discusses prices or terms with other dealerships, is rejected with
a 400 that names the rule, and nothing is stored or audited. When the AI service is unavailable the
message is posted unchecked and left to moderation, so an AI outage never stops the community. The
message text is never logged (`0638ba1`).

**5. Accepted the demo locally and brought the delivery material in step.** The community docs,
README and API summary were corrected to mention topics, replies and logos (`2d5950b`). The delivery
page and the system design page gained the iteration-3 work, with the share and community demo
marked "accepted locally" and client review "pending" (`09871e2`). `bf549c4` recorded Robin's local
acceptance in `design/21-Feature-Extensions.md` and the CR files, and fixed requirement ranges that
still read COMM-01–10. The iteration-3 Playwright run on the private e2e stack at `570ae13` executed
67 cases and passed all 67, with one skip (SRC-06, guarded by a legacy-data condition the API cannot
create). It covered the six iteration-3 specs, not the full suite. The Status Report 3 document and
deck were updated in the same commit as the feature (`94b9725`).

**6. Made the deploy guide say when to use `--seed`.** `deploy/README.md` now gives two commands
by the state of Azure: `--apply --seed` for a new or emptied environment, and plain `--apply` for one
that already holds demo data. It also shows how to load data into an environment that was deployed
without `--seed` without redeploying the apps (`ec13e14`).

**7. Separate CPRG-305-B coursework.** The Assignment 3 templates and their analysis were added
(`5b889e3`). The final submission followed: test execution report, defect tracking workbook,
functional test evidence with twelve screenshots of DealerOps, and a peer assessment (`2223ce6`).
The test execution report was then rewritten to fill the rubric gaps (`137adec`). This work belongs
to a different class and changes nothing in DealerOps. The weekly report README was brought up to
date in `d52d0f5`.

## What was delivered

- A change-request analysis and delivery review for vehicle sharing and the dealer community, with six open client questions.
- Vehicle sharing to Facebook and Instagram, limited to vehicles the buyer site lists and audited per share.
- A platform-wide dealer community with channels, topics, replies, dealership identity on each message and admin moderation.
- An AI rules check on community messages that fails open when the AI service is down.
- API and UI Playwright specs for share and community; the iteration-3 run passed 67 of 67 executed cases.
- Updated contract (`design/14`, `openapi.yaml`), tenancy (`design/15`), requirements (`design/21`), delivery page, design page and deploy guide.

## Impediments and how they were handled

- **The community breaks the tenant rule.** Every other record belongs to one dealership. The
  community was kept narrow: it holds no business data, the dealership on a message is a snapshot
  that never scopes a read, and the exception is written into `design/15` §2.6 with its own
  isolation cases.
- **Instagram has no web share link.** Phones use the browser's share sheet with the photo and
  caption; desktops copy the caption and download the photo. Automatic posting was left out because
  it depends on Meta app review the team does not control.
- **The scope is not settled.** Price on shared posts, live chat versus forum, who may join, who
  moderates and how long messages are kept are still the client's call. The demo was built so the
  client can answer with something to try, and the unbuilt items are listed as later scope instead
  of being guessed.
- **Two commit messages say only "update weekly report".** `94b9725` and `570ae13` carry the share
  and community feature, not a weekly report. They are described here by the files they changed.

## What went well

Both requests went from client feedback to a working, tested demo in one day, because they reused
what was already there: the buyer-site listing rule, the OMVIC gate, the public photo route, the
audit service and the AI service's internal endpoint pattern. Each feature landed with its contract,
tenancy notes, requirements and Playwright cases in the same change. The delivery page keeps
"accepted locally" apart from client acceptance, so nothing claims more than has happened.

## Carried into the next week

- Show the share and community demo to the client and get answers to Q1–Q6 in the change request.
- Hold the client acceptance session that is still pending from Sprint 3.
- Settle the open dealership-inquiry request; on 7 December it became the dealership registration details, phone search and admin-defined ad rules work (DLR-01 – DLR-07, AD-18).
- Run the full Playwright suite after COMM-12, since the 67-case run predates it.
- Back up Azure to the seed before the next deployment that uses `--seed`.
