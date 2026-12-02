# Taskiefy Phase 3 QA Report

## 1. Testing objectives

Verify the main user journeys, preserve the Phase 1 and Phase 2 behavior, and add tests where the earlier suite left a specific question unanswered. This phase focused on validation boundaries, goal calculations, PostgreSQL integrity, account isolation, and recovery after a rejected submission.

## 2. Testing environment

| Component | Environment used |
| --- | --- |
| Application | PHP 8.5.12 CLI and PHP's built-in HTTP server on loopback |
| Database | PostgreSQL 17.10 with a separate `task_manager_test` database on a temporary instance |
| Browser | Headless Google Chrome 158.0.8127.107, driven by Playwright 1.62.1 |
| Test runtime | Node.js 24.16.0 for browser checks |
| Browser layout checks | 375, 768, 1024, and 1440 px in the Phase 2 regression runner |

The tests used randomly named fixture accounts and separate browser sessions. The new browser suite removed its own accounts and dependent records. The PostgreSQL constraint probes ran in an isolated schema and were rolled back. The regular application database was outside the test setup.

## 3. Testing methodology

The existing PHP integration suite was run before changes to confirm the 298-check baseline. The additions use the smallest test surface that can prove each behavior. Unit tests call PHP validation helpers directly. Integration tests send HTTP requests to the PHP server and use real PostgreSQL for persistence. Browser tests use the ordinary forms and navigation. They also read the API through the browser's own session when verifying saved values and ownership. The controlled browser failure in Journey C supplies one 422 response, then allows the next submission to reach the real backend.

## 4. Unit testing

`tests/unit.php` adds 15 checks for Unicode whitespace normalization, multibyte length limits, optional text, leap years, invalid date formats, decimal boundaries, and pagination limits. The goal period and percentage calculations remain covered through the API because their implementation is private and the existing integration tests already exercise their results with stored data.

## 5. Integration testing

`tests/run.php` retained the existing account, session, task, category, goal, progress, dashboard, search, filtering, pagination, ownership, CSRF, and error response assertions. New cases verify that rejected goal edits and progress writes preserve saved data, that going over a target reports the actual percentage, and that an empty weekly report computes the correct Monday-through-Sunday range across a year boundary.

## 6. End-to-end testing

| Journey | What the repository runner verifies |
| --- | --- |
| A · New user | Register, log in, see the dashboard, create and edit a task, complete it, verify the dashboard counts and percentage, and log out |
| B · Goal tracking | Create daily and weekly goals, record their progress, and match the Progress view with the API reports for both goals |
| C · Error recovery | Correct a blank title, receive a visible 422 error, verify the draft and submit control recover, and save successfully on retry |
| D · User isolation | Create tasks and goals in two separate browser contexts, check both sets of lists and owner-only routes, and confirm rejected updates leave both owners' records intact |

The new runner is `tests/browser.cjs`. The earlier temporary Phase 2 Chrome suite was rerun separately. It covers additional cases such as delayed search responses, network failures, session expiry across tabs, timeouts, layout, and keyboard navigation.

## 7. Security testing

The integration suite checks password hashing, login and cookie behavior, session rotation, CSRF rules, private file routing, and account ownership. Journey D adds bidirectional checks with both accounts owning data. The earlier Chrome regression suite also checked literal rendering of HTML-looking task text and recovery from an invalid success response. These checks cover specific application controls and workflows.

## 8. Regression testing

All existing PHP assertions were retained. The prior 23 Chrome groups and two database outage groups were rerun. The outage check stopped only the temporary PostgreSQL instance, verified the generic error response and sanitized server log, and confirmed that session startup and logout still worked.

## 9. Database integrity testing

The direct SQL checks verify unique email, the task-to-user foreign key, and the allowed values for task status. They use a savepoint inside the isolated schema. HTTP readbacks confirm the original goal and progress survive rejected writes. The existing suite still verifies that deleting a goal removes its progress entries.

## 10. Test coverage matrix

