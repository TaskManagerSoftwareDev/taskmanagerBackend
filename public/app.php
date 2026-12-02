<?php
// The front controller supplies a validated view and the public directory's URL.
if (!isset($pageView, $appBase)) {
    header('Location: index.php/dashboard');
    exit;
}
?>
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <base href="<?= htmlspecialchars($appBase, ENT_QUOTES, 'UTF-8') ?>">
    <title>Taskiefy</title>
    <link rel="icon" href="favicon.svg" type="image/svg+xml">
    <link rel="stylesheet" href="styles.css">
    <link rel="modulepreload" href="js/api.js">
    <link rel="modulepreload" href="js/goals.js">
    <link rel="modulepreload" href="js/overview.js">
    <link rel="modulepreload" href="js/tasks.js">
    <link rel="modulepreload" href="js/ui.js">
    <script type="module" src="app.js"></script>
</head>
<body data-view="<?= htmlspecialchars($pageView, ENT_QUOTES, 'UTF-8') ?>">
<a class="skip-link" href="#content">Skip to content</a>
<div class="workspace">
    <aside class="sidebar">
        <div class="sidebar-heading">
            <a class="brand" href="index.php/dashboard" data-route><img class="brand-mark" src="favicon.svg" width="35" height="35" alt="">Taskiefy</a>
            <button id="menu-toggle" type="button" class="secondary menu-toggle" aria-expanded="false" aria-controls="sidebar-menu">Menu</button>
        </div>
        <div id="sidebar-menu" class="sidebar-menu">
            <nav aria-label="Main navigation">
                <a href="index.php/dashboard" data-route data-nav="dashboard"><span aria-hidden="true">⊞</span>Dashboard</a>
                <a href="index.php/tasks" data-route data-nav="tasks"><span aria-hidden="true">☑</span>My Tasks</a>
                <a href="index.php/goals" data-route data-nav="goals"><span aria-hidden="true">◎</span>Goals</a>
                <a href="index.php/progress" data-route data-nav="progress"><span aria-hidden="true">≋</span>Progress</a>
            </nav>
            <button id="logout" type="button" class="logout secondary" disabled>Log out</button>
        </div>
    </aside>

    <div class="workspace-main">
        <header class="topbar">
            <span id="page-title">Workspace</span>
            <div id="account" class="account" hidden><span id="account-name"></span><span id="avatar" class="avatar" aria-hidden="true"></span></div>
        </header>

        <main id="content" tabindex="-1">
            <p id="message" class="message" role="status" aria-atomic="true"></p>
            <p id="session-status" class="hint" role="status">Checking your session…</p>
            <button id="session-retry" type="button" class="secondary" hidden>Retry connection</button>

            <section data-panel="dashboard" hidden aria-labelledby="dashboard-heading">
                <div class="dashboard-layout">
                    <div class="dashboard-main">
                        <header class="welcome">
                            <div class="welcome-copy">
                                <p id="today-label" class="date-label"></p>
                                <h1 id="dashboard-heading" tabindex="-1">Welcome back, <span id="welcome-name"></span></h1>
                                <p>Make a plan for today and keep your goals moving.</p>
                                <button type="button" data-create="task">+ Create task</button>
                            </div>
                            <div class="welcome-art" aria-hidden="true">
                                <div class="art-orbit"></div>
                                <div class="art-note"><span>✓</span><i></i><i></i></div>
                                <div class="art-spark">✦</div>
                            </div>
                        </header>
                        <section aria-labelledby="summary-heading">
                            <h2 id="summary-heading">Overview</h2>
                            <div id="dashboard-stats" class="stats section-body"></div>
                        </section>
                        <section aria-labelledby="active-heading">
                            <header class="section-heading"><h2 id="active-heading">Active goals</h2><a href="index.php/goals" data-route>View all goals <span aria-hidden="true">→</span></a></header>
                            <div id="dashboard-goals" class="dashboard-goal-grid section-body"></div>
                        </section>
                    </div>
                    <div class="dashboard-rail">
                        <section class="week-card" aria-labelledby="week-heading">
                            <header class="section-heading"><h2 id="week-heading">This week</h2><p id="week-range"></p></header>
                            <ol id="week-days" aria-label="Monday through Sunday"></ol>
                        </section>
                        <section class="panel recent-card" aria-labelledby="recent-heading">
                            <header class="section-heading"><h2 id="recent-heading">Recent tasks</h2><a href="index.php/tasks" data-route>View all tasks <span aria-hidden="true">→</span></a></header>
                            <div id="recent-tasks" class="section-body"></div>
                        </section>
                    </div>
                </div>
            </section>

            <section data-panel="tasks" hidden aria-labelledby="tasks-heading">
                <header class="view-heading"><div><h1 id="tasks-heading" tabindex="-1">My Tasks</h1><p>Organize your work and track what’s done.</p></div><button type="button" data-create="task">+ Create task</button></header>
                <div class="panel">
                    <form id="task-filters" class="filters">
                        <div><label for="search">Search tasks</label><input type="search" id="search" maxlength="255" placeholder="Search by title"></div>
                        <div><label for="filter-category">Category</label><select id="filter-category"><option value="">All categories</option></select></div>
                        <div><label for="filter-status">Status</label><select id="filter-status"><option value="">All statuses</option><option>Incomplete</option><option>Completed</option></select></div>
                        <button id="filter-reset" type="button" class="secondary">Clear filters</button>
                    </form>
                    <p id="categories-status" class="hint" role="status"></p>
                    <p id="tasks-announcement" class="sr-only" role="status" aria-atomic="true"></p>
                    <div id="tasks-results" class="section-body">
                        <div class="table-scroll">
                            <table id="tasks-table" role="table" hidden>
                                <caption class="sr-only">Tasks matching the selected filters</caption>
                                <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Task</th><th scope="col" role="columnheader">Category</th><th scope="col" role="columnheader">Status</th><th scope="col" role="columnheader">Created</th><th scope="col" role="columnheader">Actions</th></tr></thead>
                                <tbody id="task-rows" role="rowgroup"></tbody>
                            </table>
                        </div>
                        <div id="tasks-state" class="list-state"></div>
                    </div>
                    <div id="tasks-pagination" class="pagination" hidden><button id="tasks-previous" type="button" class="secondary">Previous</button><span id="tasks-page" aria-live="polite"></span><button id="tasks-next" type="button" class="secondary">Next</button></div>
                </div>
            </section>

            <section data-panel="goals" hidden aria-labelledby="goals-heading">
                <header class="view-heading"><div><h1 id="goals-heading" tabindex="-1">Goals</h1><p>Set a daily or weekly target and track your progress.</p></div><button type="button" data-create="goal">+ Create goal</button></header>
                <div class="goal-filter"><label for="goal-filter">Status</label><select id="goal-filter"><option value="">All statuses</option><option>Active</option><option>Completed</option><option>Inactive</option></select></div>
                <div id="goals-results" class="goal-grid section-body"></div>
                <div id="goals-pagination" class="pagination" hidden><button id="goals-previous" type="button" class="secondary">Previous</button><span id="goals-page" aria-live="polite"></span><button id="goals-next" type="button" class="secondary">Next</button></div>
            </section>

            <section data-panel="progress" hidden aria-labelledby="progress-heading">
                <header class="view-heading"><div><h1 id="progress-heading" tabindex="-1">Progress</h1><p>Review task completion and your current goal periods.</p></div></header>
                <div id="progress-stats" class="stats section-body"></div>
                <div id="progress-goal-state"></div>
                <div id="progress-goal-grid" class="dashboard-grid" hidden>
                    <section class="panel" aria-labelledby="daily-heading"><h2 id="daily-heading">Daily goals</h2><div id="daily-results" class="section-body"></div></section>
                    <section class="panel" aria-labelledby="weekly-heading"><h2 id="weekly-heading">Weekly goals</h2><div id="weekly-results" class="section-body"></div></section>
                </div>
                <div id="progress-pagination" class="pagination" hidden><button id="progress-previous" type="button" class="secondary">Previous</button><span id="progress-page" aria-live="polite"></span><button id="progress-next" type="button" class="secondary">Next</button></div>
            </section>

            <section data-panel="create" hidden aria-labelledby="create-heading">
                <header class="view-heading"><div><h1 id="create-heading">Create</h1><p>Choose what you want to add to your workspace.</p></div></header>
                <div class="actions"><button type="button" data-create="task">Create task</button><button type="button" data-create="goal">Create goal</button></div>
            </section>
        </main>
    </div>
