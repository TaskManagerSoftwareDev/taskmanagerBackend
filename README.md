# Taskiefy

[![Taskiefy CI](https://github.com/TaskManagerSoftwareDev/taskmanagerBackend/actions/workflows/ci.yml/badge.svg?branch=feat%2Ftaskiefy-workspace)](https://github.com/TaskManagerSoftwareDev/taskmanagerBackend/actions/workflows/ci.yml)

Taskiefy is a task manager and recurring goal tracker built with HTML5, CSS3, vanilla JavaScript modules, PHP 8.2+, and PostgreSQL through PDO. Zin Min Wai's CSC 350 project includes account registration, login, task management, recurring goals, progress tracking, and dashboard statistics. The interface uses the existing JSON API. No framework, Composer package, npm installation, or frontend build step is required.

The implementation follows `M1-finalpolished.pdf`, especially FR-01 through FR-14, the ownership rules, and the five-table design. For M2, PostgreSQL identity columns replace MySQL `AUTO_INCREMENT`, `TIMESTAMP` replaces `DATETIME`, and `ILIKE` handles case-insensitive searching. Task categories are optional, as allowed by M1 FR-04. An end date is optional, matching the relational schema and your M2 request. Goal frequencies are `Daily` and `Weekly`; goal statuses are `Active`, `Completed`, and `Inactive`.

## Open the application on localhost

If the database and `.env` are already configured, open VS Code's terminal in the project folder and run:

```sh
cd /Users/jezzjezz/TaskManager
php -S 127.0.0.1:8000 -t public public/router.php
```

Keep PostgreSQL running and leave this terminal open. In Chrome, open **http://127.0.0.1:8000/**. The root address opens the Dashboard. The workspace checks your PHP session and sends signed-out users to login.

If demo data has been seeded, use either local demonstration account:

| Email | Password |
| --- | --- |
| `zin@email.com` | `Student123!` |
| `john@email.com` | `Student123!` |

You can also select **Create an account** to register your own user. Stop the server with **Ctrl+C**.

If the terminal says **Address already in use**, first try opening the link: a server may already be running. Alternatively, start on port 8001 and use `http://127.0.0.1:8001/`:

```sh
php -S 127.0.0.1:8001 -t public public/router.php
```

If Chrome says **Connection refused**, start the PHP server and check that the URL's port matches the server's port.

## First-time database setup

Use PHP 8.2 or newer with `pdo_pgsql`, `mbstring`, and `curl` (curl is used by tests), plus a running PostgreSQL server. Check with:

```sh
php -v
php -m
psql -d postgres -c 'SELECT current_user;'
```

If PHP is missing, install it with `brew install php`. PostgreSQL can be provided by Postgres.app or Homebrew; you only need one running server.

On a new setup, change to the project root. Copy the example settings **only if `.env` does not already exist**, so you do not replace working credentials:

```sh
cd /Users/jezzjezz/TaskManager
cp .env.example .env
```

Edit `.env`: set `DB_USER` to your PostgreSQL role and `DB_PASSWORD` to its password if required. Settings are plain `KEY=value` lines, without quotes. The application reads this file itself; you do not need to `source` it. Real environment variables override the file.

Create and initialize the development database **once**:

```sh
createdb task_manager
psql -d task_manager -v ON_ERROR_STOP=1 -f database/schema.sql
psql -d task_manager -v ON_ERROR_STOP=1 -f database/seed.sql
```

The development and test databases were already created in the original workspace. Skip creation and initialization if you are using that existing setup. On another machine, use your own PostgreSQL role in `.env`. `schema.sql` deliberately fails if tables exist; it never drops your data. `seed.sql` can be rerun safely and only adds the three default categories.

Create the separate test database once if you plan to run tests:

```sh
createdb task_manager_test
```

Only `public/` is the web root. Configuration, database scripts, and `.env` stay outside it.

## Workspace pages

| Page | Purpose |
| --- | --- |
| `/login.html` | Sign in with an email and password |
| `/register.html` | Create an account and return to login |
| `/index.php/dashboard` | See task counts, recent tasks, and active goal progress |
| `/index.php/tasks` | Create, edit, complete, reopen, and delete tasks, with search and filters |
| `/index.php/goals` | Manage goals and their status, record progress, or open a dated report |
| `/index.php/progress` | Review task completion, goal counts, and current daily and weekly progress |

The sidebar switches views and keeps the current view highlighted. On smaller screens, use **Menu** to open it. **Log out** ends the PHP session. Earlier workspace URLs such as `/app.html`, `/index.php/create`, and `/index.php/tasks/completed` still open the relevant view or status filter.

## Frontend architecture

- `public/app.php` contains the shared workspace, navigation, view containers, and forms. `public/app.js` switches views and checks the session. The account forms have their own HTML pages and share `public/js/auth.js`.
- `public/js/api.js` handles JSON requests, session cookies, and the in-memory CSRF token. `public/js/ui.js` provides dialogs, messages, progress bars, date formatting, and helpers for loading and retrying individual sections.
- `public/js/tasks.js` and `public/js/goals.js` connect their lists, filters, and forms to the API. `public/js/overview.js` renders the Dashboard and Progress views. `public/styles.css` defines the shared visual components, desktop sidebar, mobile menu, and responsive task cards.
- `controllers/` validates requests, `models/` contains PostgreSQL queries, and `config/` holds the database connection and PHP helpers. `database/` contains the schema and seed scripts, and `tests/` contains the integration suite.

## Frontend performance

Each view fetches the data it needs. After the session check, the Dashboard loads counts, four recent tasks, and four active goals concurrently. Progress uses one counts request and one paginated goals request. Goal summaries come from a single grouped database query for the page, and dated entries load only when you open a detailed report. Earlier API responses keep their default shape.

My Tasks and Goals load up to 10 records per page. Task searches wait 300 milliseconds after typing, and an older response cannot overwrite a newer search. Category choices are reused in memory while the workspace is open. Successful writes refresh the affected list or summary, and recording progress updates the affected goal's progress bar for the current period. Individual sections offer their own retry controls.

The pages use native controls, system fonts, and CSS progress bars. PHP still authenticates and authorizes API requests and checks CSRF tokens on writes. The frontend renders user text with `textContent`.

## Manual verification

1. Register a new account. Confirm that invalid email, a password mismatch, and a duplicate email are handled. Try an incorrect password, then sign in successfully.
2. Create a task on the Dashboard, complete it, and check that the counts update. In **My Tasks**, edit the task, try search and both filters, and cancel and confirm deletion. Create 11 tasks to exercise **Previous** and **Next**.
3. Create one daily and one weekly goal. Edit a goal, add progress, and check the totals in **Goals** and **Progress**. Open **View progress** and select a date to verify the period. Try marking a goal completed, reopening it, and deleting it.
4. Resize to 375, 768, 1024, and 1440 pixels. Use Tab and Enter to navigate, and Escape to dismiss a dialog or the mobile menu. Confirm visible focus and readable forms.
5. Use the browser Network panel to slow or interrupt a request. Check for loading states and retry feedback. Log out in one tab and make a protected request in another tab to verify that the session redirects to login.

## Known limitations

- Lists use offset pagination. If concurrent deletion leaves a page empty, the interface checks the preceding page.
- Progress shows the current periods for the displayed page of goals. Older daily or weekly entries are available one period at a time in **View progress**. The API supplies no account-wide historical time series.
- The interface uses the browser's calendar date for current views. The server determines which dates it will accept for recording progress using `APP_TIMEZONE`.
- MAMP's own PHP configuration needs separate verification when using that setup.

## Run with MAMP and PostgreSQL

The built-in PHP server remains supported. MAMP is an alternative way to run the same application through Apache; it does not replace PostgreSQL.

1. In MAMP, select an Apache/PHP setup with PHP 8.2 or newer. Set the document root to this project's **`public` directory**, for example `/Users/jezzjezz/TaskManager/public`.
2. Keep your PostgreSQL server running. Configure `.env` for its host, port, role, password, and `task_manager` database. Do not change these settings to MAMP's MySQL credentials.
3. Confirm that MAMP's selected PHP has `pdo_pgsql` and `mbstring`. The CLI integration tests also need `curl`. Your Homebrew PHP and MAMP PHP are separate installations, so checking `php -m` alone may check the wrong one.
4. Make sure Apache allows the project's `.htaccess` settings (`AllowOverride All` for the served project directory). Start or restart MAMP's Apache server.
5. Open `http://localhost:PORT/`, replacing `PORT` with the Apache port shown in your MAMP settings. Use that same host and port throughout login and subsequent requests.

To inspect MAMP's PHP, substitute the installed version folder in these commands:

```sh
/Applications/MAMP/bin/php/phpVERSION/bin/php -m
/Applications/MAMP/bin/php/phpVERSION/bin/php --ini
```

If `pdo_pgsql` is absent, use the `--ini` output to find that PHP installation's active configuration. If a compatible `pdo_pgsql.so` is bundled but disabled, enable it with `extension=pdo_pgsql.so` in the active `php.ini`, then restart Apache. If the extension is missing, install a PDO PostgreSQL extension built for that exact PHP version and architecture, or select a MAMP PHP installation that includes it. Do not copy Homebrew's extension binary into a different PHP build. Confirm that `pdo_pgsql` loads without errors before testing database routes through MAMP.

`public/.htaccess` supports the existing `/api/...` routes when `mod_rewrite` is available. The frontend calls relative `index.php/api/...` URLs, which also work without URL rewriting. For example, `/index.php/api/me` is the fallback form of `/api/me`. Under a subfolder such as `/TaskManager/public/`, these URLs retain that prefix automatically.

The root `.htaccess` denies access to private project files if the whole project is placed under Apache's web root; `public/.htaccess` allows the public directory. Prefer serving `public/` directly.

The Milestone 3 browser checks use PHP's development server. If using MAMP, verify that its selected PHP version loads the PostgreSQL driver and that the same browser workflows work on its configured host and port.

## Add demo data

For the full demonstration dataset, run from the project root after initializing the database:

```sh
php database/seed.php
```

The script adds the M1 demo accounts `zin@email.com` and `john@email.com`. Both new accounts use the password `Student123!` for local demonstration. Zin owns three tasks and two active goals; John owns two separate tasks. Three progress entries demonstrate 83.33% daily water progress on the seed date and 80% workout progress for that week. Later periods start at zero until you add progress; rerunning the seed does not move old entries to today's date.

Passwords are hashed with PHP before insertion. Existing accounts with either demo email are skipped entirely, and their passwords and records are preserved. Rerunning the script does not duplicate their sample records. These credentials are for local demo data only. `seed.sql` remains the categories-only seed used by automated tests.

Open the workspace and log in as Zin to see the demonstration records. The same records are available through `/api/tasks`, `/api/goals`, and `/api/dashboard` after login.

The separate SQL sample script supplies PostgreSQL `INSERT` statements for two demo users, three categories, and five representative tasks:

```sh
psql -d task_manager -v ON_ERROR_STOP=1 -f database/sample_data.sql
```

`sample_data.sql` looks up generated user and category IDs, stores bcrypt password hashes, and skips tasks that already have the same owner and title. It preserves existing accounts and task edits. It does not add goals or progress. If you want the full goal demonstration, run `seed.php` first: it skips accounts already created by the SQL script, including their missing goals. You can always create goals through the interface.

Seeding the test database is optional. After creating it and initializing its schema, use `DB_NAME=task_manager_test php database/seed.php` if you want demo records there too. The test suite handles its own fixtures and does not require this command.

## Test the API directly with curl

You can use the HTML forms for everyday testing. These curl examples test the JSON endpoints directly. Typing `/api/login` into a browser address bar sends GET and returns `405 Method not allowed`; login requires POST.

The API uses a session cookie. `curl -c` saves cookies and `curl -b` sends them back. A CSRF token proves that a write request came from a client that read the session's token. Keep the hostname consistent: `localhost` and `127.0.0.1` have separate browser cookies.

First get an anonymous session and token:

```sh
curl -sS -c /tmp/task-manager-cookies.txt http://127.0.0.1:8000/api/me
```

Response:

```json
{"user":null,"csrf_token":"COPY_THIS_VALUE"}
```

Replace `TOKEN_FROM_ME` below with that value. Register an account:

```sh
curl -sS -b /tmp/task-manager-cookies.txt -c /tmp/task-manager-cookies.txt \
  -H 'Content-Type: application/json' -H 'X-CSRF-Token: TOKEN_FROM_ME' \
  -d '{"username":"zin","email":"zin@example.com","password":"Student-password-123"}' \
  http://127.0.0.1:8000/api/register
```

Registration returns `201` and public user fields. It does not log you in. Login using the same token and cookie jar:

```sh
curl -sS -b /tmp/task-manager-cookies.txt -c /tmp/task-manager-cookies.txt \
  -H 'Content-Type: application/json' -H 'X-CSRF-Token: TOKEN_FROM_ME' \
  -d '{"email":"zin@example.com","password":"Student-password-123"}' \
  http://127.0.0.1:8000/api/login
```

Login returns a **new** CSRF token and replaces the session ID. Use `TOKEN_FROM_LOGIN` from this response for subsequent writes. You can also call `/api/me` again to retrieve the current token.

List categories to find their IDs:

```sh
curl -sS -b /tmp/task-manager-cookies.txt http://127.0.0.1:8000/api/categories
```

Create a task (replace `category_id` if your category IDs differ):

```sh
curl -sS -b /tmp/task-manager-cookies.txt -c /tmp/task-manager-cookies.txt \
  -H 'Content-Type: application/json' -H 'X-CSRF-Token: TOKEN_FROM_LOGIN' \
  -d '{"title":"Finish CSC 350 Project","description":"Complete M2 backend","category_id":1}' \
  http://127.0.0.1:8000/api/tasks
```

Search with combined filters:

```sh
curl -sS -b /tmp/task-manager-cookies.txt \
  'http://127.0.0.1:8000/api/tasks?search=project&category_id=1&status=Incomplete&page=1&limit=20'
```

Mark task 1 completed (use the ID from your creation response):

```sh
curl -sS -X PATCH -b /tmp/task-manager-cookies.txt \
  -H 'Content-Type: application/json' -H 'X-CSRF-Token: TOKEN_FROM_LOGIN' \
  -d '{"status":"Completed"}' http://127.0.0.1:8000/api/tasks/1/status
```

## Endpoints

The following API routes return JSON. Bodies on registration, login, task, goal, and progress writes must be JSON objects with `Content-Type: application/json`. `POST`, `PUT`, `PATCH`, and `DELETE` require the session's `X-CSRF-Token`, including registration, login, and logout. Logout and DELETE do not require a body. Registration, login, and `/api/me` can be accessed before login. All other API routes require login. HTML pages and static assets are separate from these JSON endpoints.

| Method | Endpoint | Body or query |
| --- | --- | --- |
| POST | `/api/register` | `username`, `email`, `password` |
| POST | `/api/login` | `email`, `password` |
| POST | `/api/logout` | No body |
| GET | `/api/me` | Public user fields or `null`, plus CSRF token |
| GET | `/api/categories` | Shared categories |
| GET | `/api/tasks` | Optional `search`, `category_id`, `status`, `page`, `limit` |
| POST | `/api/tasks` | Required `title`; optional `description`, `category_id`, `status` |
| GET | `/api/tasks/{id}` | One owned task |
| PUT | `/api/tasks/{id}` | Replace editable fields using the same fields as creation |
| DELETE | `/api/tasks/{id}` | No body |
| PATCH | `/api/tasks/{id}/status` | Required `status` |
| GET | `/api/goals` | Optional `page`, `limit`, `status`, and `progress_date=YYYY-MM-DD` for period summaries |
| POST | `/api/goals` | Goal fields described below |
| GET | `/api/goals/{id}` | One owned goal |
| PUT | `/api/goals/{id}` | Replace editable fields using the same fields as creation |
| DELETE | `/api/goals/{id}` | Also deletes its progress entries |
| POST | `/api/goals/{id}/progress` | `progress_value`, `completion_date` |
| GET | `/api/goals/{id}/progress` | Optional `date=YYYY-MM-DD`; defaults to today |
| GET | `/api/dashboard` | Task and goal counts for the logged-in user, with `completed_goals` when `include=goal_counts` is supplied |

Single-item responses use `{"task":{...}}`, `{"goal":{...}}`, or `{"progress":{...}}`. Task and goal lists include their collection, `page`, `limit`, and `has_more`. Category lists use `{"categories":[...]}`. Deletes and logout return a `message`. Dashboard counts are returned directly.

`PUT` replaces all editable fields: always send the required fields and any optional values you want to keep. Omitted task status defaults to `Incomplete`; omitted goal status defaults to `Active`. Omitted descriptions become empty text, and omitted category/end date becomes `null`.

Lists default to 20 records and accept `limit` from 1 to 100 and `page` from 1 to 1000000. They sort newest ID first. Empty lists return `[]`. Search treats `%` and `_` literally. Query values containing spaces should be URL encoded, for example with curl's `--get --data-urlencode`.

Creation returns `201`; successful reads, edits, and deletions return `200`. Error responses use `{"error":"Explanation"}`:

| Status | Meaning |
| --- | --- |
| 400 | Malformed JSON or body is not an object |
| 401 | Login required or incorrect login credentials |
| 403 | Missing or incorrect CSRF token |
| 404 | Unknown route, missing record, or record belongs to someone else |
| 405 | Unsupported method; the `Allow` response header lists supported methods |
| 409 | Email already registered |
| 413 | Body exceeds 64 KiB |
| 415 | Body needs `Content-Type: application/json` |
| 422 | Invalid fields, dates, values, or choices |
| 500 | Unexpected error; JSON includes a request ID for the server log |

Emails are normalized to lowercase. Passwords must contain 8 to 72 bytes and no null characters. Task titles allow 255 characters, usernames 50, emails 100, goal names 100, and descriptions 20000. Unknown body fields are rejected, including client-supplied `user_id`.

## Goals and progress

Example goal body for `POST /api/goals`:

```json
{
  "goal_name": "Drink Water",
  "description": "Liters per day",
  "target_value": "3.00",
  "frequency": "Daily",
  "start_date": "2026-09-01",
  "end_date": "2026-12-31",
  "status": "Active"
}
```

Required: `goal_name`, `target_value`, `frequency`, `start_date`. Optional: `description`, `end_date`, `status`. Targets and progress amounts must be positive, at most `99999999.99`, with at most two decimal places. PostgreSQL returns `NUMERIC` values as strings to preserve their decimal precision.

For `POST /api/goals/1/progress`, a sample body is:

```json
{"progress_value":"2.50","completion_date":"2026-09-29"}
```

Read it with `GET /api/goals/1/progress?date=2026-09-29`. The response includes `period_start`, `period_end`, `entries`, `total_progress`, `target_value`, and `percentage`.

- **Daily:** add all entries on the selected date. `2.5 / 3 * 100 = 83.33%`.
- **Weekly:** add entries from Monday through Sunday containing the selected date. Four workouts against a target of five gives `80%`.
- Multiple entries on a date are allowed and added together. Totals reset for each reporting period. There is no automatic change to the goal's status when a period reaches its target; M1 describes recurring goals rather than one-time completion.
- Progress may exceed 100%. Dates must fall within the goal's duration and cannot be in the future. Only `Active` goals accept new progress. Old entries remain readable after a status change.
- The default reporting date uses `APP_TIMEZONE`, currently `America/New_York`. Reports can select any valid date, including an empty period.
- A date edit cannot exclude existing progress entries. Changing frequency recalculates the same dated history into the new daily/weekly periods; it does not erase entries.

## Learn how the files work

| File | Responsibility | How to test it |
| --- | --- | --- |
| `database/schema.sql` | Defines the five tables, relationships, checks, and indexes | Initialize an empty database; inspect it with `psql -d task_manager -c '\dt'` |
| `database/seed.sql` | Adds School, Work, Personal | `GET /api/categories` after login |
| `database/seed.php` | Adds hashed demo users, tasks, goals, and recent progress | Log in as Zin through the HTML form |
| `database/sample_data.sql` | Provides repeatable SQL inserts for representative users and tasks | Run with `psql` after schema initialization |
| `config/database.php` | Loads settings and creates the PDO connection | Call `/api/me`; connection failures produce a safe JSON error |
| `config/helpers.php` | Small shared functions for JSON, validation, pagination, and login checks | Send malformed JSON, empty fields, or unauthenticated requests |
| `models/User.php` | Creates users and retrieves account information | Register and log in |
| `models/Category.php` | Lists and checks shared categories | Read categories; try an invalid category ID |
| `models/Task.php` | Task CRUD, filtered queries, task counts | Create, read, edit, search, complete, delete tasks |
| `models/Goal.php` | Goal CRUD and goal counts | Create, edit, list, delete goals |
| `models/GoalProgress.php` | Inserts dated progress, reads history, calculates totals | Record amounts and request daily/weekly reports |
| `controllers/AuthController.php` | Validates account input and manages authenticated sessions | Test login/logout and inspect `/api/me` |
| `controllers/TaskController.php` | Validates task fields and delegates SQL to `Task` | Try valid and invalid task requests |
| `controllers/GoalController.php` | Validates goals and progress, including ownership and dates | Try invalid dates, inactive goals, another user's goal |
| `public/index.php` | Routes HTML/assets and API requests, starts sessions, checks CSRF, catches errors | Open `/` and call the endpoints above |
| `public/router.php` | Sends local development requests to `index.php` | Start the server with the documented command |
| `public/login.html`, `public/register.html` | Account forms connected to the existing authentication API | Register, log in, and try invalid credentials |
| `public/app.php` | Shared template for the four workspace views and their dialogs | Complete the workflows described above |
| `public/app.js`, `public/js/` | Navigation, API calls, authentication, shared UI, and feature modules | Submit forms and check updates without a manual reload |
| `public/styles.css` | Styles the forms, tables, and responsive layout | Resize the browser and inspect the sidebar, forms, and task cards |
| `.htaccess`, `public/.htaccess` | Apache access controls and optional URL rewriting | Verify public pages load and `.env` is inaccessible through Apache |
| `tests/run.php` | Runs real HTTP requests against a separate PostgreSQL test database | Run the command below |

`config/helpers.php` avoids copying the same validation and response functions into every controller. The frontend adds no duplicate database logic: it calls the existing controllers through the API. There is no service layer.

A task creation travels through these steps:

1. PHP receives `POST /api/tasks` in `public/index.php`.
2. The session identifies the user. The CSRF header is checked. `json_decode()` turns JSON into PHP values.
3. `TaskController` validates the fields and category.
4. `Task::createTask()` calls PDO's `prepare()` with SQL placeholders such as `:title`.
5. `execute()` sends values separately from the SQL. PostgreSQL inserts the row, checks constraints, and returns it through `RETURNING *`.
6. `fetch()` turns that row into a PHP array. `json_encode()` turns the array into the JSON response.

Other useful concepts:

- `SELECT` reads, `INSERT` creates, `UPDATE` edits, and `DELETE` removes rows.
- A foreign key links a child row to an existing parent. `ON DELETE CASCADE` removes dependent records when their parent is deleted.
- `password_hash()` stores a one-way password hash. `password_verify()` compares a supplied password with that hash; the application never decrypts passwords.
- `$_SESSION` stores login data on the server. The cookie contains its identifier. Logout removes that data and expires the cookie.
- `hash_equals()` safely compares CSRF tokens. Tokens are generated with `random_bytes()` and must stay with their session cookie.
- `beginTransaction()` and `commit()` make related SQL operations succeed together. Goal operations lock the parent row so an edit cannot race with a progress entry. Failed transactions are rolled back.
- A constructor saves the connection in `$this->pdo`, so other methods in that object can use it. `private` means only that class can directly access the property. `array|false` means a function returns either a row or `false` if none was found. `never` means a function always throws or exits.
- JSON strings are data. The frontend displays user text with `textContent`; it does not insert descriptions or titles as raw HTML.

## Security

- PHP hashes passwords with `password_hash()` and checks them with `password_verify()`. Successful login rotates the session ID and CSRF token. Logout destroys the session and expires the cookie. Protected requests verify that the session's user still exists.
- The session cookie uses HttpOnly and SameSite=Lax. The web server's HTTPS flag enables Secure automatically. For a deployment where a reverse proxy ends HTTPS, set `SESSION_SECURE=1` explicitly. Local HTTP development uses `SESSION_SECURE=0`.
- PHP checks the CSRF token for writes, including account and logout requests. The task, goal, progress, and dashboard queries use the session's user ID. PDO prepared statements bind input values, and server-side validation checks supported fields, types, lengths, and limits.
- Taskiefy renders user text with `textContent`. Its Content Security Policy allows same-origin resources and prevents the app from being framed. PHP sends the policy for its responses. Apache requires `mod_headers` for the same policy on the directly served login and registration pages.
- Unexpected API errors return a generic JSON message. The exception log records error type, code, file, and line. The frontend checks JSON responses and times out after 15 seconds. It keeps failed form drafts and asks users to verify whether a timed-out write was saved before trying again.
- Run `php tests/run.php` against `task_manager_test` to exercise the security cases, including separate accounts, session and cookie behavior, CSRF, validation, and private-file routing. See [the Phase 2 report](docs/phase2-security-report.md) for results and manual checks.

Use HTTPS in a deployment and keep `.env` outside the web root. Taskiefy has no application-level login rate limiter. Production should enforce a rate limit at the hosting or proxy layer. PHP's session storage and retention settings govern normal session expiry.

## Observability

Every API request returns an `X-Request-ID` header and produces a JSON completion record in PHP's error log. A handled 500 response includes the same value in its `request_id` field. Requests lasting at least 500 ms are marked as slow. Logs use normalized paths such as `/api/tasks/{id}`, and omit raw URLs, query strings, bodies, account identities, credentials, session IDs, and CSRF tokens.

On the PHP development server, records normally appear in the terminal. MAMP commonly uses `/Applications/MAMP/logs/php_error.log`. Check PHP's `error_log` setting if your installation uses another location. To capture a private local file, start the server with:

```sh
log_file=$(mktemp "${TMPDIR:-/tmp}/taskiefy-log.XXXXXX")
printf '%s\n' "$log_file"
php -d "error_log=$log_file" -S 127.0.0.1:8000 -t public public/router.php
```

To investigate an error, open the failed API request in the browser's Network panel and copy its `X-Request-ID`. In another terminal, search the PHP log for that value:

```sh
grep -F -- 'PASTE_REQUEST_ID_HERE' /path/to/php-error.log
php scripts/summarize-logs.php /path/to/php-error.log
```

The summary reports totals, status counts, average server duration, database connection failures, and up to five of the longest requests in the file. Run `php tests/observability.php` to verify request correlation, privacy, and logging behavior. The test uses temporary files and does not require a running database.

Keep log files outside the web root and Git. For a deployment, restrict file access and configure PHP or the host to rotate and expire logs. Review access-log formats separately so the web server does not record query strings or sensitive headers. See the [Phase 4 observability report](docs/phase4-observability-report.md) for examples and measured results.

## Accessibility and responsive layouts

- Use **Tab** and **Shift+Tab** to move between controls. The workspace's first tab stop is **Skip to content**. Use **Enter** or **Space** to activate buttons and **Escape** to dismiss a dialog or an open mobile menu. In task and goal dialogs, the first field receives focus. Closing a dialog restores its opener when possible. If a completed action replaces the focused row, focus returns to the view heading.
- Forms label their inputs and identify required fields. Custom validation marks the field and links its error message. Task search announces matching results, and save and progress actions retain their live feedback. Form controls have a visible focus outline and higher-contrast borders.
- The navigation collapses on smaller screens. Task rows become cards, and dialogs can scroll within short viewports. Phase 6 tested 320, 375, 390, 768, 1024, and 1440 CSS px, a landscape viewport, and a 200% text-size simulation in Chrome. The app uses no interface animations.

Run the [browser journeys](#browser-journeys) for the keyboard-only and reflow checks. To repeat an automated audit, follow the [Lighthouse procedure](#performance-testing), select **Accessibility**, and audit Login, Registration, Dashboard, My Tasks, Goals, and Progress. Keep the authenticated session for the last four. Open representative dialogs and check their focus and errors separately.

The [Phase 6 report](docs/phase6-accessibility-report.md) and [sanitized measurements](docs/accessibility/phase6-measurements.json) record the findings, scores, and test limits. Screen-reader behavior, other browsers, and browser-toolbar zoom still need independent verification.

## Performance testing

1. Start Taskiefy with a disposable test account. Use representative data such as 12 tasks and two active goals with progress.
2. Open **Lighthouse** in Chrome DevTools. Use **Navigation** mode and select Performance, Accessibility, and Best Practices. Audit Login and Registration while signed out. Sign in before auditing Dashboard and My Tasks, and turn off **Clear storage** to keep the session cookie. Clear the HTTP cache separately before each cold run.
3. Confirm that authenticated reports show the workspace URL and signed-in view. Match the device, throttling, and fixture data, run each workspace audit at least twice, and compare FCP, LCP, TBT, CLS, Speed Index, and the category scores.
4. Use the **Network** panel with **Disable cache** unchecked to inspect repeat navigation. Unchanged CSS, JavaScript, and SVG files should revalidate. Check that `/api/me` and private data still use `Cache-Control: no-store`. Filter a task list to exactly ten results to verify that **Next** is disabled on the final page.
5. To measure API server timings, capture the PHP log as described in [Observability](#observability) and run `php scripts/summarize-logs.php` against it.

See the [Phase 5 performance report](docs/phase5-performance-report.md) and [sanitized measurements](docs/performance/phase5-measurements.json) for the recorded runs.

## GitHub Actions

**Taskiefy CI** runs on pushes to `main` and `feat/taskiefy-workspace`, and on pull requests targeting `main`. The badge shows the feature branch's status. Manual runs are available from **Run workflow** once `ci.yml` is on the default branch. Manual runs require repository write access.

The workflow checks PHP and JavaScript syntax, runs the PHP unit, integration, and observability suites, and executes six browser journeys with Playwright Chromium. It creates a fresh PostgreSQL service with a disposable `task_manager_test` database for each run.

On GitHub, open **Actions**, select **Taskiefy CI**, then open the run and select the **quality-checks** job. Expand a step for its result. The run's **Artifacts** section contains the `taskiefy-test-results-*` download when a suite produced a summary. Summaries contain suite counts where available, browser journey statuses, and exit codes. They are retained for seven days. Reproduce a failed suite locally with the commands below to see its assertion details.

See the [Phase 7 CI/CD report](docs/phase7-cicd-report.md) for verification results, broader local regressions, and rollback instructions.

## Run the tests

### PHP unit and integration checks

Run the unit checks with PHP and `mbstring`. They need no database or web server.

```sh
php tests/unit.php
```

For integration checks, create the separate PostgreSQL test database once if it does not already exist:

```sh
createdb task_manager_test
```

Then run:

```sh
php tests/run.php
```

The script uses `.env` credentials, forces the database name to `task_manager_test`, starts its own temporary local PHP server on a free port, and initializes the test schema if absent. It does not use your development server. Each simulated browser has separate cookies. Each run registers unique accounts and deletes only those accounts and their dependent records in cleanup. It does not truncate tables or drop a database.

The suite covers registration, password hashes, duplicate emails, login/logout, task CRUD and completion, search and combined filters, pagination, goal CRUD, daily/weekly sums, date and numeric validation, inactive goals, CSRF rejection, JSON errors, invalid routes/methods, private file URLs, dashboard counts, cascading deletion, and cross-user reads and writes. It also checks HTML and asset responses, explicit `index.php/api/...` session handling, and PostgreSQL constraints directly in an isolated schema that rolls back after the checks.

### Observability checks

Run the observability suite from the repository root. It starts a temporary PHP server and uses local fixtures, including an unavailable database connection.

```sh
php tests/observability.php
```

### Browser journeys

Run the PHP integration suite first to prepare `task_manager_test`. The optional browser runner uses Node.js 22 or newer and Playwright. Install the test tool in a temporary directory:

```sh
qa_tools=$(mktemp -d)
npm install --prefix "$qa_tools" --no-save --no-package-lock playwright@1.62.1
"$qa_tools/node_modules/.bin/playwright" install --only-shell chromium
NODE_PATH="$qa_tools/node_modules" node tests/browser.cjs
```

If Google Chrome is already installed, you can skip the Chromium download and run `TASKIEFY_BROWSER_CHANNEL=chrome NODE_PATH="$qa_tools/node_modules" node tests/browser.cjs` instead. The runner starts its own local PHP server against `task_manager_test`. It uses separate browser sessions and removes its generated accounts and dependent records after the run. It covers new-user onboarding, daily and weekly goal tracking, recovery after a rejected form submission, two-account isolation, keyboard-only use, and responsive layouts.

### Syntax and manual checks

Run the same syntax checks as CI from the repository root with Bash.

```bash
bash -eo pipefail <<'BASH'
find config models controllers public database tests scripts -type f -name '*.php' -print0 |
    while IFS= read -r -d '' file; do php -l "$file"; done
find public -type f -name '*.js' -print0 |
    while IFS= read -r -d '' file; do node --input-type=module --check < "$file"; done
find tests -type f -name '*.cjs' -print0 |
    while IFS= read -r -d '' file; do node --check "$file"; done
BASH
```

See the [Phase 3 QA report](docs/phase3-qa-report.md) for results and the coverage matrix. The [manual verification steps](#manual-verification) include responsive layout, keyboard navigation, and network recovery.

If a test fails, the script prints the error and the temporary server-log path. Connection errors usually mean PostgreSQL is stopped or the `.env` role/password does not match your server. A `could not find driver` error means PHP needs `pdo_pgsql`. If `/api/me` works but writes return `403`, check that your cookie jar and current CSRF token belong to the same session.

If local login does not persist, verify that `SESSION_SECURE=0`, cookies are allowed, and all page/API requests use the same host and port.
