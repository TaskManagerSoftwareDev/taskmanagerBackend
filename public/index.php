<?php
$requestStartedAt = hrtime(true);
ini_set('display_errors', '0');
ini_set('log_errors', '1');
ini_set('zend.exception_ignore_args', '1');
error_reporting(E_ALL);
header('X-Content-Type-Options: nosniff');
header("Content-Security-Policy: default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");

// Apache may mount public/ under a subfolder. Remove only that folder from the route.
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '';
$basePath = '';
if (preg_match('#^(.*)/index\.php(?:/.*)?$#', $_SERVER['SCRIPT_NAME'] ?? '', $scriptMatch)) {
    $basePath = $scriptMatch[1];
}
if ($basePath !== '' && str_starts_with($path, $basePath . '/')) {
    $path = substr($path, strlen($basePath));
}
// Explicit index.php routes also work when Apache's mod_rewrite is unavailable.
if ($path === '/index.php' || str_starts_with($path, '/index.php/')) {
    $path = substr($path, strlen('/index.php')) ?: '/';
}
if ($path === '/' && in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Location: ' . ($basePath ?: '') . '/index.php/dashboard', true, 302);
    exit;
}

// Each page has its own URL. A shared template keeps the forms and navigation consistent.
$pageRoutes = ['/dashboard' => 'dashboard', '/tasks' => 'tasks', '/progress' => 'progress',
    '/create' => 'create', '/tasks/active' => 'active-tasks',
    '/tasks/completed' => 'completed-tasks', '/goals' => 'goals', '/goals/active' => 'active-goals',
    '/goals/completed' => 'completed-goals', '/app.html' => 'active-tasks'];
if (isset($pageRoutes[$path])) {
    if (!in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
        header('Allow: GET, HEAD');
        header('Content-Type: application/json; charset=utf-8');
        http_response_code(405);
        echo '{"error":"Method not allowed."}';
        exit;
    }
    $pageView = $pageRoutes[$path];
    $appBase = ($basePath ?: '') . '/';
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
        require __DIR__ . '/app.php';
    }
    exit;
}

// Serve only these public files through the development router. Private files stay inaccessible.
$publicFiles = ['/login.html' => 'text/html',
    '/register.html' => 'text/html', '/app.js' => 'text/javascript',
    '/styles.css' => 'text/css', '/favicon.svg' => 'image/svg+xml'];
foreach (['api', 'auth', 'ui', 'tasks', 'goals', 'overview'] as $module) {
    $publicFiles["/js/$module.js"] = 'text/javascript';
}
if (isset($publicFiles[$path]) && in_array($_SERVER['REQUEST_METHOD'], ['GET', 'HEAD'], true)) {
    header('Content-Type: ' . $publicFiles[$path] . '; charset=utf-8');
    $file = __DIR__ . $path;
    if ($publicFiles[$path] === 'text/html') {
        header('Cache-Control: no-store');
    } else {
        // Static files are public. Check their contents before reusing a browser copy.
        $hash = hash_file('sha256', $file);
        if ($hash !== false) {
            $etag = '"' . $hash . '"';
            header('Cache-Control: public, no-cache');
            header('ETag: ' . $etag);
            foreach (explode(',', $_SERVER['HTTP_IF_NONE_MATCH'] ?? '') as $tag) {
                $tag = trim($tag);
                if ($tag === '*' || $tag === $etag || $tag === 'W/' . $etag) {
                    http_response_code(304);
                    exit;
                }
            }
        } else {
            header('Cache-Control: no-store');
        }
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'HEAD') {
        readfile($file);
    }
    exit;
}
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

require dirname(__DIR__) . '/config/helpers.php';
if ($path !== '/api' && !str_starts_with($path, '/api/')) {
    respond(['error' => 'Route not found.'], 404);
}
require dirname(__DIR__) . '/config/RequestLog.php';
$method = $_SERVER['REQUEST_METHOD'];
$requestLog = new RequestLog($method, $requestStartedAt);
header('X-Request-ID: ' . $requestLog->id);
register_shutdown_function([$requestLog, 'complete']);

