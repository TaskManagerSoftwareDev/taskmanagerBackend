# Taskiefy Phase 2 Security Report

## 1. Initial security assessment

The Phase 1 code already used PHP's password hashing and verification functions, regenerated sessions at login, checked CSRF tokens on writes, and enforced ownership in PDO queries. PostgreSQL provided unique email, foreign key, value, and status constraints. The frontend rendered user text with `textContent`. The Phase 1 baseline passed all 267 HTTP integration checks on the isolated test database. The task, goal, and progress queries already scoped access to the signed-in user.

## 2. Issues found

- Required text could pass validation when it contained only certain Unicode whitespace characters. Registration also accepted a whitespace-only password. PostgreSQL text fields and search could receive invalid text instead of rejecting it as a validation error.
- Secure cookies depended entirely on configuration. Protected requests could continue to recognize a session after its user had been removed until the browser called `/api/me`.
- Some invalid resource paths could reach a controller without a valid ID. The dashboard silently ignored unsupported values for its optional `include` parameter.
- Unexpected exceptions were logged with their full message and trace, which can include database or request details. Logout also attempted to connect to PostgreSQL before destroying the PHP session.
- Pages lacked a Content Security Policy, including an explicit rule against framing. The frontend had no request deadline and could accept a successful HTTP status even when the JSON lacked confirmation of a write.

## 3. Changes implemented

- Enforced UTF-8, null-character rejection, length limits, and whitespace rules for server-side text validation. Registration rejects whitespace-only passwords. Login still verifies existing passwords exactly as stored.
- Enabled Secure cookies for direct HTTPS using the web server flag and kept the explicit option for TLS-terminating proxies. Logout checks that session destruction succeeded, preserves the cookie attributes when clearing it, and can finish during a PostgreSQL outage. Protected resource requests verify that the account still exists.
- Separated intentional 4xx responses from unexpected exceptions. Unexpected errors return generic JSON. Logs record exception type, code, file, and line. API routes validate IDs and the dashboard's supported query option before dispatching the corresponding operations.
- Added a same-origin Content Security Policy with framing disabled. Apache's `mod_headers` applies it to the static account forms. The existing ownership, token checks, prepared SQL, and PostgreSQL constraints continue to enforce access and data integrity.
- Added a 15-second browser request deadline and response shape checks for the fields used to recognize successful operations. Failed submissions retain the form and restore its controls. A timed-out write is never automatically resent because the server may still finish it.

## 4. Files changed

| File | Change |
| --- | --- |
| `.env.example` | Explains Secure-cookie behavior behind HTTPS and proxies |
| `config/helpers.php` | Shared input validation, deliberate request errors, cookie policy, and redacted error logging |
| `controllers/AuthController.php` | Registration validation and session lifecycle checks |
| `public/index.php` | Routing, active account checks, response headers, and safe error handling |
| `public/.htaccess` | Security headers for Apache-served account pages |
| `public/js/api.js` | Browser request deadline, JSON checks, and failed-response messages |
| `public/js/auth.js` | Password validation feedback during registration |
| `tests/run.php` | Additional validation, session, header, and ownership assertions |
| `README.md` and this report | Security controls, testing, and deployment limitations |

## 5. Security test cases

- Registration rejects blank and oversized inputs, invalid email addresses, and duplicate accounts. Login rejects incorrect credentials and returns no password hash.
- Direct HTTPS detection and the explicit Secure override are checked in PHP. The HTTP suite checks HttpOnly, SameSite=Lax, session ID and CSRF rotation, and cookie removal on logout. It confirms that a session stops working after removal of its test account.
- Separate test accounts exercise private tasks, goals, progress and counts, including combined search filters and pagination. Existing tests cover missing and outdated CSRF tokens, invalid methods, malformed JSON, invalid numeric values and dates, SQL metacharacters treated as search text, and private-file routing.
- Added checks cover an oversized request, Unicode whitespace, invalid UTF-8 search text, null characters in text, and unsupported dashboard options.
- Chrome checks cover literal rendering of HTML-looking task text, invalid or incomplete API replies, a slow write, duplicate submission protection, failed task editing and progress recording, session expiration, and recovery from client-side network errors.
- The database outage probe stopped only the isolated PostgreSQL instance and checked the HTTP response, sanitized diagnostics, anonymous session startup, and logout.

## 6. Actual results

| Verification | Passed | Failed |
| --- | ---: | ---: |
| Phase 1 baseline, PHP integration | 267 | 0 |
| Phase 2 final, PHP integration | 298 | 0 |
| Phase 2, Chrome workflow groups | 23 | 0 |
| Phase 2, isolated PostgreSQL outage groups | 2 | 0 |

The Phase 2 PHP suite added 31 checks. The previous Phase 1 browser run contained 19 groups. The Phase 2 browser run added four targeted failure groups and checked the existing workflows at 375, 768, 1024, and 1440 px. PHP and JavaScript syntax checks passed. A separate local MAMP HTTP check confirmed the login page sent Content Security Policy and nosniff headers.

An initial outage probe expected a SQLSTATE string where the local PDO driver returned a numeric error code. The corrected probe accepted the driver's error code and passed both groups.

## 7. Remaining limitations

- Application-level login rate limiting was reviewed and deferred. A limiter tied only to a PHP session would reset when that session changes. PHP's session storage and retention settings still govern normal expiry.
- HTTPS cookie selection was tested in PHP. A real deployed HTTPS or reverse-proxy setup still needs a browser check of the Secure flag.
- If a write times out after the server receives it, the browser cannot determine whether it succeeded. Check the current list or progress report before retrying.
- The Apache policy on static forms depends on `mod_headers`. The local HTTP checks do not cover all hosting configurations.

## 8. Future improvements

- Configure and test login rate limits at the production proxy or hosting layer.
- Verify cookie flags and security headers over the deployed HTTPS endpoint, including any reverse proxy.
- Review production database privileges, log access, and retention before deployment.

## Manual verification

1. Run `php tests/run.php` against the separate `task_manager_test` database. Keep PostgreSQL running for normal app checks.
2. Register a throwaway account. Try a whitespace-only password, an incorrect login, and a valid login. In browser developer tools, inspect the cookie flags and check that its value changes after signing in. Use the cookie value only for the local comparison.
3. In separate browser profiles, sign in to two test accounts. Create a task and a goal in one profile. Verify that the other profile cannot see them through lists, filters, or dashboard totals.
4. In a test session, open a task or goal form, take the browser offline, and submit. Restore the connection and confirm the form can be retried. When testing a slow write, check for a saved record before trying again.
5. Log out and confirm that opening a workspace URL sends the browser to login. For a deployed HTTPS setup, confirm the Secure flag in developer tools.
