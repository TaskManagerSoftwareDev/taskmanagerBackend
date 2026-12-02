# Taskiefy Phase 5 Performance Report

## 1. Objectives

Measure public and authenticated page loads, identify avoidable rendering and network costs, and verify changes against the existing PHP, browser, and outage suites. Keep session and CSRF protections while improving the critical path.

## 2. Testing environment

- macOS 15.6.1 on arm64, Chrome 158.0.8127.107 in headless mode, and Lighthouse 13.6.0.
- PHP 8.5.12 on its built-in server and PostgreSQL 17.10 on a separate local test instance.
- Lighthouse Navigation mode with its default simulated mobile profile and desktop preset. Cleared the HTTP cache before each run and preserved the test session for authenticated audits.
- Audited Login and Registration once each per profile and stage. Audited Dashboard and My Tasks twice each per profile and stage. Verified the authenticated audits stayed on their requested URLs and rendered workspace data. Each stage used a synthetic account with 12 tasks and two active goals with progress.
- Collected a separate Chrome DevTools Protocol network sample for cold and repeat navigations. PostgreSQL plans used a larger disposable fixture. The [sanitized measurements](performance/phase5-measurements.json) contain the per-run values and network records.

## 3. Initial architecture and bottlenecks

The HTML shell already painted before authentication finished. A new workspace document waited for its JavaScript imports and then called `/api/me`. The signed-in view started only after that session check. Dashboard statistics, recent tasks, and active goals already loaded concurrently. Dashboard and Progress already requested batched goal summaries, and My Tasks already cached categories in memory and debounced search.

The measurements pointed to three costs:

- **Mobile layout shift.** In the paired runs, mobile CLS was 0.337 on Dashboard and 0.311 on My Tasks. An extra focused trace found the main workspace moving as content arrived on My Tasks. Baseline Dashboard was variable and had zero CLS in that extra trace. The mobile grid could distribute spare height to its automatic sidebar row while the workspace was still short.
- **Static transfers on repeat navigation.** Each warm workspace navigation fetched all eight static resources with status 200. Cold workspace dependencies were discovered after the entry script had started loading.
- **Exactly full final pages.** The My Tasks pager enabled Next for a final page of ten results. A click fetched the empty next page and then refetched the original page.

## 4. Lighthouse baseline and repeated measurements

Each cell shows **before → after**. Workspace values are medians of two runs per stage. Login and Registration each have one run per stage and profile. Durations are in milliseconds.

| Page | Profile | Performance | FCP | LCP | TBT | CLS | Speed Index | Accessibility | Best Practices |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Login | Desktop | 100 → 100 | 243 → 241 | 243 → 241 | 0 → 0 | 0 → 0 | 585 → 241 | 100 → 100 | 100 → 100 |
| Login | Mobile | 100 → 100 | 901 → 901 | 901 → 901 | 0 → 0 | 0 → 0 | 901 → 901 | 100 → 100 | 100 → 100 |
| Registration | Desktop | 100 → 100 | 241 → 241 | 241 → 241 | 0 → 0 | 0 → 0 | 241 → 241 | 100 → 100 | 100 → 100 |
| Registration | Mobile | 100 → 100 | 901 → 901 | 901 → 901 | 0 → 0 | 0 → 0 | 901 → 901 | 100 → 100 | 100 → 100 |
| Dashboard | Desktop | 100 → 100 | 241 → 243 | 384 → 295 | 0 → 0 | 0 → 0 | 241 → 243 | 100 → 100 | 100 → 100 |
| Dashboard | Mobile | 83 → 100 | 902 → 903 | 1546 → 1510 | 0 → 0 | 0.337 → 0 | 902 → 903 | 100 → 100 | 100 → 100 |
| My Tasks | Desktop | 100 → 100 | 241 → 242 | 309 → 333 | 0 → 0 | 0.006 → 0.006 | 241 → 242 | 100 → 100 | 100 → 100 |
| My Tasks | Mobile | 84 → 100 | 902 → 903 | 1470 → 1509 | 0 → 0 | 0.311 → 0.0055 | 902 → 903 | 100 → 100 | 100 → 100 |

