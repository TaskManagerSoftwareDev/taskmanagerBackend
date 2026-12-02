<?php

final class RequestLog
{
    private const SLOW_MS = 500;
    private const PREFIX = '{"app":"taskiefy",';

    public readonly string $id;
    private string $method;
    private string $route = 'unmatched';
    private ?float $dbConnectMs = null;

    public function __construct(string $method, private readonly int $startedAt)
    {
        $this->id = bin2hex(random_bytes(16));
        $this->method = in_array($method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'], true)
            ? $method : 'OTHER';
    }

    // The router passes only a route that matched its table, with any IDs replaced by {id}.
    public function setRoute(string $route): void
    {
        $this->route = $route;
    }

    public function databaseConnectionFinished(int $startedAt): void
    {
        $this->dbConnectMs = self::elapsedMs($startedAt);
    }

    public function failure(string $event, Throwable $exception): void
    {
        $code = (string) $exception->getCode();
        $this->write($event, 'ERROR', 500, [
            'exception_type' => get_class($exception),
            'exception_code' => preg_match('/^[A-Z0-9]{1,10}$/D', $code) ? $code : null,
            'file' => basename($exception->getFile()),
            'line' => $exception->getLine(),
        ]);
    }

    public function complete(): void
    {
        $status = http_response_code() ?: 500;
        $duration = self::elapsedMs($this->startedAt);
        $slow = $duration >= self::SLOW_MS;
        $level = $status >= 500 ? 'ERROR' : ($status >= 400 || $slow ? 'WARNING' : 'INFO');

        $outcome = match (true) {
            $status >= 500 => 'failed',
            $status === 401 && $this->route === '/api/login' => 'authentication_failed',
            $status === 401 => 'authentication_required',
            $status === 403 => 'forbidden',
            $status === 404 => 'not_found',
            $status >= 400 => 'rejected',
            default => 'succeeded',
        };
        $operation = match ($this->method . ' ' . $this->route) {
            'POST /api/register' => 'auth.register',
            'POST /api/login' => 'auth.login',
            'POST /api/logout' => 'auth.logout',
            'POST /api/tasks' => 'task.create',
            'PUT /api/tasks/{id}' => 'task.update',
            'PATCH /api/tasks/{id}/status' => 'task.status',
            'DELETE /api/tasks/{id}' => 'task.delete',
            'POST /api/goals' => 'goal.create',
            'PUT /api/goals/{id}' => 'goal.update',
            'DELETE /api/goals/{id}' => 'goal.delete',
            'POST /api/goals/{id}/progress' => 'goal.record_progress',
            default => 'api.request',
        };
        $this->write('request.completed', $level, $status, [
            'operation' => $operation, 'outcome' => $outcome, 'slow' => $slow,
        ], $duration);
    }

    // PHP can prefix its error log messages with its own timestamp or server metadata.
    public static function parseLine(string $line): ?array
    {
        $start = strpos($line, self::PREFIX);
        if ($start === false) {
            return null;
        }
        $entry = json_decode(substr($line, $start), true);
        return is_array($entry) ? $entry : null;
    }

    private static function elapsedMs(int $startedAt): float
    {
        return round((hrtime(true) - $startedAt) / 1_000_000, 2);
    }

    private function write(string $event, string $level, int $status, array $metadata, ?float $duration = null): void
    {
        $entry = [
            'app' => 'taskiefy',
            'timestamp' => gmdate('Y-m-d\TH:i:s\Z'),
            'level' => $level,
            'event' => $event,
            'request_id' => $this->id,
            'method' => $this->method,
            'route' => $this->route,
            'status' => $status,
            'duration_ms' => $duration ?? self::elapsedMs($this->startedAt),
        ];
        if ($this->dbConnectMs !== null) {
            $entry['db_connect_ms'] = $this->dbConnectMs;
        }

        // A logging destination failure must not replace the API response.
        $json = json_encode($entry + $metadata, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
        if ($json !== false) {
            @error_log($json);
        }
    }
}
