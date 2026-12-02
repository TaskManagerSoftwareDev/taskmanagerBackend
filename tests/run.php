<?php
// Run with: DB_USER=your_username php tests/run.php
// This script starts its own HTTP server and uses only task_manager_test.
putenv('DB_NAME=task_manager_test');
putenv('SESSION_SECURE=0');
require dirname(__DIR__) . '/config/database.php';
require dirname(__DIR__) . '/config/helpers.php';
require dirname(__DIR__) . '/config/RequestLog.php';

$pdo = null;
$server = null;
$clients = [];
$createdUserIds = [];
$checks = 0;
$logFile = tempnam(sys_get_temp_dir(), 'task-manager-test-log-');

// Fail immediately when an observable result differs from what the API promises.
function check(bool $condition, string $message): void
{
    global $checks;
    if (!$condition) {
        throw new RuntimeException($message);
    }
    $checks++;
}

// Check PostgreSQL's own safeguard and restore the surrounding fixture transaction.
function checkConstraint(PDO $pdo, string $sql, string $expectedState, string $message): void
{
    $state = null;
    $pdo->exec('SAVEPOINT constraint_check');
    try {
        $pdo->exec($sql);
    } catch (PDOException $error) {
        $state = $error->getCode();
    } finally {
        $pdo->exec('ROLLBACK TO SAVEPOINT constraint_check');
        $pdo->exec('RELEASE SAVEPOINT constraint_check');
    }
    check($state === $expectedState, $message);
}

// Give each simulated browser its own cookie jar and CSRF token.
function newClient(): array
{
    return ['cookie' => tempnam(sys_get_temp_dir(), 'task-manager-cookie-'), 'token' => ''];
}

// Check HTML and static responses without assuming every route returns JSON.
function publicRequest(string $path, int $expected, string $expectedText, string $contentType,
    ?string $requiredHeader = null): void
{
    global $baseUrl;
    $curl = curl_init($baseUrl . $path);
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 10,
        CURLOPT_HEADER => $requiredHeader !== null]);
    $response = curl_exec($curl);
    check($response !== false, 'Public route must respond: ' . $path);
    check(curl_getinfo($curl, CURLINFO_RESPONSE_CODE) === $expected, 'Public route status: ' . $path);
    check(str_contains(curl_getinfo($curl, CURLINFO_CONTENT_TYPE) ?: '', $contentType), 'Public route content type: ' . $path);
    check(str_contains($response, $expectedText), 'Public route content: ' . $path);
    if ($requiredHeader !== null) {
        $headers = substr($response, 0, curl_getinfo($curl, CURLINFO_HEADER_SIZE));
        check(stripos($headers, $requiredHeader) !== false, 'Expected response header on ' . $path);
    }
    unset($curl);
}

function assetCacheResponse(string $path, array $headers = []): array
{
    global $baseUrl;
    $curl = curl_init($baseUrl . $path);
    curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true,
        CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 10]);
    $response = curl_exec($curl);
    if ($response === false) {
        throw new RuntimeException('Cache verification request failed.');
    }
    $headerSize = curl_getinfo($curl, CURLINFO_HEADER_SIZE);
    return [curl_getinfo($curl, CURLINFO_RESPONSE_CODE), substr($response, 0, $headerSize),
        substr($response, $headerSize)];
}

