# Taskiefy Phase 4 Observability Report

## 1. Objectives

Make API requests traceable, distinguish ordinary rejections from internal failures, and collect basic timing data developers can review locally. Preserve Taskiefy's PHP and PostgreSQL setup, existing security controls, and browser behavior.

## 2. Previous logging

Phase 2 logged sanitized exception type, code, file, and line through PHP. Successful requests, rejected requests, and application writes lacked a consistent record. Developers had no request ID to connect a browser response with its log entry, and there was no way to summarize request timings from the log.

## 3. Logging architecture

- [The API router](../public/index.php) starts timing, creates the request ID, records the matched route, and times PDO connection setup.
- [The request logger](../config/RequestLog.php) writes one completion record per API request using PHP's existing error log. A handled internal failure adds a diagnostic record. The same logger emits both.
- [The local summary script](../scripts/summarize-logs.php) reads the PHP log from the command line. It counts each completion once and counts database connection diagnostics separately.
- [The focused observability tests](../tests/observability.php) use temporary PHP servers and log files. [The existing integration suite](../tests/run.php) verifies that authentication and task and goal operations produce the expected outcomes.

This replaced the old exception formatter in [config/helpers.php](../config/helpers.php). The [README](../README.md#observability) explains where to find the log and how to use the tools. The application schema, controllers, and frontend required no changes.

## 4. Log format

| Field | Meaning |
| --- | --- |
| app, timestamp | Taskiefy marker and UTC timestamp |
| level, event | INFO, WARNING, or ERROR, with a stable event name |
| request_id | Random request reference shared across records for one API request |
| method, route | Standard HTTP verb and the route template, such as `/api/tasks/{id}`. Unknown paths use `unmatched` |
| status, duration_ms | HTTP status and elapsed server time in milliseconds |
| db_connect_ms | Time spent opening the PostgreSQL connection, when attempted |
| operation, outcome, slow | Completion metadata for outcomes such as successful login or a denied request. Slow means 500 ms or more |
| exception_type, exception_code, file, line | Diagnostic metadata for handled internal failures |

Routine completion records use `request.completed`. Successful requests normally use INFO. Rejected or slow requests use WARNING. Server errors use ERROR. A database connection failure adds `database.connection_failed` before the completion record. Unexpected failures elsewhere use `request.unexpected_error`, with a separate event for a database rollback failure.

## 5. Request correlation IDs

PHP generates 16 random bytes and encodes them as a 32-character hexadecimal ID. The router creates a fresh ID for each API request and ignores incoming identifiers. It returns `X-Request-ID` on API responses and adds `request_id` to the generic JSON error body for handled 500 responses. Successful payloads and ordinary 4xx error bodies keep their existing structure.

## 6. Request lifecycle

```mermaid
flowchart LR
    Browser --> Router["PHP API router assigns request ID"]
    Router --> Controller["Controller validates and authorizes"]
    Controller --> Model["PDO model queries PostgreSQL"]
    Model --> Router
    Router -->|JSON and X-Request-ID| Browser
    Router -->|Completion and optional diagnostic| Log["PHP error log"]
    Log --> Summary["Local metrics summary"]
```

The router handles session and CSRF checks before data operations. A request rejected there may never reach a controller or PostgreSQL. This is local request correlation inside one PHP application.

## 7. Application metrics

The summary script reports successful and failed requests, status counts, average server duration, database connection failures, the number of requests flagged as slow, and up to five of the longest requests in the input log.

One isolated Chrome regression run followed by the PostgreSQL outage probe produced these values from the same PHP log:

| Measurement | Observed |
| --- | ---: |
| Completed API requests | 133 |
| Successful requests | 126 |
| Client errors | 6 |
| Server errors | 1 |
| Database connection failures | 1 |
| Requests at or above 500 ms | 0 |
| Average server duration | 11.01 ms |
| Longest request | 198.96 ms |

The six client errors and one server error came from the exercised test workflows. The measurements describe this local run and its test workload.

## 8. Sanitized log examples

These three records came from the isolated run. The IDs were replaced with readable labels for this report.

```json
{"app":"taskiefy","timestamp":"2026-12-02T18:54:14Z","level":"INFO","event":"request.completed","request_id":"QA_LOGIN_ID","method":"POST","route":"/api/login","status":200,"duration_ms":196.61,"db_connect_ms":2.08,"operation":"auth.login","outcome":"succeeded","slow":false}
{"app":"taskiefy","timestamp":"2026-12-02T18:54:22Z","level":"ERROR","event":"database.connection_failed","request_id":"QA_OUTAGE_ID","method":"GET","route":"/api/dashboard","status":500,"duration_ms":1.21,"db_connect_ms":1.02,"exception_type":"PDOException","exception_code":"7","file":"database.php","line":43}
{"app":"taskiefy","timestamp":"2026-12-02T18:54:22Z","level":"ERROR","event":"request.completed","request_id":"QA_OUTAGE_ID","method":"GET","route":"/api/dashboard","status":500,"duration_ms":1.23,"db_connect_ms":1.02,"operation":"api.request","outcome":"failed","slow":false}
```

## 9. Investigate a failed request

1. Open the failed request in the browser's Network panel. Copy `X-Request-ID` from the response headers or `request_id` from the 500 JSON.
2. Search the PHP error log for that exact value using `grep -F -- 'PASTE_REQUEST_ID_HERE' /path/to/php-error.log`.
3. Read the completion record for the route, status, and duration. Look for a diagnostic with the same ID.
4. In the example, the dashboard failure has a `database.connection_failed` diagnostic. That points to connection setup, so the next check is whether PostgreSQL is running and reachable using the configured database settings.

## 10. Security and privacy

Taskiefy builds each log record from known fields. It omits usernames, email addresses, passwords, hashes, session IDs, cookies, CSRF tokens, authorization headers, database credentials, query strings, request bodies, record descriptions, exception messages, and stack traces. Resource IDs in routes are replaced by placeholders. A 404 from a private route remains indistinguishable from an ordinary missing record.

Use PHP's configured error destination outside the web root. The repository already ignores `*.log`. Apache or proxy access logs have separate settings. Configure those to omit query strings and sensitive headers, restrict access, and rotate or delete old files according to the deployment's retention policy.

## 11. Actual test results

| Suite | Phase 3 passed | Phase 4 passed | Phase 4 failed |
| --- | ---: | ---: | ---: |
| PHP integration checks | 310 | 313 | 0 |
| PHP unit checks | 15 | 15 | 0 |
| Focused observability checks | — | 47 | 0 |
| Automated browser journeys | 4 | 4 | 0 |
| Chrome regression groups | 23 | 23 | 0 |
| Isolated database outage groups | 2 | 2 | 0 |

PHP and JavaScript syntax checks and `git diff --check` passed. Focused checks covered IDs, correlated entries, JSON format, log levels, normalized routes, safe 500 bodies, secret exclusion, the summary, and an unavailable logging destination. The test used a controlled start time to verify the 500 ms warning threshold. An earlier TCP-based fixture timed out on this host, so the final test uses an unavailable Unix socket to trigger a deterministic PDO failure.

## 12. Limitations

- The logger measures server-side API duration and connection setup. Browser rendering, network transit, and individual SQL statement durations are outside that timing.
- A PHP failure before the router runs or a terminated process may leave no Taskiefy record. Web-server logs remain useful for those failures.
- The summary reads an existing text log and cannot account for discarded or rotated entries. It does not collect metrics continuously or provide alerts.
- Rotation and retention are hosting responsibilities. The test measured one local workload, with no production traffic in the sample.

## 13. Future production improvements

Set up restricted log access and host-managed rotation. Validate retention and privacy settings in the deployed PHP and web-server configuration. If the application later needs alerting, use the same completion and diagnostic fields as the input for a production log collector.
