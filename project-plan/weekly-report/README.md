# DealerOps weekly reports

One report per calendar week, from the first commit on 21 September 2026 to the current week.
Weeks are ISO weeks (Monday to Sunday); the project happens to start on a Monday, so every week
is a clean seven-day block. Each report is kept in three forms: the Markdown file listed below, an
HTML copy under `html/` and a PDF exported from that HTML under `html/pdf/`, all with the same name.

| Week | Report | Sprint | Commits | Theme |
| --- | --- | --- | --- | --- |
| 21 – 27 Sep | [weekly_report_9.21-9.27](weekly_report_9.21-9.27.md) | Pre-sprint setup | 37 | Workspace, design baseline, first Java/Vue stack, public demo experiments |
| 28 Sep – 4 Oct | [weekly_report_9.28-10.4](weekly_report_9.28-10.4.md) | Pre-sprint setup | 12 | Authentication reversed from Entra to the client's username/password |
| 5 – 11 Oct | [weekly_report_10.5-10.11](weekly_report_10.5-10.11.md) | Pre-sprint setup | 25 | Local stack, Groq as the AI provider, Terraform and repository hygiene |
| 12 – 18 Oct | [weekly_report_10.12-10.18](weekly_report_10.12-10.18.md) | Sprint 1 | 57 | Stack change: .NET 10 + React replace Java + Vue, in the cloud too |
| 19 – 25 Oct | [weekly_report_10.19-10.25](weekly_report_10.19-10.25.md) | Sprint 1 | 32 | Delivery extensions, manual bug hunt, one-command deploy, Status Report 2 |
| 26 Oct – 1 Nov | [weekly_report_10.26-11.1](weekly_report_10.26-11.1.md) | Sprint 1 close | 8 | Observability, English-only sweep, Azure deployment fixes |
| 2 – 8 Nov | [weekly_report_11.2-11.8](weekly_report_11.2-11.8.md) | Sprint 2 | 18 | The 3 November client change request, Status Report 3, seed tooling |
| 9 – 15 Nov | [weekly_report_11.9-11.15](weekly_report_11.9-11.15.md) | Sprint 2 / Iteration 3 | 16 | DMS-19 and DMS-20, audit snapshots, acceptance coverage, seed refresh |
| 16 – 22 Nov | [weekly_report_11.16-11.22](weekly_report_11.16-11.22.md) | Sprint 3 | 20 | Sprint 3 status report, project plan, presentation deck, self-contained system design page and user manual |
| 23 – 29 Nov | [weekly_report_11.23-11.29](weekly_report_11.23-11.29.md) | Sprint 3 close | 15 | Design page traceability and corrections, Status Report 3 reconciled, three spec fixes, delivery page |
| 30 Nov – 6 Dec | [weekly_report_11.30-12.6](weekly_report_11.30-12.6.md) | Iteration 3 | 11 | Vehicle sharing and dealer community built as a client-review demo, AI rules check, deploy `--seed` guide |
| 7 – 13 Dec | [weekly_report_12.7-12.13](weekly_report_12.7-12.13.md) | Iteration 3 | 26 | Three client change requests built: admin dealership details and ad rules, shared inventory and customer files, customer status, HST and returns; first full-suite run |

## How these reports were produced

They are reconstructed from the repository's own record — commits, their changed files and the
dated artefacts under `design/`, `requirements/`, `review/` and `project-plan/`. The reports from 21
September to 8 November were backfilled after the fact on 6 November 2026 and rewritten with their
HTML and PDF copies on 8 November; from 9–15 November onwards each report is written on the Monday
after its week (16, 23 and 30 November, 7 and 14 December). Three limits follow from
that and apply to every week:

- **The record shows what was done, not what was planned.** Where a report says what carried into
  the following week, that is read from the next week's commits, not from a plan written at the time.
  The sprint-level plans live in `project-plan/StatusReports1`, `project-plan/StatusReports2` and
  `project-plan/StatusReports3`.
- **The mainline history is the lead's.** `main`, `robin`, `V2` and `V3` carry Yuandong Yang's commits.
  Teammates' work sits on `origin/fadhil-branch` (8 and 20 October) and `origin/logan-robin`
  (4 November) and is noted in the week where it appears, but it is not merged into the mainline.
- **Some commit messages are only "update".** Those commits are described here by the files they
  changed. The habit mostly stops after 16 October; the later exceptions are `b7f3f1e`
  (16 November), `04ebb9f` (23 November), and `5b889e3`, `2223ce6`, `94b9725` and `570ae13`
  (30 November and 2 December). None of the later ones touches a weekly report: `04ebb9f` deletes
  the two PDF exports under `output/pdf`, the two 30 November commits add CPRG-305-B coursework, and
  the two 2 December commits carry the vehicle-sharing and dealer-community feature. Each week's
  report describes them by the files they changed. The seven `update cr` commits of 9 December (`3fadbc5` …
  `77e565a`) carry the owner-feedback feature (CRM-19, CRM-20, DMS-24 – DMS-26) and its documents.

Counts are commits reachable from the relevant report branch at the time of reconstruction. The
11–15 November report uses `V3` through 16 November 2026; no commits were recorded on 11–15
November after the 10 November changes. The reports for 16–22 November onwards count commits on
`V3` (pushed to `origin/V3`) inside their own Monday-to-Sunday window.