function sessionCookie(array $client): array
{
    foreach (file($client['cookie'], FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        $fields = explode("\t", $line);
        if (count($fields) === 7 && $fields[5] === 'task_manager_session') {
            return $fields;
        }
    }
    return [];
}

// Send a real HTTP request, carrying cookies just as a browser would.
function request(array &$client, string $method, string $path, ?array $body = null,
    int $expected = 200, bool $csrf = true, ?string $rawBody = null): array
{
    global $baseUrl;
    $curl = curl_init($baseUrl . $path);
    $headers = ['Content-Type: application/json'];
    if ($csrf) {
        $headers[] = 'X-CSRF-Token: ' . $client['token'];
    }
    curl_setopt_array($curl, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_COOKIEFILE => $client['cookie'], CURLOPT_COOKIEJAR => $client['cookie'],
        CURLOPT_HTTPHEADER => $headers, CURLOPT_TIMEOUT => 10]);
    if ($body !== null || $rawBody !== null) {
        curl_setopt($curl, CURLOPT_POSTFIELDS, $rawBody ?? json_encode($body, JSON_THROW_ON_ERROR));
    }
    $response = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    if ($response === false) {
        throw new RuntimeException('HTTP request failed: ' . curl_error($curl));
    }
    // Flush cookies before the next request creates a fresh cURL handle.
    curl_setopt($curl, CURLOPT_COOKIELIST, 'FLUSH');
    unset($curl);
    check($status === $expected, "$method $path expected $expected, got $status.");
    $json = json_decode($response, true, 32, JSON_THROW_ON_ERROR);
    if (isset($json['csrf_token'])) {
        $client['token'] = $json['csrf_token'];
    }
    return $json;
}

