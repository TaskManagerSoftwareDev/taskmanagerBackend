// Optional end-to-end suite. See README for installing Playwright outside the app.
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync } = require('node:fs');
const { createServer } = require('node:net');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { chromium } = require('playwright');

const root = resolve(__dirname, '..');
const timezone = 'America/New_York';
const env = { ...process.env, DB_NAME: 'task_manager_test', SESSION_SECURE: '0', APP_TIMEZONE: timezone };
const fixtureName = 'Taskiefy QA';
const fixturePassword = 'Local-QA-fixture-21!';
const fixtureEmails = new Set();
let base;

function availablePort() {
    return new Promise((resolve, reject) => {
        const socket = createServer();
        socket.on('error', reject);
        socket.listen(0, '127.0.0.1', () => {
            const port = socket.address().port;
            socket.close(error => error ? reject(error) : resolve(port));
        });
    });
}

function fixtureDatabase(code, args = []) {
    const guard = "require 'config/database.php'; $pdo = connectDatabase(); "
        + "if ($pdo->query('SELECT current_database()')->fetchColumn() !== 'task_manager_test') exit(1); ";
    const result = spawnSync('php', ['-r', guard + code, ...args], { cwd: root, env, stdio: 'ignore' });
    assert.equal(result.status, 0, 'PHP fixture setup or cleanup failed. Check the task_manager_test database.');
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const heading = (scope, name) => scope.getByRole('heading', { name, exact: true });
const input = (scope, name) => scope.getByLabel(name, { exact: true });
const visible = (scope, text) => scope.getByText(text, { exact: true }).filter({ visible: true }).waitFor();

async function navigate(page, name) {
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name, exact: true }).click();
    if (name !== 'Dashboard') await heading(page, name).waitFor();
}

async function submit(page, scope, path, label, status, readBody = false) {
    const [result] = await Promise.all([
        page.waitForResponse(reply => new URL(reply.url()).pathname.endsWith('/api/' + path) &&
            ['POST', 'PUT', 'PATCH'].includes(reply.request().method())).then(response => {
            assert.equal(response.status(), status, 'Unexpected HTTP status for ' + path);
            // Login, registration, and logout navigate immediately. Their status is sufficient.
            if (readBody) return response.json();
        }),
        button(scope, label).click(),
    ]);
    return result;
}

async function newAccount(browser) {
    const context = await browser.newContext({ baseURL: base, timezoneId: timezone });
    const page = await context.newPage();
    const email = 'taskiefy-qa-' + randomUUID() + '@example.test';
    fixtureEmails.add(email);
    page.setDefaultTimeout(8000);
    await page.goto('/register.html');
    await input(page, 'Username').fill(fixtureName);
    await input(page, 'Email').fill(email);
    await input(page, 'Password').fill(fixturePassword);
    await input(page, 'Confirm password').fill(fixturePassword);
    await submit(page, page, 'register', 'Create account', 201);
    await page.waitForURL('**/login.html?registered=1');
    await input(page, 'Email').fill(email);
    await input(page, 'Password').fill(fixturePassword);
    await submit(page, page, 'login', 'Log in', 200);
    await heading(page, 'Welcome back, ' + fixtureName).waitFor();
    return { context, page };
}

async function createTask(page, title) {
    await button(page, '+ Create task').click();
    const dialog = page.getByRole('dialog');
    await input(dialog, 'Title').fill(title);
    const { task } = await submit(page, dialog, 'tasks', 'Create task', 201, true);
    await dialog.waitFor({ state: 'hidden' });
    return task;
}

async function createGoal(page, name, frequency, target) {
    await button(page, '+ Create goal').click();
    const dialog = page.getByRole('dialog');
    await input(dialog, 'Goal name').fill(name);
    await input(dialog, 'Frequency').selectOption(frequency);
    await input(dialog, 'Target per period').fill(String(target));
    const { goal } = await submit(page, dialog, 'goals', 'Create goal', 201, true);
    await heading(page, name).waitFor();
    return goal;
}

