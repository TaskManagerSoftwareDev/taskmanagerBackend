<?php

require dirname(__DIR__) . '/config/RequestLog.php';

$directory = sys_get_temp_dir() . '/taskiefy-observability-' . bin2hex(random_bytes(8));
mkdir($directory, 0700);
mkdir($directory . '/sessions', 0700);
$log = $directory . '/php.log';
$checks = 0;

function verify(bool $condition, string $label): void
{
    global $checks;
    if (!$condition) {
        throw new RuntimeException($label);
    }
    $checks++;
}

function apiCall(CurlHandle $curl, string $base, string $path, string $method = 'GET',
    array $headers = [], ?array $body = null): array
{
    $responseHeaders = [];
    curl_setopt_array($curl, [
        CURLOPT_URL => $base . $path, CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 4,
        CURLOPT_HEADERFUNCTION => function ($curl, string $line) use (&$responseHeaders): int {
            $separator = strpos($line, ':');
            if ($separator !== false) {
                $responseHeaders[strtolower(substr($line, 0, $separator))] = trim(substr($line, $separator + 1));
            }
            return strlen($line);
        },
    ]);
    if ($body !== null) {
        curl_setopt($curl, CURLOPT_POSTFIELDS, json_encode($body, JSON_THROW_ON_ERROR));
    }
    $response = curl_exec($curl);
    verify(is_string($response), 'Fixture HTTP request failed with cURL status ' . curl_errno($curl) . ' on ' . $method . ' ' . $path);
    $id = $responseHeaders['x-request-id'] ?? '';
    verify(preg_match('/^[a-f0-9]{32}$/D', $id) === 1, 'API response contains a generated request ID.');
    return [
        'status' => curl_getinfo($curl, CURLINFO_RESPONSE_CODE), 'id' => $id,
        'json' => json_decode($response, true, 32, JSON_THROW_ON_ERROR),
        'cookie' => explode(';', $responseHeaders['set-cookie'] ?? '')[0],
    ];
}

function withServer(string $directory, string $log, string $sessions, callable $exercise): void
{
    $web = stream_socket_server('tcp://127.0.0.1:0');
    if (!$web) {
        throw new RuntimeException('Could not reserve a fixture port.');
    }
    $address = stream_socket_get_name($web, false);
    fclose($web);

    // A missing Unix socket gives PDO a deterministic failure without touching a real database.
    $env = array_replace(getenv(), [
        'DB_HOST' => "$directory/missing", 'DB_PORT' => '5432', 'DB_NAME' => 'task_manager_test',
        'DB_USER' => 'qa-database-user-marker', 'DB_PASSWORD' => 'qa-database-password-marker', 'SESSION_SECURE' => '0',
    ]);
    $server = proc_open([PHP_BINARY, '-d', "error_log=$log", '-d', "session.save_path=$sessions",
        '-S', $address, '-t', 'public', 'public/router.php'],
        [0 => ['pipe', 'r'], 1 => ['file', "$directory/server.log", 'a'], 2 => ['file', "$directory/server.log", 'a']],
        $pipes, dirname(__DIR__), $env);
    if (!is_resource($server)) {
        throw new RuntimeException('Could not start the fixture server.');
    }
    fclose($pipes[0]);
    try {
        for ($attempt = 0; $attempt < 50; $attempt++) {
            $probe = @stream_socket_client('tcp://' . $address, $code, $message, 0.1);
            if ($probe) {
                fclose($probe);
                $curl = curl_init();
                curl_setopt($curl, CURLOPT_COOKIEFILE, '');
                $exercise($curl, 'http://' . $address);
                return;
            }
            usleep(100000);
        }
        throw new RuntimeException('Fixture server did not start.');
    } finally {
        proc_terminate($server);
        proc_close($server);
    }
}

