# Assignment 3 Template Analysis

This analysis evaluates the Assignment 3 instructions, report template, defect tracking workbook, and Brightspace rubric images. The supplied files provide a starting structure, but they are not a complete submission package. The main submission risk is that the report template does not include dedicated sections for the functional and performance test evidence that accounts for 70 percent of the grade.

## Source Files

- [Assignment instructions](Assignment%203_Test%20Execution_Spring%202024_Rev1.docx)
- [Software test execution report template](CPRG305_Software_Test_Execution_Report_Template.docx)
- [Defect tracking template](CPRG305_Defect_Tracking_Template.xlsx)
- [Rubric part one](rubric/img.png)
- [Rubric part two](rubric/img_1.png)

All source files inspected for this analysis passed the repository secret scan. The analysis was read-only and did not modify the source files.

## Grading Priorities

| Criterion | Marks | Share |
| --- | ---: | ---: |
| Functional test | 35 | 35 percent |
| Performance test | 35 | 35 percent |
| Documenting testing outcomes | 10 | 10 percent |
| Defect tracking | 10 | 10 percent |
| Test case execution progress tracking | 5 | 5 percent |
| Peer review | 5 | 5 percent |
| Total | 100 | 100 percent |

The current Brightspace rubric is the primary grading reference and uses fixed achievement levels. Functional and performance testing are each scored at 35, 25, 15, or 0 marks. Documentation and defect tracking are each scored at 10, 7, 3, or 0 marks. Progress tracking and peer review are each scored at 5, 3, 2, or 0 marks. The exact Excellent standard for every criterion is **Completed consistently and accurately**. A submission with minor gaps may fall directly to the Good score rather than receiving only a small deduction.

## Full Mark Standard

The following evidence is needed to demonstrate that each criterion is complete, consistent, and accurate. These are practical interpretations of the Brightspace Excellent standard, not additional rubric categories.

### Functional test 35 marks

To support the full 35 marks:

- Execute all functional cases committed in the Assignment 2 test plan or clearly account for every deferred or blocked case.
- Maintain traceability from requirements and use cases to test cases, execution records, evidence, and defects.
- Apply suitable techniques such as equivalence partitioning, boundary value analysis, decision tables, state transitions, and positive or negative testing where relevant.
- Record test data, preconditions, expected results, actual results, and objective pass or fail outcomes.
- Link every failed execution to a defect or provide a documented reason when no defect is created.
- Retest corrected defects and record the build, result, and evidence.
- Keep totals in the report identical to the detailed execution log.
- Explain functional coverage, important failures, residual risk, and any scope not executed.

A list of test case names or screenshots without traceable execution records is not enough to demonstrate consistently complete and accurate testing.

### Performance test 35 marks

To support the full 35 marks:

- Execute the performance plan from Assignment 2 in the required Docker or VM environment.
- State measurable business thresholds before presenting the results.
- Document the tool, version, workload, user journeys, data volume, concurrent users, ramp-up, duration, and environment resources.
- Report appropriate metrics such as response time percentiles, throughput, error rate, and relevant resource utilization.
- Preserve raw tool output and include readable graphs or tables that agree with the reported values.
- Compare each measured result directly with its acceptance threshold and state pass or fail.
- Record performance failures as defects when appropriate and link them to the defect tracker.
- Explain bottlenecks, variability, limitations, and residual performance risk.
- Ensure performance totals and conclusions are consistent across the report, logs, graphs, and defect records.

Running a tool once and including a screenshot without workload details, thresholds, reproducible settings, and analysis is not enough for the Excellent level.

### Documenting testing outcomes 10 marks

To support the full 10 marks:

- Maintain one complete chronological execution log covering each testing day.
- Record who tested, when, which build and environment were used, what was executed, and the actual outcome.
- Include evidence references and associated defect IDs.
- Use consistent test case IDs, result statuses, dates, and terminology across all files.
- Reconcile daily records with the report summary and progress calculations.

### Defect tracking 10 marks

To support the full 10 marks:

- Record every confirmed defect with a unique ID and linked failed test case.
- Include reproducible steps, expected and actual behavior, severity, priority, status, owner, dates, and evidence.
- Record root cause, resolution, fix reference, retest result, and verification details when available.
- Apply severity and status definitions consistently.
- Analyze open defects, closed defects, aging, reopened defects, recurring defects, and backlog.
- Reconcile defect counts and statuses with the execution log and report.

### Test case execution progress tracking 5 marks

To support the full 5 marks:

- Track planned, executed, passed, failed, and blocked cases by date or testing session.
- Calculate cumulative completion and pass percentages from source records.
- Use consistent denominators and handle blocked or deferred cases explicitly.
- Show progress over time and explain material changes or stalls.
- Reconcile the final progress totals with the execution summary.

### Peer review 5 marks

To support the full 5 marks:

- Include every group member in the assessment.
- Complete every rating category using the required 1 to 3 scale.
- Provide constructive comments where appropriate.
- Follow the instructor's required submission method, including individual submission if Brightspace requires it.

## Mandatory Assignment Requirements

### Test environment

- Testing on `localhost` is prohibited.
- The application must be deployed in a dedicated Docker network or on a virtual machine.
- The environment must isolate the application sufficiently to demonstrate production-like behavior while it is observed and measured.
- The environment, software build, configuration, test data, and relevant network or integration setup should be recorded so the results can be reproduced.

### Functional testing

- Apply appropriate functional testing techniques from the course material.
- Execute the use cases and test plan developed in Assignment 2.
- Validate behavior against the capstone requirements and business functionality.
- Record expected results, actual results, status, evidence, and associated defects.

### Performance testing

- Execute the performance test plan developed in Assignment 2.
- Measure application speed against documented business requirements.
- Record performance outcomes and related defects.
- Automated testing tools may be used, but automation is optional.

### Documentation and tracking

- Document testing outcomes for each day of testing.
- Continue tracking all detected defects and assign severity codes.
- Track attempted, passed, failed, and blocked test cases.
- Calculate completion, pass, and defect ratios.
- Maintain a defect backlog when defects cannot all be resolved.
- Define a consistent way to identify the code changes that correct defects.
- Complete a peer assessment for every group member.

## Report Template Findings

The report template has a professional SAIT layout and provides useful starting sections for the environment, aggregate execution metrics, incident reporting, progress tracking, defect summaries, sign-off, and appendices. It is not sufficient as the complete report without additional sections and evidence.

### Missing functional and performance result sections

The template moves from the execution summary to the test log, incident report, progress tracking, and defect summary. It does not contain dedicated sections for:

- Detailed functional test results
- Functional coverage by requirement or use case
- Testing techniques and representative positive, negative, and boundary cases
- Performance workload and tool configuration
- Response time, throughput, error rate, and resource utilization results
- Performance acceptance thresholds and pass or fail conclusions
- Analysis of failures, bottlenecks, and business impact

Functional and performance testing account for 70 marks. These results should be prominent report sections rather than being left only in an appendix.

### Numbering defect

The table of contents and document body jump from section 7 to section 9. Section 8 is missing. The numbering and table of contents should be corrected after the report structure is finalized.

### Test log dependency

The report states that the test log will be maintained in a separate Excel workbook and that each row represents one test execution event. No test log workbook is included in the supplied directory. The group must create one.

### Tables are illustrative rather than ready for data entry

The incident, execution progress, and defect summary tables contain header rows but little or no space for records. Adding real data directly to these tables may cause unstable pagination. Detailed records should remain in spreadsheets, while the report should present concise summaries, trends, exceptions, and conclusions.

## Defect Tracking Workbook Findings

The workbook contains one worksheet named `Sheet1`, thirteen columns, and one example defect row. It has no formulas, native Excel table, filters, freeze panes, data validation, conditional formatting, charts, or summary calculations.

### Current columns

- Defect ID
- Test Case ID
- Defect Summary
- Severity
- Priority
- Status
- Detected By
- Date Detected
- Assigned To
- Root Cause
- Resolution
- Resolution Date
- Comments

### Usability problems