async function recordProgress(page, goal, amount) {
    await button(page, 'Record progress for ' + goal.goal_name).click();
    const dialog = page.getByRole('dialog');
    await input(dialog, 'Amount to add').fill(String(amount));
    const { progress } = await submit(page, dialog, 'goals/' + goal.goal_id + '/progress', 'Record progress', 201, true);
    assert.equal(Number(progress.progress_value), amount);
    await visible(dialog, 'Progress recorded.');
    await dialog.locator('#progress-save:enabled').waitFor();
    await button(dialog, 'Close').click();
    await dialog.waitFor({ state: 'hidden' });
    return progress.completion_date;
}

async function newUserJourney(browser) {
    const { context, page } = await newAccount(browser);
    try {
        const task = await createTask(page, 'QA draft task');
        await navigate(page, 'My Tasks');
        await button(page, 'Edit task QA draft task').click();
        const dialog = page.getByRole('dialog');
        assert.equal(await input(dialog, 'Title').inputValue(), 'QA draft task');
        await input(dialog, 'Title').fill('QA finished task');
        await submit(page, dialog, 'tasks/' + task.task_id, 'Save changes', 200);
        await submit(page, page, 'tasks/' + task.task_id + '/status', 'Complete task QA finished task', 200);
        await navigate(page, 'Dashboard');
        const summary = page.locator('#dashboard-stats');
        await visible(summary, '100%');
        const stats = await context.request.get('/index.php/api/dashboard');
        assert.equal(stats.status(), 200);
        const counts = await stats.json();
        assert.deepEqual([counts.total_tasks, counts.completed_tasks, counts.incomplete_tasks], [1, 1, 0]);
        await submit(page, page, 'logout', 'Log out', 200);
        await page.waitForURL('**/login.html');
        assert.equal((await context.request.get('/index.php/api/tasks')).status(), 401);
    } finally {
        await context.close();
    }
}

async function goalJourney(browser) {
    const { context, page } = await newAccount(browser);
    try {
        await navigate(page, 'Goals');
        const daily = await createGoal(page, 'QA daily goal', 'Daily', 4);
        const dailyDate = await recordProgress(page, daily, 1);
        const weekly = await createGoal(page, 'QA weekly goal', 'Weekly', 5);
        const weeklyDate = await recordProgress(page, weekly, 4);
        await navigate(page, 'Progress');
        for (const [goal, date, amount, target, percent, selector] of [
            [daily, dailyDate, 1, 4, 25, '#daily-results'],
            [weekly, weeklyDate, 4, 5, 80, '#weekly-results'],
        ]) {
            const group = page.locator(selector);
            await heading(group, goal.goal_name).waitFor();
            await visible(group, amount + ' / ' + target + ' · ' + percent + '%');
            const response = await context.request.get('/index.php/api/goals/' + goal.goal_id + '/progress?date=' + date);
            assert.equal(response.status(), 200);
            const report = await response.json();
            assert.deepEqual([report.total_progress, report.target_value, report.percentage], [amount, target, percent]);
        }
    } finally {
        await context.close();
    }
}

async function recoveryJourney(browser) {
    const { context, page } = await newAccount(browser);
    try {
        await navigate(page, 'My Tasks');
        await button(page, '+ Create task').click();
        const dialog = page.getByRole('dialog');
        await input(dialog, 'Title').fill('   ');
        await button(dialog, 'Create task').click();
        assert.equal(await dialog.isVisible(), true);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'task-title');
        // Use a controlled server rejection to check the visible form feedback and retry.
        await page.route('**/index.php/api/tasks', route => route.fulfill({
            status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'Please revise the task title.' }),
        }), { times: 1 });
        await input(dialog, 'Title').fill('QA recovery task');
        await submit(page, dialog, 'tasks', 'Create task', 422);
        await visible(dialog, 'Please revise the task title.');
        assert.equal(await input(dialog, 'Title').inputValue(), 'QA recovery task');
        assert.equal(await button(dialog, 'Create task').isEnabled(), true);
        await input(dialog, 'Title').fill('QA recovered task');
        await submit(page, dialog, 'tasks', 'Create task', 201);
        await visible(page.locator('#task-rows'), 'QA recovered task');
    } finally {
        await context.close();
    }
}