</div>

<dialog id="task-dialog" aria-labelledby="task-form-heading">
    <form id="task-form">
        <h2 id="task-form-heading"></h2>
        <p class="hint form-help">The title is required.</p>
        <p id="task-form-error" class="message error" role="alert"></p>
        <div class="form-grid">
            <div class="wide">
                <label for="task-title">Title</label>
                <input id="task-title" name="title" maxlength="255" required autofocus aria-describedby="task-title-error">
                <p id="task-title-error" class="field-error" role="alert"></p>
            </div>
            <div class="wide"><label for="task-description">Description <span class="hint">(optional)</span></label><textarea id="task-description" name="description" maxlength="20000" rows="4"></textarea></div>
            <div><label for="task-category">Category</label><select id="task-category" name="category_id"><option value="">Uncategorized</option></select></div>
            <div><label for="task-status">Status</label><select id="task-status" name="status"><option>Incomplete</option><option>Completed</option></select></div>
        </div>
        <p id="task-category-state" class="hint" role="status"></p>
        <div class="dialog-actions"><button type="button" class="secondary" data-close>Cancel</button><button id="task-save" type="submit">Save task</button></div>
    </form>
</dialog>

<dialog id="goal-dialog" aria-labelledby="goal-form-heading">
    <form id="goal-form">
        <h2 id="goal-form-heading"></h2>
        <p class="hint form-help">Goal name, target per period, and start date are required.</p>
        <p id="goal-form-error" class="message error" role="alert"></p>
        <div class="form-grid">
            <div class="wide">
                <label for="goal-name">Goal name</label>
                <input id="goal-name" name="goal_name" maxlength="100" required autofocus aria-describedby="goal-name-error">
                <p id="goal-name-error" class="field-error" role="alert"></p>
            </div>
            <div class="wide"><label for="goal-description">Description <span class="hint">(optional)</span></label><textarea id="goal-description" name="description" maxlength="20000" rows="3"></textarea></div>
            <div><label for="goal-target">Target per period</label><input id="goal-target" name="target_value" type="number" min="0.01" max="99999999.99" step="0.01" required></div>
            <div><label for="goal-frequency">Frequency</label><select id="goal-frequency" name="frequency"><option>Daily</option><option>Weekly</option></select></div>
            <div><label for="goal-start">Start date</label><input id="goal-start" name="start_date" type="date" max="9999-12-31" required></div>
            <div>
                <label for="goal-end">End date <span class="hint">(optional)</span></label>
                <input id="goal-end" name="end_date" type="date" max="9999-12-31" aria-describedby="goal-end-error">
                <p id="goal-end-error" class="field-error" role="alert"></p>
            </div>
            <div><label for="goal-status">Status</label><select id="goal-status" name="status"><option>Active</option><option>Completed</option><option>Inactive</option></select></div>
        </div>
        <div class="dialog-actions"><button type="button" class="secondary" data-close>Cancel</button><button id="goal-save" type="submit">Save goal</button></div>
    </form>