$pdo = null;
$failureEvent = 'request.unexpected_error';
try {
    // The table lists supported methods. Routes with numeric IDs are matched just below it.
    $routes = ['/api/register' => ['POST'], '/api/login' => ['POST'], '/api/logout' => ['POST'],
        '/api/me' => ['GET'], '/api/categories' => ['GET'], '/api/tasks' => ['GET', 'POST'],
        '/api/goals' => ['GET', 'POST'], '/api/dashboard' => ['GET']];
    $id = null;
    $route = $path;
    if (preg_match('#^/api/(tasks|goals)/([1-9][0-9]*)(/(status|progress))?$#D', $path, $matches)) {
        $route = '/api/' . $matches[1] . '/{id}' . ($matches[3] ?? '');
        $routes['/api/tasks/{id}'] = ['GET', 'PUT', 'DELETE'];
        $routes['/api/tasks/{id}/status'] = ['PATCH'];
        $routes['/api/goals/{id}'] = ['GET', 'PUT', 'DELETE'];
        $routes['/api/goals/{id}/progress'] = ['GET', 'POST'];
    }
    if (!isset($routes[$route])) {
        requestError('Route not found.', 404);
    }
    $requestLog->setRoute($route);
    if (isset($matches[2])) {
        $id = positiveInteger($matches[2], 'id');
    }
    if (!in_array($method, $routes[$route], true)) {
        header('Allow: ' . implode(', ', $routes[$route]));
        requestError('Method not allowed.', 405);
    }

    require dirname(__DIR__) . '/config/database.php';
    foreach (['User', 'Task', 'Category', 'Goal', 'GoalProgress'] as $model) {
        require dirname(__DIR__) . "/models/$model.php";
    }
    foreach (['AuthController', 'TaskController', 'GoalController'] as $controller) {
        require dirname(__DIR__) . "/controllers/$controller.php";
    }
    // HttpOnly keeps JavaScript from reading the cookie. Strict mode rejects invented session IDs.
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('task_manager_session');
    session_set_cookie_params(['path' => '/', 'httponly' => true, 'samesite' => 'Lax',
        'secure' => secureSessionCookie()]);
    if (!@session_start()) {
        throw new RuntimeException('Session storage failed.');
    }
    if (!isset($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = newCsrfToken();
    }

    // /me is public so a new client can obtain a token before login or registration.
    $publicRoute = in_array($route, ['/api/register', '/api/login', '/api/me'], true);
    $userId = $publicRoute ? null : authenticatedUserId();
    if ($method !== 'GET') {
        $submittedToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
        // The client must copy the token from /api/me into this header, including on login.
        if (!hash_equals($_SESSION['csrf_token'], $submittedToken)) {
            requestError('Invalid or missing CSRF token. Get a token from GET /api/me.', 403);
        }
    }
    $data = in_array($method, ['POST', 'PUT', 'PATCH'], true) && $route !== '/api/logout' ? readJson() : [];

    // These operations can finish even when PostgreSQL is unavailable.
    if ($route === '/api/logout') {
        respond(AuthController::logout());
    }
    if ($route === '/api/me' && !isset($_SESSION['user_id'])) {
        respond(['user' => null, 'csrf_token' => $_SESSION['csrf_token']]);
    }

    $failureEvent = 'database.connection_failed';
    $connectionStartedAt = hrtime(true);
    try {
        $pdo = connectDatabase();
    } finally {
        $requestLog->databaseConnectionFinished($connectionStartedAt);
    }
    $failureEvent = 'request.unexpected_error';
    $authController = new AuthController(new User($pdo));
    if (!$publicRoute && $authController->sessionUser() === null) {
        requestError('Login is required.', 401);
    }
    $categories = new Category($pdo);
    $tasks = new Task($pdo);
    $goals = new Goal($pdo);
    $taskController = new TaskController($tasks, $categories);
    $goalController = new GoalController($pdo, $goals, new GoalProgress($pdo));

    // Plain conditionals keep the router easy to follow without a routing library.
    if ($route === '/api/register') {
        respond($authController->register($data), 201);
    }
    if ($route === '/api/login') {
        respond($authController->login($data));
    }
    if ($route === '/api/me') {
        respond($authController->me());
    }
    if ($route === '/api/categories') {
        respond(['categories' => $categories->getCategories()]);
    }
    if ($route === '/api/dashboard') {
        allowedFields($_GET, ['include']);
        $include = isset($_GET['include']) && choiceField($_GET['include'], 'include', ['goal_counts']);
        respond($tasks->statistics($userId) + $goals->statistics($userId, $include));
    }
    if ($route === '/api/tasks') {
        respond($method === 'GET' ? $taskController->index($userId) : $taskController->create($userId, $data), $method === 'POST' ? 201 : 200);
    }
    if ($route === '/api/tasks/{id}') {
        if ($method === 'GET') {
            respond($taskController->show($id, $userId));
        }
        if ($method === 'PUT') {
            respond($taskController->update($id, $userId, $data));
        }
        respond($taskController->delete($id, $userId));
    }
    if ($route === '/api/tasks/{id}/status') {
        respond($taskController->status($id, $userId, $data));
    }
    if ($route === '/api/goals') {
        respond($method === 'GET' ? $goalController->index($userId) : $goalController->create($userId, $data), $method === 'POST' ? 201 : 200);
    }
    if ($route === '/api/goals/{id}') {
        if ($method === 'GET') {
            respond($goalController->show($id, $userId));
        }
        if ($method === 'PUT') {
            respond($goalController->update($id, $userId, $data));
        }
        respond($goalController->delete($id, $userId));
    }
    if ($method === 'GET') {
        respond($goalController->getProgress($id, $userId));
    }
    respond($goalController->recordProgress($id, $userId, $data), 201);
} catch (Throwable $exception) {
    // Roll back unfinished work before returning an error. Technical details stay in server logs.
    try {
        if ($pdo instanceof PDO && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
    } catch (Throwable $rollbackError) {
        $failureEvent = 'database.rollback_failed';
        $exception = $rollbackError;
    }
    if ($exception instanceof RequestError) {
        respond(['error' => $exception->getMessage()], $exception->getCode());
    }
    $requestLog->failure($failureEvent, $exception);
    respond(['error' => 'The server could not complete this request.', 'request_id' => $requestLog->id], 500);
}