Mobile workspace scores reached 100 in both repeat runs. The main improvement was CLS. My Tasks retained a small shift in one run after the change. My Tasks LCP was about 39 ms higher on mobile and 24 ms higher on desktop in this sample. Dashboard LCP was lower in the sample. Visibility timing and single-run Speed Index varied, so the small changes are not treated as repeatable wins. Accessibility and Best Practices both scored 100 in these automated audits.

## 5. API request architecture

| Approach | Advantage | Cost | Taskiefy decision |
| --- | --- | --- | --- |
| Individual endpoints | Independent failures, granular refreshes, and clear API contracts | More round trips and repeated setup if the frontend retrieves each item separately | Keep separate task, goal, statistics, and category endpoints |
| Fully consolidated request | One network response for a page | Coarser failure and refresh behavior, with more coupling to one page's shape | No new endpoint since the measured workload did not justify one |
| Hybrid | Independent collections alongside batches for related work | Requires clear boundaries for what is loaded together | Keep the current design, including a single collection response for a page of goals and progress summaries |

The lecture's Groupon example illustrated trade-offs between request fan-out, data dependencies, and page latency. Taskiefy applies those principles at course-project scale using a PHP router and PostgreSQL.

## 6. Dashboard request sequence

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as PHP API
    participant D as PostgreSQL
    B->>B: Render the shell and preload workspace modules
    B->>A: GET /api/me
    A->>D: Verify the session account
    A-->>B: Account and CSRF token
    par Dashboard statistics
        B->>A: GET /api/dashboard?include=goal_counts
        A->>D: Aggregate task and goal counts
        A-->>B: Render statistics
    and Recent tasks
        B->>A: GET /api/tasks?limit=4
        A->>D: Read recent owned tasks
        A-->>B: Render recent tasks
    and Active goals
        B->>A: GET /api/goals with progress_date
        A->>D: Fetch a limited page and aggregate its progress
        A-->>B: Render active goals
    end