| ID | Feature | Test type | Scenario | Expected result | Actual result | Status |
| --- | --- | --- | --- | --- | --- | --- |
| QA-01 | Text normalization | Unit | Multibyte text with boundary spaces | Trim boundary spaces and count characters | Text normalized and length limit enforced | Pass |
| QA-02 | Dates and decimals | Unit | Leap-day and target boundary values | Accept valid values and reject values outside the rules | Valid boundaries accepted, invalid ones returned 422 | Pass |
| QA-03 | Pagination validation | Unit | Omitted parameters or a page beyond the cap | Use defaults and reject the unsupported page | Defaults were 1 and 20, oversized page returned 422 | Pass |
| QA-04 | Database constraints | Integration | Attempt duplicate email, missing task owner, and invalid task status in the isolated schema | PostgreSQL rejects all three | SQLSTATE 23505, 23503, and 23514 returned | Pass |
| QA-05 | Goal edit rollback | Integration | Reject an edit that would exclude saved progress | Keep the original goal dates and progress | Both saved values were unchanged | Pass |
| QA-06 | Goal calculations | Integration | Record above a target and request a week spanning December and January | Report the true percentage and Monday–Sunday limits | Reported 133.33% and Dec 29–Jan 4 with zero progress in that week | Pass |
| QA-07 | New user | Browser | Register through logout with a task completed | Dashboard counts and completion reflect the saved task | One total task, one complete, and 100% displayed | Pass |
| QA-08 | Daily and weekly goals | Browser | Enter progress for two goal frequencies | Progress view matches both API reports | Daily 25% and weekly 80% displayed and returned | Pass |
| QA-09 | Form recovery | Browser | Receive one validation error and retry with corrected data | Keep draft, show feedback, and save on retry | Draft remained editable and corrected task appeared | Pass |
| QA-10 | Account isolation | Browser and security | Two owners query and attempt changes to each other's fixtures | Each sees only its own records, with other-owner operations returning 404 | Both directions returned 404 and neither owner's data changed | Pass |
| QA-11 | Responsive layout | Browser regression | Open workspace views at the four tested widths | Views and task modal fit without horizontal overflow | Passed at 375, 768, 1024, and 1440 px | Pass |
| QA-12 | Database outage | Recovery integration | Stop the isolated PostgreSQL instance | Safe error response and usable PHP session operations | Generic JSON error, sanitized diagnostics, and successful logout verified | Pass |

## 11. Actual test execution results

| Verification | Baseline passed | Phase 3 passed | Phase 3 failed |
| --- | ---: | ---: | ---: |
| PHP integration checks | 298 | 310 | 0 |
| Standalone PHP unit checks | No suite | 15 | 0 |
| Repository browser journeys | No suite | 4 | 0 |
| Phase 2 Chrome regression groups | 23 | 23 | 0 |
| Database outage groups | 2 | 2 | 0 |

PHP and JavaScript syntax checks and `git diff --check` passed. The repository browser runner's cleanup was verified by checking that no accounts under its fixture username remained in the isolated database. Manual checks described in the README are separate from the automated counts.

## 12. Defects discovered and resolved

The first browser runner attempt failed all four journeys because it tried to read authentication response bodies after navigation. The runner now checks the HTTP status and destination for authentication transitions and reads response bodies only where their data is needed. All four journeys passed on rerun. No application defect was confirmed during this phase. The application files and schema required no changes.

## 13. Known limitations

- The browser run used Chrome. Safari, Firefox, assistive technology, and deployed HTTPS remain separate checks.
- The four new journeys are reproducible from the repository. The prior 23-group browser script and outage probe were temporary tools, so a separate checkout can reproduce representative checks using the README's manual instructions and the outage procedure below.
- The integration suite's historical progress fixtures extend through October 5, 2026. A machine clock set before then can reject writes as future dates.
- No line or branch coverage metric was collected. The matrix records representative behavior rather than a code coverage percentage.

## 14. Reproduce the tests

1. From the project root, run `php tests/unit.php`.
2. Start PostgreSQL with a separate `task_manager_test` database and run `php tests/run.php`. The suite initializes the schema and categories if needed. Set `DB_HOST`, `DB_PORT`, and `DB_USER` for a separate test instance, using local configuration for any password.
3. Follow the [README browser setup](../README.md#browser-journeys) and run `node tests/browser.cjs` with Playwright on `NODE_PATH`. The runner starts its own test web server.
4. Follow the [README manual checks](../README.md#manual-verification) for independent layout, keyboard, and network verification.
5. For an outage check, use a disposable PostgreSQL instance. Start PHP against its `task_manager_test` database, sign in with a test account, and stop only that PostgreSQL instance. Refresh a protected view to see the generic error, then log out and confirm protected API requests return 401. Restart the isolated database afterward.