- Columns use default narrow widths, causing headers and data to overlap at normal zoom.
- Long text does not have a practical layout for reading or editing.
- The date values are stored as text rather than typed spreadsheet dates.
- Severity, priority, and status fields have no controlled lists.
- The header is not frozen and filtering is unavailable.
- There are no backlog, aging, severity, status, or closure metrics.
- The sample row contains unrelated example data dated 2025-09-16 and must be replaced or removed before submission.

### Recommended additional fields

- Module or component
- Environment
- Build version
- Preconditions
- Steps to reproduce
- Expected result
- Actual result
- Evidence reference
- Fix version or commit reference
- Verification status
- Verification date
- Verified by
- Reopened count

The workbook should use an Excel table, filters, a frozen header row, readable column widths, wrapped narrative fields, typed dates, and controlled values for severity, priority, status, and verification.

## Missing Test Execution Log

Create a separate test execution workbook with one row per execution event. Recommended fields are:

- Execution date and time
- Tester
- Environment
- Build version
- Test case ID
- Requirement or use case ID
- Module
- Test technique
- Preconditions and test data
- Expected result
- Actual result
- Passed, failed, or blocked status
- Execution duration or measured response time
- Evidence reference
- Associated defect ID
- Comments

This log should support the aggregate totals and percentages shown in the report. Totals should be calculated from the underlying execution records rather than entered independently.

## Recommended Report Structure

1. Test Execution Overview
2. Test Environment Setup
3. Test Scope and Traceability
4. Functional Test Results
5. Performance Test Results
6. Test Execution Summary
7. Test Log Summary and Reference
8. Test Incident and Defect Analysis
9. Test Case Execution Progress
10. Sign-Off
11. Appendix

The final numbering may differ, but functional and performance evidence should remain separate and easy to locate.

## Evidence Expected for Functional Testing

- Traceability from Assignment 2 use cases or requirements to test cases
- Testing techniques applied and why they were appropriate
- Positive, negative, boundary, and validation scenarios where relevant
- Expected and actual results
- Passed, failed, and blocked outcomes
- Screenshots or logs for representative cases and every important failure
- Links between failed executions and defect records
- Retest results after fixes
- Coverage gaps and limitations that affect the conclusion

## Evidence Expected for Performance Testing

- Tool and version
- Deployment topology and environment specification
- Dataset and test preparation
- Workload model and user journeys
- Concurrent users or request volume
- Warm-up, ramp-up, steady-state, and test duration settings
- Business acceptance thresholds
- Average, median, p95, and p99 response times where supported
- Throughput
- Error rate
- CPU, memory, database, and network observations where available
- Graphs and raw result references
- Bottlenecks, failures, and associated defects
- Explicit pass or fail conclusion against each requirement

## Recommended Submission Package

- Completed software test execution report
- Test execution log workbook
- Improved defect tracking workbook
- Test case execution progress calculations and charts
- Functional test evidence
- Performance test raw results, charts, and conclusions
- Peer assessment for every group member
- Appendix containing screenshots, logs, and evidence references

## Completion Checklist

- [ ] Confirm the current Brightspace instructions and rubric are the controlling versions.
- [ ] Verify that no test was executed only through `localhost`.
- [ ] Record the Docker or VM deployment configuration.
- [ ] Map Assignment 2 use cases and requirements to executed test cases.
- [ ] Include detailed functional test results.
- [ ] Include detailed performance configuration, measurements, and thresholds.
- [ ] Create the missing test execution log workbook.
- [ ] Replace the defect workbook sample row with project data.
- [ ] Add controlled severity, priority, status, and verification values.
- [ ] Calculate execution completion, pass, failure, and defect ratios from source records.
- [ ] Analyze defect severity, status, aging, recurrence, and backlog.
- [ ] Correct the report section numbering and table of contents.
- [ ] Add evidence references for important results and every significant failure.
- [ ] Complete peer assessments for every group member.
- [ ] Check the final Word and Excel files at normal zoom for clipping, overlap, or unreadable content.

## Version Note

The instruction filename still refers to Spring 2024, while the files contain later modification history and the directory includes a newer Brightspace rubric capture. The current Brightspace assignment page and rubric should be treated as authoritative if they differ from the downloaded document name or embedded dates.
