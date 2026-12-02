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

async function tabTo(page, selector) {
    await page.locator(selector).first().waitFor();
    for (let step = 0; step < 75; step++) {
        if (await page.evaluate(s => document.activeElement.matches(s), selector)) return;
        await page.keyboard.press('Tab');
    }
    throw new Error('Could not reach ' + selector + ' with Tab.');
}

async function keyAction(page, selector) {
    await tabTo(page, selector);
    await page.keyboard.press('Enter');
}

async function keyboardJourney(browser) {
    const context = await browser.newContext({ baseURL: base, timezoneId: timezone, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const email = 'taskiefy-qa-' + randomUUID() + '@example.test';
    fixtureEmails.add(email);
    async function enter(selector, text) {
        await tabTo(page, selector);
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.insertText(text);
    }

    try {
        await page.goto('/register.html');
        await enter('#username', fixtureName);
        await enter('#email', email);
        await enter('#password', fixturePassword);
        await enter('#confirm-password', 'Temporary mismatch');
        await keyAction(page, '.auth-submit:enabled');
        await visible(page, 'The passwords must match.');
        const invalid = page.locator('#confirm-password');
        assert.equal(await invalid.getAttribute('aria-invalid'), 'true');
        assert.equal(await invalid.getAttribute('aria-describedby'), 'confirm-password-error');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'confirm-password');
        await enter('#confirm-password', fixturePassword);
        assert.equal(await invalid.getAttribute('aria-invalid'), null);
        await keyAction(page, '.auth-submit:enabled');
        await page.waitForURL('**/login.html?registered=1');

        await enter('#email', email);
        await enter('#password', fixturePassword);
        await keyAction(page, '#password-toggle');
        assert.equal(await page.locator('#password').getAttribute('type'), 'text');
        await page.keyboard.press('Space');
        assert.equal(await page.locator('#password').getAttribute('type'), 'password');
        await keyAction(page, '.auth-submit:enabled');
        await heading(page, 'Welcome back, ' + fixtureName).waitFor();

        await tabTo(page, '.skip-link');
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'content');
        const create = '[data-panel=dashboard] [data-create=task]';
        await keyAction(page, create);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'task-title');
        await page.keyboard.press('Escape');
        await page.locator('#task-dialog').waitFor({ state: 'hidden' });
        assert.ok(await page.evaluate(s => document.activeElement.matches(s), create));
        await keyAction(page, create);
        await enter('#task-title', 'Keyboard draft');
        await keyAction(page, '#task-save:enabled');
        await page.locator('#task-dialog').waitFor({ state: 'hidden' });

        await keyAction(page, '[data-nav=tasks]');
        await keyAction(page, '[aria-label="Edit task Keyboard draft"]');
        await enter('#task-title', 'Keyboard task');
        await keyAction(page, '#task-save:enabled');
        await visible(page.locator('#task-rows'), 'Keyboard task');
        await page.waitForFunction(() => document.activeElement.id === 'tasks-heading');
        await keyAction(page, '[aria-label="Complete task Keyboard task"]');
        await visible(page.locator('#task-rows'), 'Completed');
        await enter('#search', 'Missing keyboard task');
        await page.waitForFunction(() => document.getElementById('tasks-announcement').textContent === 'No matching tasks.');
        await enter('#search', 'Keyboard task');
        await tabTo(page, '#filter-status');
        await page.keyboard.press('c');
        await page.waitForFunction(() => document.getElementById('filter-status').value === 'Completed');
        await page.waitForFunction(() => document.getElementById('tasks-announcement').textContent === '1 task shown on page 1.');

        await keyAction(page, '[data-nav=goals]');
        await keyAction(page, '[data-panel=goals] [data-create=goal]');
        await enter('#goal-name', 'Keyboard goal');
        await enter('#goal-target', '4');
        await keyAction(page, '#goal-save:enabled');
        await heading(page, 'Keyboard goal').waitFor();
        await keyAction(page, '[aria-label="Record progress for Keyboard goal"]');
        await enter('#progress-value', '1');
        await keyAction(page, '#progress-save:enabled');
        await visible(page.locator('#progress-dialog'), 'Progress recorded.');
        await page.locator('#progress-save:enabled').waitFor();
        await page.keyboard.press('Escape');
        await page.locator('#progress-dialog').waitFor({ state: 'hidden' });
        assert.ok(await page.evaluate(() => document.activeElement.matches('[aria-label="Record progress for Keyboard goal"]')));
        await keyAction(page, '[data-nav=progress]');
        await visible(page.locator('#daily-results'), '1 / 4 · 25%');
        assert.deepEqual(await page.evaluate(() => ({
            reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
            animations: document.getAnimations().length,
        })), { reduced: true, animations: 0 });
        await keyAction(page, '#logout:enabled');
        await page.waitForURL('**/login.html');
    } finally {
        await context.close();
    }
}

