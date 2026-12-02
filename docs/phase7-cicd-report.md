# Taskiefy Milestone 3 Phase 7 — CI/CD report

## 1. Executive summary

Taskiefy now has a GitHub Actions workflow that validates source syntax and runs the existing PHP and browser suites against a fresh PostgreSQL database. Each suite publishes a small, sanitized summary. All six local regression suites passed on December 2, 2026. The workflow passed static validation and still needs its first run on GitHub.

## 2. CI/CD objectives

- Catch syntax, API, observability, browser, and accessibility regressions before integration into `main`.
- Use the same test entry points locally and in CI.
- Give reviewers a job result and downloadable evidence without exposing raw requests or logs.
- Keep test data isolated and make the project ready for a reviewed release.

## 3. Workflow architecture

```mermaid
flowchart TD
    T["Push, pull request, or manual run"] --> J["Start Ubuntu job and PostgreSQL service"]
    J --> L["Set up PHP and Node.js and validate syntax"]
    L --> P["Run unit, integration, and observability tests"]
    P --> B["Run six Playwright Chromium journeys"]
    B --> S["Tests pass"]
    J -->|Setup fails| F["Job fails"]
    L -->|Check fails| F
    P -->|Suite fails| F
    B -->|Suite fails| F
    S --> A["Upload available sanitized test summaries"]
    F --> A
    A --> R["GitHub displays the job result"]
```

The workflow runs one `quality-checks` job. A failed step stops later test steps and fails the job. The upload step runs after a failure when the run has not been canceled, and uploads summaries from suites that started. Setup or syntax failures can leave the job without a test artifact.

## 4. Workflow triggers

| Event | Scope |
| --- | --- |
| Push | `main` and `feat/taskiefy-workspace` |
| Pull request | Base branch `main` |
| Manual run | Available once the workflow is on the repository's default branch, with repository write access |

GitHub documents branch filters and manual-dispatch prerequisites. [Workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) · [Manual runs](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)

## 5. Testing environment

| Component | GitHub Actions configuration | Verified locally |
| --- | --- | --- |
| Operating system | `ubuntu-24.04` | macOS on Apple silicon |
| PHP | 8.3 with `curl`, `mbstring`, and `pdo_pgsql` | PHP 8.5.12 with the same extensions |
| PostgreSQL | `postgres:17` service container | PostgreSQL 17.10 in a fresh local cluster |
| Node.js | 22 | 24.16.0 |
| Browsers | Playwright 1.62.1 with Chromium headless shell | Playwright 1.62.1 with Chromium and Google Chrome 158 |

