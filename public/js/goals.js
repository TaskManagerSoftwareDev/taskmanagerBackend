import { api } from './api.js';
import { badge, button, byId, confirmDelete, connectFieldErrors, empty, fieldError, formatDate, invalidate, loadSection, message,
    meter, node, pageSize, pagination, readPage, requiredText, run, today } from './ui.js';

export function fetchGoals({ date = today(), page = 1, limit = pageSize, status = '' } = {}) {
    const query = new URLSearchParams({ page, limit, progress_date: date });
    if (status) query.set('status', status);
    return api('goals?' + query);
}

export function goalMeter(goal) {
    const { total_progress, target_value, percentage } = goal.progress;
    return meter(goal.goal_name + ' progress', percentage,
        total_progress + ' / ' + target_value + ' · ' + percentage + '%');
}

export function connectGoals(currentView, refreshDashboard, navigate) {
    const form = byId('goal-form');
    const dialog = byId('goal-dialog');
    const save = byId('goal-save');
    const results = byId('goals-results');
    const filter = byId('goal-filter');
    const start = byId('goal-start');
    const end = byId('goal-end');
    const pager = pagination('goals', load);
    let editing = null;
    connectFieldErrors(form);
    start.addEventListener('input', () => {
        if (end.getAttribute('aria-invalid') === 'true') fieldError(end);
    });

    const progressDialog = byId('progress-dialog');
    const progressForm = byId('progress-form');
    const progressDate = byId('progress-date');
    const amount = byId('progress-value');
    const view = byId('progress-view');
    const record = byId('progress-save');
    const report = byId('progress-report');
    let selectedGoal;

    function open(goal = null) {
        editing = goal;
        form.reset();
        message('', true, 'goal-form-error');
        byId('goal-form-heading').textContent = goal ? 'Edit goal' : 'Create goal';
        save.textContent = goal ? 'Save changes' : 'Create goal';
        byId('goal-start').value = today();
        if (goal) {
            for (const field of ['goal_name', 'description', 'target_value', 'frequency', 'start_date', 'end_date', 'status']) {
                form.elements.namedItem(field).value = goal[field] ?? '';
            }
        }
        dialog.showModal();
    }

    function card(goal) {
        const card = node('article', undefined, 'panel goal-card');
        const heading = node('div', undefined, 'section-heading');
        heading.append(node('h2', goal.goal_name), badge(goal.status));
        card.append(heading);
        if (goal.description) card.append(node('p', goal.description, 'description'));
        card.append(node('p', goal.frequency + ' · ' + formatDate(goal.start_date) +
            (goal.end_date ? ' – ' + formatDate(goal.end_date) : ' · No end date'), 'hint'));

        const progress = node('div');
        progress.id = 'goal-meter-' + goal.goal_id;
        progress.append(goalMeter(goal));
        card.append(progress);

        const actions = node('div', undefined, 'actions row-actions');
        function addAction(label, action, style) {
            const control = button(label, action, style);
            control.setAttribute('aria-label', label + ' for ' + goal.goal_name);
            actions.append(control);
        }

        addAction('View progress', () => openProgress(goal, false));
        if (goal.status === 'Active' && goal.start_date <= today()) {
            addAction('Record progress', () => openProgress(goal, true));
        }
        addAction('Edit', () => open(goal));
        const nextStatus = goal.status === 'Completed' ? 'Active' : 'Completed';
        addAction(nextStatus === 'Active' ? 'Reopen' : 'Mark completed', control => run(control, async () => {
            const path = 'goals/' + goal.goal_id;
            const { goal: saved } = await api(path);
            const { goal_name, description, target_value, frequency, start_date, end_date } = saved;
            await api(path, 'PUT', { goal_name, description, target_value, frequency, start_date, end_date,
                status: nextStatus });
            message(nextStatus === 'Active' ? 'Goal reopened.' : 'Goal completed.');
            if (currentView() === 'goals') await load(pager.page);
        }, 'Updating…'));
        addAction('Delete', async control => {
            if (!(await confirmDelete('Delete goal?', '“' + goal.goal_name + '” and its progress entries will be permanently deleted.'))) return;
            run(control, async () => {
                await api('goals/' + goal.goal_id, 'DELETE');
                message('Goal deleted.');
                if (currentView() === 'goals') await load(pager.page);
            }, 'Deleting…');
        }, 'danger');
        card.append(actions);
        return card;
    }

    function load(page = 1) {
        pager.loading();
        const status = filter.value;
        return loadSection(results, 'goals',
            () => readPage(page, number => fetchGoals({ page: number, status }), 'goals'), result => {
                if (result.goals.length) results.append(...result.goals.map(card));
                else if (status) {
                    results.append(empty('No goals match this status.', () => {
                        filter.value = '';
                        load();
                    }, 'Clear filter'));
                } else results.append(empty('You haven’t created any goals yet.', () => open(), 'Create your first goal'));
                pager.update(result, result.goals.length);
            });
    }

    filter.addEventListener('change', () => load());
    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!requiredText(byId('goal-name'), 'Enter a goal name.')) return;
        if (end.value && end.value < start.value) {
            fieldError(end, 'Choose an end date on or after the start date.');
            return;
        }
        run(save, async () => {
            const data = Object.fromEntries(new FormData(form));
            data.goal_name = data.goal_name.trim();
            data.end_date ||= null;
            // The server accepts decimal strings without exponent notation.
            data.target_value = Number(data.target_value).toFixed(2);
            const id = editing?.goal_id;
            await api(id ? 'goals/' + id : 'goals', id ? 'PUT' : 'POST', data);
            dialog.close();
            message(id ? 'Goal updated.' : 'Goal created.');
            if (currentView() === 'goals') await load(id ? pager.page : 1);
            if (currentView() === 'dashboard') await refreshDashboard();
            if (currentView() === 'create') await navigate('goals');
        }, 'Saving…', 'goal-form-error');
    });

    function openProgress(goal, recording) {
        selectedGoal = goal;
        progressForm.reset();
        message('', true, 'progress-form-error');
        byId('progress-dialog-heading').textContent = (recording ? 'Record progress for ' : 'Progress for ') + goal.goal_name;
        byId('progress-amount').hidden = record.hidden = !recording;
        byId('progress-required').textContent = recording ? 'A date and amount are required.' : 'A date is required.';
        amount.required = recording;
        view.hidden = recording;
        progressDate.min = recording ? goal.start_date : '0001-01-01';
        const current = today();
        progressDate.max = recording && goal.end_date && goal.end_date < current
            ? goal.end_date : (recording ? current : '9999-12-31');
        progressDate.value = recording ? progressDate.max : current;
        report.replaceChildren();
        progressDialog.showModal();
        if (!recording) loadReport();
    }

    function loadReport(updateCard = false) {
        const goal = selectedGoal;
        const date = progressDate.value;
        return loadSection(report, 'progress', () => api('goals/' + goal.goal_id + '/progress?' +
            new URLSearchParams({ date })), result => {
            const current = today();
            if (updateCard && current >= result.period_start && current <= result.period_end) {
                byId('goal-meter-' + goal.goal_id)?.replaceChildren(goalMeter({ ...goal, progress: result }));
            }
            const dates = formatDate(result.period_start) + (result.period_start === result.period_end
                ? '' : ' – ' + formatDate(result.period_end));
            report.append(node('h3', dates), goalMeter({ ...goal, progress: result }));
            if (!result.entries.length) report.append(node('p', 'No progress entries in this period.', 'hint'));
            else {
                const entries = node('ul', undefined, 'entries');
                for (const entry of result.entries) {
                    entries.append(node('li', formatDate(entry.completion_date) + ' · +' + entry.progress_value));
                }
                report.append(entries);
            }
        });
    }

    view.addEventListener('click', () => {
        if (!report.hasAttribute('aria-busy') && progressDate.reportValidity()) loadReport();
    });
    progressDate.addEventListener('change', () => {
        invalidate(report);
        report.replaceChildren();
        if (!view.hidden && progressDate.value && progressDate.validity.valid) loadReport();
    });
    progressDialog.addEventListener('close', () => invalidate(report));

    progressForm.addEventListener('submit', event => {
        event.preventDefault();
        if (record.hidden) return;
        run(record, async () => {
            const date = progressDate.value;
            const value = Number(amount.value).toFixed(2);
            progressDate.disabled = amount.disabled = true;
            try {
                await api('goals/' + selectedGoal.goal_id + '/progress', 'POST', {
                    progress_value: value, completion_date: date
                });
                amount.value = '';
                message('Progress recorded.', false, 'progress-form-error');
                await loadReport(true);
                // If the report refresh failed, the next view load still reads the saved progress.
                if (report.querySelector('.empty')) await load(pager.page);
            } finally {
                progressDate.disabled = amount.disabled = false;
            }
        }, 'Recording…', 'progress-form-error');
    });

    return {
        open,
        viewProgress(goal) { openProgress(goal, false); },
        enter(status) {
            filter.value = status;
            return load();
        }
    };
}