async function responsiveJourney(browser) {
    const { context, page } = await newAccount(browser);
    const guest = await browser.newContext({ baseURL: base });
    const publicPage = await guest.newPage();
    async function checkLayout(tab, width, label) {
        const size = await tab.evaluate(() => ({
            document: document.documentElement.scrollWidth, viewport: innerWidth,
            buttons: [...document.querySelectorAll('button:not(:disabled)')].filter(button => button.getClientRects().length)
                .every(button => button.getBoundingClientRect().height >= 24 && button.getBoundingClientRect().width >= 24),
        }));
        assert.equal(size.viewport, width);
        assert.ok(size.document <= width, label + ' overflow at ' + width + 'px');
        assert.ok(size.buttons, label + ' has a button smaller than 24 CSS px');
    }
    async function checkDialog(opener, id, width, height) {
        await button(page, opener).click();
        const dialog = page.locator('#' + id);
        const box = await dialog.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height,
            id + ' does not fit at ' + width + ' × ' + height);
        assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), id + ' has horizontal overflow.');
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
    }
    try {
        await createTask(page, 'Responsive ' + 'task'.repeat(35));
        await navigate(page, 'Goals');
        const goal = await createGoal(page, 'Responsive goal', 'Daily', 4);
        await recordProgress(page, goal, 1);

        for (const [width, height] of [[320, 900], [375, 900], [390, 900], [768, 900],
            [1024, 900], [1440, 900], [844, 390]]) {
            await publicPage.setViewportSize({ width, height });
            await page.setViewportSize({ width, height });
            for (const path of ['/login.html', '/register.html']) {
                await publicPage.goto(path);
                await publicPage.locator('.auth-submit:enabled').waitFor();
                await checkLayout(publicPage, width, path);
            }
            for (const [path, selector] of [['dashboard', '#dashboard-stats .stat-card'],
                ['tasks', '#task-rows tr'], ['goals', '#goals-results article'], ['progress', '#daily-results article']]) {
                await page.goto('/index.php/' + path);
                await page.locator(selector).first().waitFor();
                await checkLayout(page, width, path);
            }
            if (width <= 850) {
                await keyAction(page, '#menu-toggle');
                assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'), 'true');
                await tabTo(page, '[data-nav=tasks]');
                await page.keyboard.press('Escape');
                assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'), 'false');
                assert.equal(await page.evaluate(() => document.activeElement.id), 'menu-toggle');
            }
            await page.goto('/index.php/tasks');
            await checkDialog('+ Create task', 'task-dialog', width, height);
            await page.goto('/index.php/goals');
            await checkDialog('+ Create goal', 'goal-dialog', width, height);
            await checkDialog('Record progress for Responsive goal', 'progress-dialog', width, height);
            console.log('PASS Responsive pages and three dialogs at ' + width + ' × ' + height);
        }
        await page.setViewportSize({ width: 768, height: 900 });
        for (const [path, selector] of [['dashboard', '#dashboard-stats .stat-card'], ['goals', '#goals-results article'],
            ['progress', '#daily-results article'], ['tasks', '#task-rows tr']]) {
            await page.goto('/index.php/' + path);
            await page.locator(selector).first().waitFor();
            await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
            assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize), '32px');
            await checkLayout(page, 768, path + ' at 200% text size');
        }
        await checkDialog('+ Create task', 'task-dialog', 768, 900);
        await keyAction(page, '#menu-toggle');
        await keyAction(page, '[data-nav=goals]');
        await checkDialog('+ Create goal', 'goal-dialog', 768, 900);
        await checkDialog('Record progress for Responsive goal', 'progress-dialog', 768, 900);
        await publicPage.setViewportSize({ width: 768, height: 900 });
        for (const path of ['/login.html', '/register.html']) {
            await publicPage.goto(path);
            await publicPage.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
            await checkLayout(publicPage, 768, path + ' at 200% text size');
        }
        console.log('PASS 200% text resize at 768 CSS px');
    } finally {
        await guest.close();
        await context.close();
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
            ['E · Keyboard-only accessibility', keyboardJourney],
            ['F · Responsive accessibility', responsiveJourney],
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