$failed = false;
try {
    $ids = [];
    $markers = ['qa-password-marker-123', 'qa-user-marker@example.test', 'qa-search-marker', 'qa-incoming-id-marker',
        'qa-database-user-marker', 'qa-database-password-marker', 'qa-authorization-marker', 'qa-unknown-route-marker'];
    withServer($directory, $log, "$directory/sessions", function ($curl, $base) use (&$ids, &$markers): void {
        $me = apiCall($curl, $base, '/index.php/api/me', headers: ['X-Request-ID: qa-incoming-id-marker']);
        $ids['session'] = $me['id'];
        verify($me['status'] === 200 && $me['json']['user'] === null, 'Anonymous session contract is preserved.');
        verify($me['id'] !== 'qa-incoming-id-marker', 'The server generates its own request ID.');
        $markers[] = $me['json']['csrf_token'];
        $markers[] = explode('=', $me['cookie'], 2)[1] ?? '';

        $guarded = apiCall($curl, $base, '/api/tasks/314159?search=qa-search-marker', headers: [
            'Authorization: Bearer qa-authorization-marker',
        ]);
        $ids['protected'] = $guarded['id'];
        verify($guarded['status'] === 401, 'Authorization still protects private routes.');

        $unknown = apiCall($curl, $base, '/api/qa-unknown-route-marker');
        $ids['unknown'] = $unknown['id'];
        verify($unknown['status'] === 404, 'Unknown API routes still return 404.');

        $failure = apiCall($curl, $base, '/api/login', 'POST', [
            'Content-Type: application/json', 'X-CSRF-Token: ' . $me['json']['csrf_token'],
        ], ['email' => 'qa-user-marker@example.test', 'password' => 'qa-password-marker-123']);
        $ids['database'] = $failure['id'];
        verify($failure['status'] === 500 && $failure['json'] === [
            'error' => 'The server could not complete this request.', 'request_id' => $failure['id'],
        ], 'A database failure returns a generic response with the same request ID as its header.');
    });
    withServer($directory, $log, "$directory/missing", function ($curl, $base) use (&$ids): void {
        $response = apiCall($curl, $base, '/api/me');
        $ids['unexpected'] = $response['id'];
        verify($response['status'] === 500 && $response['json']['request_id'] === $response['id'],
            'Unexpected session errors also return a safe reference.');
    });
    withServer($directory, "$directory/missing/php.log", "$directory/sessions", function ($curl, $base): void {
        verify(apiCall($curl, $base, '/api/me')['status'] === 200,
            'An unavailable logging destination does not change the API response.');
    });

    verify(count(array_unique($ids)) === count($ids), 'Separate requests get distinct request IDs.');
    $lines = file($log, FILE_IGNORE_NEW_LINES);
    $entries = [];
    foreach ($lines as $line) {
        $entry = RequestLog::parseLine($line);
        verify($entry !== null && isset($entry['timestamp'], $entry['duration_ms']) && $entry['duration_ms'] >= 0,
            'Each application log line contains valid structured JSON and timing.');
        $entries[$entry['request_id']][$entry['event']] = $entry;
    }
    verify(count($entries) === 5 && count($lines) === 7, 'Five requests produce five completions and two diagnostics.');
    verify($entries[$ids['session']]['request.completed']['level'] === 'INFO', 'Successful requests log at INFO.');
    $protected = $entries[$ids['protected']]['request.completed'];
    verify($protected['route'] === '/api/tasks/{id}' && $protected['status'] === 401 &&
        $protected['level'] === 'WARNING', 'Protected routes log normalized paths and warning outcomes.');
    verify($entries[$ids['unknown']]['request.completed']['route'] === 'unmatched', 'Unknown paths use a fixed log label.');
    $db = $entries[$ids['database']]['database.connection_failed'] ?? [];
    verify(isset($entries[$ids['database']]['request.completed']) &&
        ($db['exception_type'] ?? null) === 'PDOException' && isset($db['db_connect_ms']) && $db['status'] === 500,
        'Database diagnostic and completion share the response request ID.');
    verify(isset($entries[$ids['unexpected']]['request.unexpected_error'],
        $entries[$ids['unexpected']]['request.completed']), 'Unexpected errors share the completion request ID.');
    $contents = implode("\n", $lines);
    foreach ($markers as $marker) {
        verify($marker !== '' && !str_contains($contents, $marker), 'Sensitive fixture values are absent from application logs.');
    }
    verify(!str_contains($contents, '/api/tasks/314159'), 'The recorded route never contains the raw task ID.');

    $summary = shell_exec(escapeshellarg(PHP_BINARY) . ' ' .
        escapeshellarg(dirname(__DIR__) . '/scripts/summarize-logs.php') . ' ' . escapeshellarg($log));
    $metrics = json_decode($summary ?? '', true, 32, JSON_THROW_ON_ERROR);
    verify($metrics['total_requests'] === 5 && $metrics['successful_requests'] === 1 &&
        $metrics['failed_requests'] === 4 && $metrics['database_connection_failures'] === 1,
        'Metrics count completed requests once and count database diagnostics separately.');
    verify($metrics['status_counts'] === [200 => 1, 401 => 1, 404 => 1, 500 => 2] &&
        count($metrics['slowest_requests']) === 5 && $metrics['average_duration_ms'] >= 0,
        'Metrics include status counts, average duration, and up to five slowest requests.');

    // Use a controlled start time to check the slow flag without making the HTTP tests wait.
    ini_set('error_log', "$directory/slow.log");
    http_response_code(200);
    (new RequestLog('GET', hrtime(true) - 600_000_000))->complete();
    $slow = RequestLog::parseLine(file_get_contents("$directory/slow.log"));
    verify($slow['slow'] === true && $slow['level'] === 'WARNING' && $slow['duration_ms'] >= 500,
        'A slow successful request is flagged as a warning.');
    echo "PASS: $checks observability checks.\n";
} catch (Throwable $error) {
    $failed = true;
    fwrite(STDERR, 'FAIL: ' . $error->getMessage() . "\n");
} finally {
    foreach (glob("$directory/sessions/*") as $session) {
        unlink($session);
    }
    foreach (glob("$directory/*.log") as $file) {
        unlink($file);
    }
    rmdir("$directory/sessions");
    rmdir($directory);
}
exit($failed ? 1 : 0);