```

The browser starts the three section requests together. They render and offer retries independently. The local PHP server and its session handling can serialize their execution. Keeping authentication first preserves the existing security contract.

## 7. Progressive rendering and assets

The mobile grid now sizes the sidebar to its content and gives the rest of the first screen to the workspace. That keeps the workspace anchored as the authenticated view appears. Layout, controls, and loading indicators otherwise retain their existing design. The workspace document preloads its five known local JavaScript dependencies so the browser can begin them alongside the entry script. They remain native modules. The logo is one small SVG, and the app uses system fonts. The measurements did not justify a build or minification pipeline.

## 8. Cache policy

Unchanged CSS, JavaScript, and SVG files can be reused after ETag validation. The PHP router validates by content hash. Apache uses its static file validators and sends the same revalidation policy. Local MAMP returned 304 when revalidating the stylesheet. HTML documents and API responses continue to use no-store. Category choices remain cached inside the workspace and discarded when its document is replaced. Task and goal data still refresh after relevant writes.

## 9. PostgreSQL assessment

Read-only EXPLAIN ANALYZE used a rolled-back synthetic schema with 20 accounts, 12,000 tasks, 200 goals, and 4,000 progress entries.

| Query | Observed execution | Plan observation |
| --- | ---: | --- |
| Task page with LIMIT 10 | 0.026 ms | Backward primary-key scan, owner filter, and bounded output |
| Task page with one-row look-ahead | 0.018 ms | Same access path, including the original pagination offset semantics |
| Filtered task page with look-ahead | 0.133 ms | Plan applies owner, status, and contains-search filters |
| Active goal page | 0.016 ms | Sequential scan and sort were inexpensive on the 200-row fixture |
| Batched goal progress | 0.052 ms | Bitmap scan used the goal-and-date index and grouped results in one query |

The two task timings are individual observations, with the second query benefiting from a warm path. The look-ahead fetched one extra row and kept the plan shape. The results support keeping the indexes and batched goal summaries. Large offsets or broad text searches on substantially larger data may behave differently.

## 10. Implemented optimizations

- [Workspace template](../public/app.php) and [styles](../public/styles.css) stabilize mobile row sizing and start workspace dependencies earlier.
- [PHP router](../public/index.php) and [Apache configuration](../public/.htaccess) allow static revalidation while retaining no-store on HTML and API responses.
- [Pagination helper](../config/helpers.php), [task controller](../controllers/TaskController.php), [goal controller](../controllers/GoalController.php), [task model](../models/Task.php), [goal model](../models/Goal.php), and [browser pager](../public/js/ui.js) use one-row look-ahead. The API returns only the requested rows plus an additive `has_more` field. Goal summaries use the returned rows. The fallback still handles a page emptied by concurrent deletions.
- [Integration tests](../tests/run.php) verify ETags, 304 without a body, no-store for private API responses, and the exact-page boundary. The [README](../README.md#performance-testing) adds Lighthouse and network reproduction instructions.

## 11. API counts and transfer measurements

| Measured scenario | Before | After |
| --- | ---: | ---: |
| Dashboard initial API requests, including auth | 4 | 4 |
| My Tasks initial API requests, including auth | 3 | 3 |
| Clicking Next at an exactly full final task page | 2 requests | 0, control disabled |
| Warm workspace static requests | 8 | 8 |
| Warm workspace static transfer, including headers | 62,259 bytes | 3,551 bytes |
| Cold workspace static transfer in the traced sample | 62,937 bytes | 63,449 bytes |

Eight full asset responses became eight 304 validations on warm navigation, reducing measured wire transfer by about 94%. A cold Dashboard trace moved the five dependency request starts from about 20 ms to 5 ms after navigation. The local timings illustrate discovery order and vary across runs.

The Phase 4 average of 11.01 ms came from a different workload. The Phase 5 comparison used 98 server log entries per stage, matched by method, route, and status. Mean server duration was 8.85 ms before and 7.63 ms after. Median Dashboard GET increased from 3.46 to 3.79 ms, and Tasks GET from 2.83 to 3.09 ms. Those mixed results do not establish a general backend latency gain.

## 12. Regression results

| Verification | Baseline passed | Final passed | Failed |
| --- | ---: | ---: | ---: |
| PHP integration | 313 | 322 | 0 |
| PHP unit | 15 | 15 | 0 |
| Observability | 47 | 47 | 0 |
| Browser journeys | 4 | 4 | 0 |
| Chrome regression groups | 23 | 23 | 0 |
| Database outage groups | 2 | 2 | 0 |

PHP and JavaScript syntax checks passed. Browser regressions covered loading, independent retry, timeouts, and stale search responses.

## 13. Known limitations

Lighthouse scores describe simulated lab profiles on one machine. The measurements omit real network conditions and production concurrency. Login and Registration had only one run per profile and stage. Static revalidation still incurs round trips. The database plan sample uses synthetic data, and offset pagination can become more costly for deep pages.

## 14. Reproduce the measurements

Use the [README procedure](../README.md#performance-testing). Collect cold audits separately from warm transfer checks. Confirm authenticated page data is visible and match fixture sizes and throttling. Keep operational logs and full audit exports local if they contain user data. The checked-in JSON contains only numeric measurements, route templates, and the test configuration.

## 15. Future performance work

Measure real production traffic before considering a new index, keyset pagination, or more aggressive asset caching. If repeated validation becomes a bottleneck in production, evaluate fingerprinted asset URLs and longer cache lifetimes. Use per-route latency under representative load to decide whether additional request consolidation is worth the trade-offs.
