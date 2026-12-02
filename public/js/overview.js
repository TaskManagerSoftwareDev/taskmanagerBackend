import { api } from './api.js';
import { fetchGoals, goalMeter } from './goals.js';
import { taskStatusButton } from './tasks.js';
import { badge, button, byId, empty, formatDate, loadSection, meter, node, pagination, readPage } from './ui.js';

export function connectOverview(currentView, createTask, createGoal, viewProgress) {
    const daily = byId('daily-results');
    const weekly = byId('weekly-results');
    const pager = pagination('progress', loadProgressGoals);

    function renderWeek(now) {
        // Work in local calendar days so the highlight agrees with the dashboard date.
        const monday = new Date(now);
        monday.setDate(now.getDate() - (now.getDay() + 6) % 7);
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const range = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
        byId('week-range').textContent = range.formatRange(monday, sunday);

        const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
        const fullDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'full' });
        const dayNumber = new Intl.DateTimeFormat(undefined, { day: 'numeric' });
        const days = [];
        for (let offset = 0; offset < 7; offset++) {
            const date = new Date(monday);
            date.setDate(monday.getDate() + offset);
            const item = node('li');
            item.append(node('span', fullDate.format(date), 'sr-only'));
            const visibleDate = node('span', undefined, 'week-day');
            visibleDate.setAttribute('aria-hidden', 'true');
            visibleDate.append(node('span', weekday.format(date)), node('strong', dayNumber.format(date)));
            if (date.getDay() === now.getDay()) item.setAttribute('aria-current', 'date');
            item.append(visibleDate);
            days.push(item);
        }
        byId('week-days').replaceChildren(...days);
        byId('today-label').textContent = fullDate.format(now);
    }

    function loadStats(target, dashboard) {
        return loadSection(target, 'statistics', () => api('dashboard?include=goal_counts'), stats => {
            const completion = stats.total_tasks
                ? Math.round(stats.completed_tasks / stats.total_tasks * 100) : 0;
            const values = [['Active goals', stats.active_goals], ['Completed goals', stats.completed_goals]];
            if (dashboard) values.unshift(['Total tasks', stats.total_tasks],
                ['Completed tasks', stats.completed_tasks], ['Incomplete tasks', stats.incomplete_tasks]);
            for (const [label, value] of values) {
                const card = node('div', undefined, 'stat-card');
                card.append(node('p', label, 'stat-label'), node('p', value, 'stat-value'));
                target.append(card);
            }
            const card = node('div', undefined, 'stat-card');
            card.append(node('p', 'Task completion', 'stat-label'), node('p', completion + '%', 'stat-value'),
                meter('Task completion', completion, stats.completed_tasks + ' of ' + stats.total_tasks + ' tasks'));
            target.append(card);
        });
    }

    function goalPreview(goal, detailed = false) {
        const block = node('article', undefined, 'preview');
        const heading = node('div', undefined, 'section-heading');
        heading.append(node('h3', goal.goal_name), badge(detailed ? goal.status : goal.frequency));
        block.append(heading, goalMeter(goal));
        if (detailed) {
            const control = button('View period', () => viewProgress(goal));
            control.setAttribute('aria-label', 'View period for ' + goal.goal_name);
            block.append(control);
        }
        return block;
    }

    function recentTasks() {
        const target = byId('recent-tasks');
        return loadSection(target, 'recent tasks', () => api('tasks?limit=4'), ({ tasks }) => {
            if (!tasks.length) {
                target.append(empty('Your recent tasks will appear here.', createTask, 'Create your first task'));
                return;
            }
            for (const task of tasks) {
                const block = node('article', undefined, 'preview');
                const heading = node('div', undefined, 'section-heading');
                heading.append(node('h3', task.title), badge(task.status));
                block.append(heading, node('p', (task.category_name || 'Uncategorized') + ' · ' +
                    formatDate(task.created_at), 'hint'), taskStatusButton(task, () => {
                    if (currentView() === 'dashboard') return refreshTasks();
                }));
                target.append(block);
            }
        });
    }

    function activeGoals() {
        const target = byId('dashboard-goals');
        return loadSection(target, 'active goals', () => fetchGoals({ limit: 4, status: 'Active' }), ({ goals }) => {
            if (goals.length) target.append(...goals.map(goal => goalPreview(goal)));
            else target.append(empty('Set a daily or weekly target to see your progress here.', createGoal, 'Create a goal'));
        });
    }

    function refreshTasks() {
        return Promise.all([loadStats(byId('dashboard-stats'), true), recentTasks()]);
    }

    function refreshGoals() {
        return Promise.all([loadStats(byId('dashboard-stats'), true), activeGoals()]);
    }

    function loadProgressGoals(page = 1) {
        pager.loading();
        const grid = byId('progress-goal-grid');
        grid.hidden = true;
        function render(target, frequency, result) {
            const goals = result.goals.filter(goal => goal.frequency === frequency);
            target.replaceChildren(...(goals.length ? goals.map(goal => goalPreview(goal, true))
                : [empty('No ' + frequency.toLowerCase() + ' goals on this page.')]));
        }

        // Both frequency groups use one paginated request and share its retry state.
        return loadSection(byId('progress-goal-state'), 'goal progress',
            () => readPage(page, number => fetchGoals({ page: number }), 'goals'), result => {
                render(daily, 'Daily', result);
                render(weekly, 'Weekly', result);
                grid.hidden = false;
                pager.update(result, result.goals.length);
            });
    }

    return {
        dashboard() {
            renderWeek(new Date());
            return Promise.all([refreshTasks(), activeGoals()]);
        },
        progress() { return Promise.all([loadStats(byId('progress-stats'), false), loadProgressGoals()]); },
        refreshTasks,
        refreshGoals
    };
}