</dialog>

<dialog id="progress-dialog" aria-labelledby="progress-dialog-heading">
    <h2 id="progress-dialog-heading"></h2>
    <p id="progress-form-error" class="message error" role="alert"></p>
    <form id="progress-form">
        <p id="progress-required" class="hint form-help"></p>
        <div class="form-grid">
            <div><label for="progress-date">Date</label><input id="progress-date" name="completion_date" type="date" max="9999-12-31" required autofocus></div>
            <div id="progress-amount"><label for="progress-value">Amount to add</label><input id="progress-value" name="progress_value" type="number" min="0.01" max="99999999.99" step="0.01"></div>
        </div>
        <div class="actions">
            <button id="progress-view" type="button" class="secondary">View period</button>
            <button id="progress-save" type="submit">Record progress</button>
        </div>
    </form>
    <div id="progress-report" class="report section-body" aria-live="polite"></div>
    <div class="dialog-actions"><button type="button" class="secondary" data-close>Close</button></div>
</dialog>

<dialog id="confirm-dialog" aria-labelledby="confirm-heading" aria-describedby="confirm-description">
    <h2 id="confirm-heading"></h2>
    <p id="confirm-description"></p>
    <form method="dialog" class="dialog-actions">
        <button type="submit" value="cancel" class="secondary" autofocus>Cancel</button><button type="submit" value="delete" class="destructive">Delete</button>
    </form>
</dialog>
<noscript><p class="noscript">Enable JavaScript to use your workspace.</p></noscript>
</body>
</html>
