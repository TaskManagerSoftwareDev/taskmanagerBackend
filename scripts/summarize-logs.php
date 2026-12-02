<?php

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}
require dirname(__DIR__) . '/config/RequestLog.php';

if ($argc !== 2 || !is_file($argv[1]) || !is_readable($argv[1])) {
    fwrite(STDERR, "Usage: php scripts/summarize-logs.php /path/to/php-error.log\n");
    exit(1);
}
$log = @fopen($argv[1], 'r');
if ($log === false) {
    fwrite(STDERR, "Could not open the log file.\n");
    exit(1);
}

$total = $successful = $clientErrors = $serverErrors = $dbFailures = $slow = 0;
$durationTotal = 0.0;
$statusCounts = [];
$slowest = [];

while (($line = fgets($log)) !== false) {
    $entry = RequestLog::parseLine($line);
    $event = $entry['event'] ?? null;
    if ($event === 'database.connection_failed') {
        $dbFailures++;
    }
    if ($event !== 'request.completed') {
        continue;
    }

    $status = $entry['status'] ?? null;
    $duration = $entry['duration_ms'] ?? null;
    if (!is_int($status) || $status < 100 || $status > 599 ||
        (!is_int($duration) && !is_float($duration)) || !is_finite($duration) || $duration < 0) {
        continue;
    }
    $total++;
    $statusCounts[$status] = ($statusCounts[$status] ?? 0) + 1;
    $successful += (int) ($status >= 200 && $status < 400);
    $clientErrors += (int) ($status >= 400 && $status < 500);
    $serverErrors += (int) ($status >= 500);
    $slow += (int) (($entry['slow'] ?? false) === true);
    $durationTotal += $duration;

    // Keep only the five longest requests, even when reading a large log.
    $slowest[] = [
        'request_id' => $entry['request_id'] ?? null,
        'method' => $entry['method'] ?? null,
        'route' => $entry['route'] ?? null,
        'status' => $status,
        'duration_ms' => $duration,
    ];
    usort($slowest, fn(array $a, array $b): int => $b['duration_ms'] <=> $a['duration_ms']);
    if (count($slowest) > 5) {
        array_pop($slowest);
    }
}
fclose($log);
ksort($statusCounts);

echo json_encode([
    'total_requests' => $total,
    'successful_requests' => $successful,
    'failed_requests' => $clientErrors + $serverErrors,
    'client_errors' => $clientErrors,
    'server_errors' => $serverErrors,
    'database_connection_failures' => $dbFailures,
    'slow_requests' => $slow,
    'average_duration_ms' => $total > 0 ? round($durationTotal / $total, 2) : null,
    'status_counts' => (object) $statusCounts,
    'slowest_requests' => $slowest,
], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR) . "\n";