GitHub assigns a host port to the PostgreSQL service. The workflow uses that mapped port on `127.0.0.1`. Playwright and its browser dependencies are installed during the job. [GitHub PostgreSQL service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/create-postgresql-service-containers) · [Playwright CI setup](https://playwright.dev/docs/ci)

## 6. Automated quality checks

| Check | CI command or entry point | Coverage |
| --- | --- | --- |
| PHP syntax | `php -l` | Application, configuration, database scripts, and tests |
| JavaScript syntax | `node --input-type=module --check` and `node --check` | Browser modules and CommonJS test runners |
| PHP unit | `php tests/unit.php` | Input validation, sanitization, and date helpers |
| PHP integration | `php tests/run.php` | Real HTTP and PostgreSQL behavior, including authorization and database constraints |
| Observability | `php tests/observability.php` | Request IDs, structured log events, redaction, and a simulated connection failure |
| Browser journeys | `node tests/browser.cjs` | New users, goals, error recovery, account isolation, keyboard navigation, and responsive reflow |

The [test summary script](../scripts/ci-check.sh) invokes the same runners and returns the runner's exit code.

## 7. Database isolation

Each job starts a disposable PostgreSQL service with a separate `task_manager_test` database and fixture-only account. The integration runner creates the schema if needed and seeds categories before the browser suite starts. Application and test connections use the service's loopback port. The service is discarded at the end of the job. No database schema changes were needed for Phase 7.

## 8. Security considerations

- The workflow grants `contents: read` and checks out the code with credential persistence disabled. Reusable actions are pinned to full commit SHAs.
- The service and application use the same publicly visible test-only password. Production credentials and environments are outside the workflow.
- Suite output is captured in a private temporary file. The report emits only allowlisted count lines, browser journey names and statuses, and the exit code. The raw file is removed when the script exits.
- The upload includes only generated summary text files and retains them for seven days.

## 9. Actual verification results

Local results from December 2, 2026. The integration suite initialized a fresh `task_manager_test` database.

| Check | Observed result |
| --- | --- |
| PHP syntax | 19 files passed |
| JavaScript syntax | 7 browser modules and 1 CommonJS runner passed |
| PHP unit | 15 passed, 0 failed |
| PHP integration | 322 passed, 0 failed |
| Observability | 47 passed, 0 failed |
| Browser journeys | 6 passed with Chromium and 6 passed with Google Chrome, 0 failed in either run |
| Extended Chrome regression | 23 groups passed |
| Real PostgreSQL outage | 2 groups passed |
| Workflow and shell syntax | `actionlint` 1.7.12 passed, and the summary script and all 9 workflow shell blocks passed `bash -n` |
| Summary failure behavior | A test double returned exit code 7. Both the console and artifact retained the failed journey name and exit code and excluded the injected raw payload. |
| GitHub-hosted job | Pending the first push or pull request containing the workflow |

## 10. Known limitations

- The 23 extended Chrome groups and two real outage groups use temporary scripts from earlier phases. The Chrome script assumes a specific local browser, module path, and server port. The outage script depends on a generated test account, a host-owned PostgreSQL cluster, and a local PHP log. A separate checkout can repeat representative procedures in Section 14.
- The GitHub-hosted Linux job still needs to verify package installation, container port mapping, and artifact upload. Static validation and the macOS runs cover the configuration and existing suites locally.
- Lighthouse audits remain a separate procedure. The previously recorded scores are in the [Phase 5 report](phase5-performance-report.md) and [Phase 6 report](phase6-accessibility-report.md).

## 11. Continuous integration, delivery, and deployment

Continuous integration verifies changes automatically when code is pushed or reviewed in a pull request. The repeatable checks and downloadable results help a maintainer decide whether a revision is ready to deliver. This workflow ends after tests and evidence upload. A deployment would require a separate release process and target environment.

## 12. Basic rollback with Git

For a regression already merged into a shared branch, identify the offending commit with `git log --oneline`. On a rollback branch, run `git revert <commit-sha>` to create a new commit that undoes it. Run the local tests, open a pull request targeting `main`, and review the CI result before merging the revert. If the revert removes the workflow itself, use the local checks to verify the resulting revision.

## 13. View GitHub Actions results

1. Open the [Taskiefy CI page](https://github.com/TaskManagerSoftwareDev/taskmanagerBackend/actions/workflows/ci.yml) and choose the run for the relevant branch or commit.
2. Open **quality-checks** and expand the failed step or the suite you want to inspect.
3. From the run summary, download `taskiefy-test-results-*` under **Artifacts**, when present. The attempt number helps identify the result after a rerun.
4. For initial verification, push the reviewed workflow changes to `feat/taskiefy-workspace` or open a pull request targeting `main`. Confirm that the run completes and that the artifact contains `unit.txt`, `integration.txt`, `observability.txt`, and `browser.txt`.

## 14. Reproduce the tests

1. From the repository root, use the PHP, PostgreSQL, and Playwright setup in the [README test instructions](../README.md#run-the-tests). Run the PHP and JavaScript syntax commands there.
2. With a disposable local PostgreSQL instance running, configure its connection settings in the shell or local `.env` and create `task_manager_test` if needed. Then run the same suite entry points used by the workflow through the summary script.

   ```bash
   evidence_dir=$(mktemp -d)
   bash scripts/ci-check.sh unit "$evidence_dir"
   bash scripts/ci-check.sh integration "$evidence_dir"
   bash scripts/ci-check.sh observability "$evidence_dir"
   NODE_PATH="$qa_tools/node_modules" bash scripts/ci-check.sh browser "$evidence_dir"
   ```

3. To repeat the broader Chrome checks, start the local server against `task_manager_test`. In Chrome, use disposable accounts to cover sign-up, task editing and filtering, goals and progress, the mobile menu, and session expiration across two tabs. Use DevTools to simulate a network failure and confirm the interface recovers. See the [README manual checks](../README.md#manual-verification) and the [Phase 3 coverage matrix](phase3-qa-report.md#10-test-coverage-matrix).
4. For the real outage exercise, start PHP against a disposable PostgreSQL instance and sign in with a fixture account. Stop that instance and refresh an authenticated Dashboard request. Verify a generic HTTP 500 response and a matching request ID in the sanitized `database.connection_failed` server log. In a signed-out browser context verify `/api/me` responds, then verify the existing signed-in session can log out and protected requests return 401. Restart the disposable database after verification. [Phase 3 outage reproduction steps](phase3-qa-report.md#14-reproduce-the-tests)

On the original verification machine, the temporary runners can be replayed if the files are still present. With PHP listening on `127.0.0.1:18763`, serving `public/router.php` against the disposable database, and writing its output to `php-phase2.log` inside the scratch directory, run `node /private/tmp/taskiefy-phase2-browser.cjs` first. Then run `node /private/tmp/taskiefy-phase4-outage.cjs "$scratch_cluster"`, where `$scratch_cluster/data` is the disposable PostgreSQL data directory. The first script provides the fixture account for the second, which stops that PostgreSQL instance.

## 15. Changed files

| File | Purpose |
| --- | --- |
| [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) | Triggers, test environment, quality checks, and artifact upload |
| [`scripts/ci-check.sh`](../scripts/ci-check.sh) | Sanitized suite summaries and exit-code propagation |
| [`README.md`](../README.md) | CI badge, run inspection, and local testing instructions |
| [`docs/phase7-cicd-report.md`](phase7-cicd-report.md) | Workflow architecture, verification evidence, and rollback instructions |