try {
    if (!extension_loaded('curl') || !extension_loaded('pdo_pgsql')) {
        throw new RuntimeException('Tests require the curl and pdo_pgsql PHP extensions.');
    }
    $pdo = connectDatabase();
    check($pdo->query('SELECT current_database()')->fetchColumn() === 'task_manager_test', 'Use only the test database.');
    // Install the schema once. Later runs keep unrelated test data and clean up only their own users.
    if ($pdo->query("SELECT to_regclass('public.users')")->fetchColumn() === null) {
        $pdo->exec(file_get_contents(dirname(__DIR__) . '/database/schema.sql'));
    }
    $pdo->exec(file_get_contents(dirname(__DIR__) . '/database/seed.sql'));
    $categoryIds = $pdo->query('SELECT category_id FROM categories ORDER BY category_id')->fetchAll(PDO::FETCH_COLUMN);
    $school = (int) $categoryIds[0];
    $work = (int) $categoryIds[1];

    // Test the SQL examples in an isolated schema, then roll everything back.
    // Remove the files' outer transaction statements because this test owns the transaction.
    $pdo->beginTransaction();
    $sampleSchema = 'sample_test_' . bin2hex(random_bytes(6));
    $pdo->exec('CREATE SCHEMA ' . $sampleSchema);
    $pdo->exec('SET LOCAL search_path TO ' . $sampleSchema);
    $schemaSql = preg_replace('/^(BEGIN|COMMIT);$/m', '', file_get_contents(dirname(__DIR__) . '/database/schema.sql'));
    $sampleSql = preg_replace('/^(BEGIN|COMMIT);$/m', '', file_get_contents(dirname(__DIR__) . '/database/sample_data.sql'));
    $pdo->exec($schemaSql);
    $pdo->exec($sampleSql);
    check((int) $pdo->query('SELECT COUNT(*) FROM tasks')->fetchColumn() === 5, 'SQL samples insert five tasks with valid foreign keys.');
    check((int) $pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() === 2, 'SQL samples create two demo users.');
    $sampleHash = $pdo->query("SELECT password_hash FROM users WHERE email = 'zin@email.com'")->fetchColumn();
    check(password_verify('Student123!', $sampleHash), 'SQL samples store a working password hash.');
    $pdo->exec("UPDATE tasks SET description = 'Keep my edits' WHERE title = 'Finish CSC 350 Project'");
    $pdo->exec($sampleSql);
    check((int) $pdo->query('SELECT COUNT(*) FROM tasks')->fetchColumn() === 5, 'Repeating SQL samples does not duplicate tasks.');
    check($pdo->query("SELECT description FROM tasks WHERE title = 'Finish CSC 350 Project'")->fetchColumn() === 'Keep my edits', 'Repeating SQL samples preserves edits.');
    checkConstraint($pdo, 'INSERT INTO users (username, email, password_hash)
        SELECT username, email, password_hash FROM users LIMIT 1', '23505',
        'PostgreSQL rejects a duplicate email independently of the controller.');
    checkConstraint($pdo, "INSERT INTO tasks (user_id, title)
        VALUES (-1, 'Isolated fixture')", '23503',
        'PostgreSQL rejects a task with a missing owner.');
    checkConstraint($pdo, "UPDATE tasks SET status = 'Unknown' WHERE task_id = (SELECT MIN(task_id) FROM tasks)",
        '23514', 'PostgreSQL rejects a task status outside the allowed set.');
    $pdo->rollBack();

    // Ask the OS for an available local port, then start PHP using that port.
    $socket = stream_socket_server('tcp://127.0.0.1:0', $errorNumber, $errorMessage);
    if (!$socket) {
        throw new RuntimeException($errorMessage);
    }
    $address = stream_socket_get_name($socket, false);
    fclose($socket);
    $baseUrl = 'http://' . $address;
    $server = proc_open([PHP_BINARY, '-d', "error_log=$logFile", '-S', $address, '-t', 'public', 'public/router.php'],
        [0 => ['pipe', 'r'], 1 => ['file', $logFile, 'a'], 2 => ['file', $logFile, 'a']],
        $pipes, dirname(__DIR__));
    if (!is_resource($server)) {
        throw new RuntimeException('Could not start the PHP test server.');
    }
    fclose($pipes[0]);
    $ready = false;
    for ($attempt = 0; $attempt < 50; $attempt++) {
        $probe = @stream_socket_client('tcp://' . $address, $errorNumber, $errorMessage, 0.1);
        if ($probe) {
            fclose($probe);
            $ready = true;
            break;
        }
        usleep(100000);
    }
    check($ready, 'Test server must start.');
    check(!secureSessionCookie(), 'Local HTTP defaults to a regular session cookie.');
    $_SERVER['HTTPS'] = 'on';
    check(secureSessionCookie(), 'Web server HTTPS detection enables Secure cookies.');
    unset($_SERVER['HTTPS']);
    putenv('SESSION_SECURE=1');
    check(secureSessionCookie(), 'Explicit TLS termination configuration enables Secure cookies.');
    putenv('SESSION_SECURE=0');
    // Preserve pretty API routes while adding explicit index.php routes for Apache without rewriting.
    publicRequest('/login.html', 200, 'id="auth-form"', 'text/html', "frame-ancestors 'none'");
    publicRequest('/register.html', 200, 'id="username"', 'text/html');
    publicRequest('/app.html', 200, 'id="task-rows"', 'text/html');
    foreach (['dashboard', 'tasks', 'progress'] as $view) {
        publicRequest('/' . $view, 200, 'data-view="' . $view . '"', 'text/html');
        publicRequest('/index.php/' . $view, 200, 'data-view="' . $view . '"', 'text/html');
    }
    foreach (['/create' => 'create', '/tasks/active' => 'active-tasks',
        '/tasks/completed' => 'completed-tasks', '/goals' => 'goals', '/goals/active' => 'active-goals',
        '/goals/completed' => 'completed-goals'] as $path => $view) {
        publicRequest($path, 200, 'data-view="' . $view . '"', 'text/html');
        publicRequest('/index.php' . $path, 200, 'data-view="' . $view . '"', 'text/html');
    }
    publicRequest('/styles.css', 200, '.table-scroll', 'text/css');
    [$assetStatus, $assetHeaders, $assetBody] = assetCacheResponse('/styles.css');
    check($assetStatus === 200 && stripos($assetHeaders, 'Cache-Control: public, no-cache') !== false &&
        preg_match('/^ETag: ("[a-f0-9]{64}")\r?$/mi', $assetHeaders, $assetTag) === 1,
        'Public CSS supplies an ETag and requires revalidation.');
    [$sameStatus, , $sameBody] = assetCacheResponse('/styles.css', ['If-None-Match: W/' . $assetTag[1]]);
    check($sameStatus === 304 && $sameBody === '', 'A matching weak validator returns no asset body.');
    [$otherStatus, , $otherBody] = assetCacheResponse('/styles.css', ['If-None-Match: "previous-version"']);
    check($otherStatus === 200 && $otherBody === $assetBody, 'A stale validator receives the asset body again.');
    [, $privateHeaders] = assetCacheResponse('/api/me', ['If-None-Match: ' . $assetTag[1]]);
    check(stripos($privateHeaders, 'Cache-Control: no-store') !== false &&
        stripos($privateHeaders, 'ETag:') === false, 'API responses retain no-store and never use asset validators.');
    publicRequest('/favicon.svg', 200, '<svg', 'image/svg+xml');
    publicRequest('/api/me', 200, '"user":null', 'application/json', 'SameSite=Lax');
    publicRequest('/app.js', 200, 'textContent', 'text/javascript');
    foreach (['api', 'auth', 'ui', 'tasks', 'goals', 'overview'] as $module) {
        publicRequest('/js/' . $module . '.js', 200, 'const ', 'text/javascript');
    }
    $clients[] = newClient();
    $clients[] = newClient();
    $alice = &$clients[0];
    $bob = &$clients[1];
    $suffix = bin2hex(random_bytes(6));
    $email = "alice-$suffix@example.com";
    $password = 'Student-password-123';

    $me = request($alice, 'GET', '/api/me');
    $guestCookie = sessionCookie($alice);
    check(str_starts_with($guestCookie[0] ?? '', '#HttpOnly_') && ($guestCookie[3] ?? '') === 'FALSE',
        'The local HTTP cookie is HttpOnly and usable without TLS.');
    request($alice, 'POST', '/create', [], 405);
    $explicitMe = request($alice, 'GET', '/index.php/api/me');
    check($explicitMe['csrf_token'] === $me['csrf_token'], 'Explicit front-controller routes share the same session.');
    check($me['user'] === null && strlen($alice['token']) === 64, 'Anonymous clients receive a token, not private user data.');
    request($alice, 'GET', '/api/tasks', null, 401);
    request($alice, 'POST', '/api/register', [], 403, false);
    request($alice, 'POST', '/api/register', ['username' => '', 'email' => 'bad', 'password' => 'short'], 422);
    $signup = ['username' => 'Alice', 'email' => $email, 'password' => $password];
    request($alice, 'POST', '/api/register', array_replace($signup, ['username' => "\u{00A0}\u{2003}"]), 422);
    request($alice, 'POST', '/api/register', array_replace($signup, ['username' => str_repeat('a', 51)]), 422);
    request($alice, 'POST', '/api/register', array_replace($signup, ['email' => 'not-an-email']), 422);
    request($alice, 'POST', '/api/register', array_replace($signup, ['password' => str_repeat(' ', 8)]), 422);
    request($alice, 'POST', '/api/register', array_replace($signup, ['password' => str_repeat('é', 37)]), 422);
    $registered = request($alice, 'POST', '/api/register', ['username' => 'Alice', 'email' => $email, 'password' => $password], 201);
    $createdUserIds[] = $registered['user']['user_id'];
    check(!isset($registered['user']['password_hash']), 'Registration must not expose a hash.');
    $statement = $pdo->prepare('SELECT password_hash FROM users WHERE user_id = :id');
    $statement->execute(['id' => $createdUserIds[0]]);
    $hash = $statement->fetchColumn();
    check($hash !== $password && password_verify($password, $hash), 'Passwords are stored as verifiable hashes.');
    request($alice, 'POST', '/api/register', ['username' => 'Duplicate', 'email' => strtoupper($email), 'password' => $password], 409);
    request($alice, 'POST', '/api/login', ['email' => $email, 'password' => 'wrong'], 401);
    $oldToken = $alice['token'];
    $login = request($alice, 'POST', '/api/login', ['email' => strtoupper($email), 'password' => $password]);
    check(!isset($login['user']['password_hash']), 'Login must not expose a password hash.');
    check(isset(sessionCookie($alice)[6]) && sessionCookie($alice)[6] !== $guestCookie[6],
        'Successful login replaces the session cookie.');
    check($alice['token'] !== $oldToken, 'Login rotates the CSRF token.');
    check(request($alice, 'GET', '/api/me')['user']['username'] === 'Alice', 'The session remembers the user.');
    check(request($alice, 'GET', '/index.php/api/me')['user']['username'] === 'Alice', 'MAMP fallback paths preserve authenticated sessions.');
    $stale = $alice;
    $stale['token'] = $oldToken;
    request($stale, 'POST', '/api/tasks', ['title' => 'Old token'], 403);
    check(count(request($alice, 'GET', '/api/categories')['categories']) === 3, 'Default categories exist.');

    request($alice, 'POST', '/api/tasks', ['title' => ''], 422);
    request($alice, 'POST', '/api/tasks', ['title' => "\u{2003}"], 422);
    request($alice, 'POST', '/api/tasks', ['title' => 'Notes', 'description' => "line\0break"], 422);
    request($alice, 'POST', '/api/tasks', ['title' => str_repeat('a', 256)], 422);
    request($alice, 'POST', '/api/tasks', ['title' => ['bad']], 422);
    request($alice, 'POST', '/api/tasks', ['title' => 'Invalid category', 'category_id' => 2147483647], 422);
    request($alice, 'POST', '/api/tasks', ['title' => 'Invalid status', 'status' => 'Done'], 422);
    request($alice, 'POST', '/api/tasks', ['title' => 'Wrong owner', 'user_id' => 2], 422);
    request($alice, 'POST', '/api/tasks', null, 400, true, '{broken');
    request($alice, 'POST', '/api/tasks', null, 400, true, '[]');
    request($alice, 'POST', '/api/tasks', null, 413, true, str_repeat(' ', 65537));
    request($alice, 'GET', '/api/dashboard?include=unknown', null, 422);
    $task = request($alice, 'POST', '/api/tasks', ['title' => 'Finish CSC 350 Project', 'category_id' => $school], 201)['task'];
    $taskId = $task['task_id'];
    check($task['status'] === 'Incomplete', 'A task starts incomplete.');
    $otherTask = request($alice, 'POST', '/api/tasks', ['title' => 'Work shift', 'category_id' => $work, 'status' => 'Completed'], 201)['task'];
    $uncategorized = request($alice, 'POST', '/api/tasks', ['title' => 'Uncategorized'], 201)['task'];
    check($uncategorized['category_id'] === null, 'M1 permits an optional category.');
    check(request($alice, 'GET', "/api/tasks/$taskId")['task']['title'] === $task['title'], 'Read back the saved task.');
    check(count(request($alice, 'GET', '/api/tasks?search=project')['tasks']) === 1, 'Search is case insensitive.');
    check(count(request($alice, 'GET', '/api/tasks?category_id=' . $school . '&status=Incomplete&search=CSC')['tasks']) === 1, 'Filters can be combined.');
    check(count(request($alice, 'GET', '/api/tasks?status=Completed')['tasks']) === 1, 'Status filtering works.');
    $pageTwo = request($alice, 'GET', '/api/tasks?limit=1&page=2');
    check(count($pageTwo['tasks']) === 1, 'Pagination returns the requested page.');
    check($pageTwo['tasks'][0]['task_id'] === $otherTask['task_id'] && $pageTwo['has_more'] === true,
        'Look-ahead preserves page offsets and signals that another task page exists.');
    $exactTaskPage = request($alice, 'GET', '/api/tasks?limit=3');
    check(count($exactTaskPage['tasks']) === 3 && $exactTaskPage['has_more'] === false,
        'An exactly full final task page reports no next page.');
    check(count(request($alice, 'GET', '/api/tasks?search=%25')['tasks']) === 0, 'A percent sign is searched literally.');
    check(count(request($alice, 'GET', '/api/tasks?search=' . urlencode("' OR 1=1 --"))['tasks']) === 0, 'SQL-looking text stays data.');
    request($alice, 'GET', '/api/tasks?page=0', null, 422);
    request($alice, 'GET', '/api/tasks?limit=101', null, 422);
    request($alice, 'GET', '/api/tasks?search[]=bad', null, 422);
    request($alice, 'GET', '/api/tasks?search=' . rawurlencode("\xFF"), null, 422);
    $editedTask = request($alice, 'PUT', "/api/tasks/$taskId", ['title' => 'Revised project', 'description' => 'Prepare M2', 'category_id' => $work, 'status' => 'Completed'])['task'];
    check($editedTask['description'] === 'Prepare M2' && $editedTask['category_id'] === $work, 'Task editing persists changes.');
    check(request($alice, 'PATCH', "/api/tasks/$taskId/status", ['status' => 'Incomplete'])['task']['status'] === 'Incomplete', 'Status can be toggled.');

    // Use fixed historical dates so these tests do not depend on which day they run.
    $goalData = ['goal_name' => 'Drink Water', 'target_value' => '3.00', 'frequency' => 'Daily',
        'start_date' => '2026-09-01', 'end_date' => '2026-12-31'];
    request($alice, 'POST', '/api/goals', array_replace($goalData, ['target_value' => 0]), 422);
    request($alice, 'POST', '/api/goals', array_replace($goalData, ['target_value' => '1.234']), 422);
    request($alice, 'POST', '/api/goals', array_replace($goalData, ['start_date' => '2026-02-30']), 422);
    request($alice, 'POST', '/api/goals', array_replace($goalData, ['end_date' => '2026-01-01']), 422);
    request($alice, 'POST', '/api/goals', array_replace($goalData, ['frequency' => 'Monthly']), 422);
    $goal = request($alice, 'POST', '/api/goals', $goalData, 201)['goal'];
    $goalId = $goal['goal_id'];
    check(request($alice, 'GET', "/api/goals/$goalId")['goal']['status'] === 'Active', 'Goals start active.');
    $goalData['description'] = 'Liters per day';
    check(request($alice, 'PUT', "/api/goals/$goalId", $goalData)['goal']['description'] === 'Liters per day', 'Goal editing works.');
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => '2.5', 'completion_date' => '2026-09-29'], 201);
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 3, 'completion_date' => '2026-09-28'], 201);
    $daily = request($alice, 'GET', "/api/goals/$goalId/progress?date=2026-09-29");
    check($daily['percentage'] === 83.33 && count($daily['entries']) === 1, 'Daily calculation excludes other dates: 2.5/3 = 83.33%.');
    check(request($alice, 'GET', "/api/goals/$goalId/progress?date=2026-09-30")['total_progress'] == 0, 'Empty periods total zero.');
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => -1, 'completion_date' => '2026-09-29'], 422);
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 1, 'completion_date' => '2026-08-31'], 422);
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 1, 'completion_date' => '2099-01-01'], 422);
    request($alice, 'PUT', "/api/goals/$goalId", array_replace($goalData, ['start_date' => '2026-09-29']), 422);
    check(request($alice, 'GET', "/api/goals/$goalId")['goal']['start_date'] === $goalData['start_date'],
        'A rejected date edit leaves the original goal start date intact.');
    check(request($alice, 'GET', "/api/goals/$goalId/progress?date=2026-09-28")['total_progress'] === 3,
        'A rejected date edit and rejected progress writes leave the saved progress intact.');
    request($alice, 'PUT', "/api/goals/$goalId", array_replace($goalData, ['status' => 'Inactive']));
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 1, 'completion_date' => '2026-09-29'], 422);
    request($alice, 'PUT', "/api/goals/$goalId", $goalData);
    request($alice, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 4, 'completion_date' => '2026-09-27'], 201);
    $overTarget = request($alice, 'GET', "/api/goals/$goalId/progress?date=2026-09-27");
    check($overTarget['percentage'] === 133.33 && $overTarget['total_progress'] === 4,
        'Tracking more than the target retains the total and reports a percentage above 100.');

    $weeklyData = array_replace($goalData, ['goal_name' => 'Workout', 'target_value' => 5, 'frequency' => 'Weekly']);
    $weeklyId = request($alice, 'POST', '/api/goals', $weeklyData, 201)['goal']['goal_id'];
    foreach (['2026-09-28', '2026-09-29', '2026-10-01', '2026-10-02', '2026-10-05'] as $date) {
        request($alice, 'POST', "/api/goals/$weeklyId/progress", ['progress_value' => 1, 'completion_date' => $date], 201);
    }
    $weekly = request($alice, 'GET', "/api/goals/$weeklyId/progress?date=2026-10-04");
    check($weekly['percentage'] == 80 && $weekly['total_progress'] == 4, 'Weekly calculation excludes the next week: 4/5 = 80%.');
    check($weekly['period_start'] === '2026-09-28' && $weekly['period_end'] === '2026-10-04', 'Weeks run Monday through Sunday.');
    $yearBoundary = request($alice, 'GET', "/api/goals/$weeklyId/progress?date=2025-12-31");
    check($yearBoundary['period_start'] === '2025-12-29' && $yearBoundary['period_end'] === '2026-01-04'
        && $yearBoundary['total_progress'] === 0, 'An empty weekly report uses the correct boundaries across years.');
    $summaries = request($alice, 'GET', '/api/goals?progress_date=2026-09-29')['goals'];
    $goalPage = request($alice, 'GET', '/api/goals?limit=1&progress_date=2026-09-29');
    check(count($goalPage['goals']) === 1 && $goalPage['has_more'] === true &&
        $goalPage['goals'][0]['progress']['percentage'] === $weekly['percentage'],
        'Goal look-ahead preserves the page size and batches summaries for returned goals.');
    check($summaries[0]['progress']['percentage'] === $weekly['percentage'] &&
        $summaries[1]['progress']['percentage'] === $daily['percentage'],
        'The paginated goal summaries match the daily and weekly reports.');
    request($alice, 'GET', '/api/goals?progress_date=2026-02-30', null, 422);
    check(count(request($alice, 'GET', '/api/goals')['goals']) === 2, 'Goal listing contains the owned goals.');
    request($alice, 'PUT', "/api/goals/$goalId", array_replace($goalData, ['status' => 'Completed']));
    $completedGoals = request($alice, 'GET', '/api/goals?status=Completed&limit=1')['goals'];
    check(count($completedGoals) === 1 && $completedGoals[0]['goal_id'] === $goalId,
        'Completed goal filtering happens before pagination and excludes active goals.');
    check(request($alice, 'GET', '/api/dashboard?include=goal_counts')['completed_goals'] === 1,
        'The expanded dashboard counts only goals with Completed status.');
    $activeGoals = request($alice, 'GET', '/api/goals?status=Active')['goals'];
    check(count($activeGoals) === 1 && $activeGoals[0]['goal_id'] === $weeklyId,
        'Active goal filtering excludes completed goals.');
    request($alice, 'GET', '/api/goals?status=Unknown', null, 422);
    request($alice, 'PUT', "/api/goals/$goalId", $goalData);
    $dashboard = request($alice, 'GET', '/api/dashboard');
    check($dashboard === ['total_tasks' => 3, 'completed_tasks' => 1, 'incomplete_tasks' => 2, 'total_goals' => 2, 'active_goals' => 2], 'Dashboard counts match stored records.');

    request($bob, 'GET', '/api/me');
    $bobEmail = "bob-$suffix@example.com";
    $bobUser = request($bob, 'POST', '/api/register', ['username' => 'Bob', 'email' => $bobEmail, 'password' => $password], 201);
    $createdUserIds[] = $bobUser['user']['user_id'];
    request($bob, 'POST', '/api/login', ['email' => $bobEmail, 'password' => $password]);
    check(request($bob, 'GET', '/api/tasks')['tasks'] === [], 'Bob cannot list Alice tasks.');
    check(request($bob, 'GET', '/api/tasks?search=Revised&category_id=' . $work
        . '&status=Incomplete&page=1&limit=1')['tasks'] === [], 'Search and pagination preserve task ownership.');
    check(request($bob, 'GET', '/api/goals')['goals'] === [], 'Bob cannot list Alice goals.');
    check(request($bob, 'GET', '/api/goals?progress_date=2026-09-29')['goals'] === [],
        'Goal summaries preserve account ownership.');
    request($alice, 'PUT', "/api/goals/$goalId", array_replace($goalData, ['status' => 'Completed']));
    check(request($bob, 'GET', '/api/goals?status=Completed')['goals'] === [], 'Completed goal queries remain scoped to their user.');
    check(request($bob, 'GET', '/api/dashboard')['total_tasks'] === 0, 'Dashboard is scoped to its user.');
    check(request($bob, 'GET', '/api/dashboard?include=goal_counts')['completed_goals'] === 0,
        'Opt-in dashboard counts preserve goal ownership.');
    request($bob, 'GET', "/api/tasks/$taskId", null, 404);
    request($bob, 'PUT', "/api/tasks/$taskId", ['title' => 'Stolen'], 404);
    request($bob, 'PATCH', "/api/tasks/$taskId/status", ['status' => 'Completed'], 404);
    request($bob, 'DELETE', "/api/tasks/$taskId", null, 404);
    request($bob, 'GET', "/api/goals/$goalId", null, 404);
    request($bob, 'PUT', "/api/goals/$goalId", $goalData, 404);
    request($bob, 'DELETE', "/api/goals/$goalId", null, 404);
    request($bob, 'GET', "/api/goals/$goalId/progress", null, 404);
    request($bob, 'POST', "/api/goals/$goalId/progress", ['progress_value' => 1, 'completion_date' => '2026-09-29'], 404);
    $statement = $pdo->prepare('DELETE FROM users WHERE user_id = :id');
    $statement->execute(['id' => $bobUser['user']['user_id']]);
    request($bob, 'GET', '/api/dashboard', null, 401);
    check(request($bob, 'GET', '/api/me')['user'] === null, 'Removing the test account clears its active session.');

    request($alice, 'GET', '/api/unknown', null, 404);
    request($alice, 'POST', '/api/dashboard', [], 405);
    request($alice, 'GET', '/.env', null, 404);
    request($alice, 'GET', '/database/schema.sql', null, 404);
    request($alice, 'POST', '/api/tasks', ['title' => 'Missing CSRF'], 403, false);
    request($alice, 'DELETE', "/api/tasks/$taskId");
    request($alice, 'GET', "/api/tasks/$taskId", null, 404);
    request($alice, 'DELETE', "/api/goals/$goalId");
    request($alice, 'GET', "/api/goals/$goalId", null, 404);
    $statement = $pdo->prepare('SELECT COUNT(*) FROM goal_progress WHERE goal_id = :id');
    $statement->execute(['id' => $goalId]);
    check((int) $statement->fetchColumn() === 0, 'Deleting a goal cascades to its progress records.');
    request($alice, 'POST', '/api/logout');
    check(sessionCookie($alice) === [], 'Logout expires the session cookie.');
    request($alice, 'GET', '/api/dashboard', null, 401);
    check(request($alice, 'GET', '/api/me')['user'] === null, 'Logout clears authentication.');

    $outcomes = [];
    foreach (file($logFile, FILE_IGNORE_NEW_LINES) as $line) {
        $entry = RequestLog::parseLine($line);
        if (($entry['event'] ?? null) === 'request.completed') {
            $outcomes[$entry['operation']][$entry['outcome']] = true;
        }
    }
    check(isset($outcomes['auth.login']['succeeded'], $outcomes['auth.login']['authentication_failed']),
        'Login outcomes are distinguishable in the structured log.');
    check(isset($outcomes['task.create']['succeeded'], $outcomes['task.create']['forbidden']),
        'Task creation and denied CSRF requests are logged without a separate operation record.');
    check(isset($outcomes['goal.record_progress']['succeeded'], $outcomes['goal.delete']['not_found']),
        'Goal operations record both success and generic not-found outcomes.');
    echo "PASS: $checks checks using real HTTP requests and task_manager_test.\n";
} catch (Throwable $exception) {
    fwrite(STDERR, 'FAIL: ' . $exception->getMessage() . "\n");
    fwrite(STDERR, "Server log: $logFile\n");
    $failed = true;
} finally {
    if (is_resource($server)) {
        proc_terminate($server);
        proc_close($server);
    }
    if ($pdo instanceof PDO) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        // Delete only users created by this run; foreign keys remove their tasks, goals, and progress.
        foreach ($createdUserIds as $userId) {
            $statement = $pdo->prepare('DELETE FROM users WHERE user_id = :id');
            $statement->execute(['id' => $userId]);
        }
    }
    foreach ($clients as $client) {
        unlink($client['cookie']);
    }
    if (!isset($failed)) {
        unlink($logFile);
    }
}
exit(isset($failed) ? 1 : 0);