async function isolationJourney(browser) {
    const first = await newAccount(browser);
    const second = await newAccount(browser);
    try {
        for (const [account, label] of [[first, 'First'], [second, 'Second']]) {
            const { page } = account;
            account.task = await createTask(page, label + ' account task');
            await navigate(page, 'Goals');
            account.goal = await createGoal(page, label + ' account goal', 'Daily', 2);
        }
        for (const [own, other] of [[first, second], [second, first]]) {
            const { page, context } = own;
            const ownGoal = heading(page.locator('#goals-results'), own.goal.goal_name);
            await ownGoal.waitFor();
            assert.equal(await heading(page.locator('#goals-results'), other.goal.goal_name).count(), 0);
            await navigate(page, 'My Tasks');
            const list = page.locator('#task-rows');
            await visible(list, own.task.title);
            assert.equal(await list.getByText(other.task.title, { exact: true }).count(), 0);

            const session = await context.request.get('/index.php/api/me');
            assert.equal(session.status(), 200);
            const { csrf_token } = await session.json();
            const headers = { 'X-CSRF-Token': csrf_token };
            const subjects = [
                ['tasks/' + other.task.task_id, { title: 'Different QA task title' }],
                ['goals/' + other.goal.goal_id, {
                    goal_name: 'Different QA goal name', frequency: 'Daily', target_value: '2',
                    start_date: other.goal.start_date,
                }],
            ];
            for (const [path, data] of subjects) {
                const url = '/index.php/api/' + path;
                assert.equal((await context.request.get(url)).status(), 404);
                assert.equal((await context.request.put(url, { headers, data })).status(), 404);
            }
        }
        for (const { context, task, goal } of [first, second]) {
            const saved = await context.request.get('/index.php/api/tasks/' + task.task_id);
            assert.equal(saved.status(), 200);
            assert.equal((await saved.json()).task.title, task.title);
            const savedGoal = await context.request.get('/index.php/api/goals/' + goal.goal_id);
            assert.equal(savedGoal.status(), 200);
            assert.equal((await savedGoal.json()).goal.goal_name, goal.goal_name);
        }
    } finally {
        await Promise.all([first.context.close(), second.context.close()]);
    }
}

async function main() {
    fixtureDatabase("if (!$pdo->query(\"SELECT to_regclass('public.users')\")->fetchColumn()) exit(1);");
    const port = await availablePort();
    base = 'http://127.0.0.1:' + port;
    const sessionDir = mkdtempSync(join(tmpdir(), 'taskiefy-qa-'));
    const server = spawn('php', ['-d', 'session.save_path=' + sessionDir, '-S', '127.0.0.1:' + port,
        '-t', 'public', 'public/router.php'], { cwd: root, env, stdio: 'ignore' });
    let startupError;
    server.on('error', error => { startupError = error; });
    let browser;
    try {
        for (let attempt = 0; ; attempt++) {
            if (startupError || server.exitCode !== null || attempt >= 50) throw new Error('The test web server could not start.');
            const response = await fetch(base + '/login.html').catch(() => null);
            if (response?.ok) break;
            await delay(100);
        }
        const channel = process.env.TASKIEFY_BROWSER_CHANNEL;
        browser = await chromium.launch(channel ? { channel } : {});
        let passed = 0;
        let failed = 0;
        for (const [name, run] of [
            ['A · New user', newUserJourney],
            ['B · Goal tracking', goalJourney],
            ['C · Error recovery', recoveryJourney],
            ['D · User isolation', isolationJourney],
        ]) {
            try {
                await run(browser);
                console.log('PASS ' + name);
                passed++;
            } catch (error) {
                console.error('FAIL ' + name + ' · ' + error.message);
                failed++;
            }
        }
        console.log('Browser journeys: ' + passed + ' passed, ' + failed + ' failed.');
        if (failed) process.exitCode = 1;
    } finally {
        try {
            await browser?.close();
        } finally {
            server.kill();
            rmSync(sessionDir, { recursive: true, force: true });
            if (fixtureEmails.size) {
                fixtureDatabase("$delete = $pdo->prepare(\"DELETE FROM users WHERE email = :email AND username = :name\"); "
                    + "foreach (array_slice($argv, 2) as $email) $delete->execute(['email' => $email, 'name' => $argv[1]]);",
                    [fixtureName, ...fixtureEmails]);
            }
        }
    }
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
