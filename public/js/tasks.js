import { api } from './api.js';
import { badge, button, byId, confirmDelete, connectFieldErrors, empty, formatDate, invalidate, loadSection,
    message, node, pageSize, pagination, readPage, requiredText, run } from './ui.js';

export function connectTasks(currentView, refreshDashboard, navigate) {
    const form = byId('task-form');
    const dialog = byId('task-dialog');
    const save = byId('task-save');
    const table = byId('tasks-table');
    const results = byId('tasks-results');
    const announcement = byId('tasks-announcement');
    const filterForm = byId('task-filters');
    const pager = pagination('tasks', load);
    let categoryRequest;
    let editing = null;
    let searchTimer;
    connectFieldErrors(form);

    function categories() {
        if (categoryRequest) return categoryRequest;
        categoryRequest = api('categories').then(({ categories }) => {
            for (const id of ['task-category', 'filter-category']) {
                const select = byId(id);
                for (const category of categories) {
                    const value = String(category.category_id);
                    const existing = [...select.options].find(option => option.value === value);
                    if (existing) existing.textContent = category.category_name;
                    else select.add(new Option(category.category_name, value));
                }
            }
        }).catch(error => {
            categoryRequest = undefined;
            throw error;
        });
        return categoryRequest;
    }

    async function prepareCategories(status, select) {
        select.disabled = true;
        status.textContent = 'Loading categories…';
        try {
            await categories();
            status.replaceChildren();
            select.disabled = false;
        } catch (error) {
            status.replaceChildren(document.createTextNode(error.message + ' '),
                button('Retry categories', () => prepareCategories(status, select)));
            // Existing category values remain available for editing even when lookup fails.
            select.disabled = false;
        }
    }

    function row(task) {
        const row = node('tr');
        const title = node('td', undefined, 'task-title-cell');
        title.append(node('strong', task.title));
        if (task.description) title.append(node('p', task.description, 'description'));
        row.append(title);

        for (const [label, value] of [['Category', task.category_name || 'Uncategorized'],
            ['Status', badge(task.status)], ['Created', formatDate(task.created_at)]]) {
            const cell = node('td');
            const hint = node('span', label, 'mobile-label');
            hint.setAttribute('aria-hidden', 'true');
            cell.append(hint, value);
            row.append(cell);
        }
        const actions = node('td');
        const group = node('div', undefined, 'actions row-actions');
        const statusAction = taskStatusButton(task, () => currentView() === 'tasks' && load(pager.page));
        const edit = button('Edit', () => open(task));
        const remove = button('Delete', async control => {
            if (!(await confirmDelete('Delete task?', '“' + task.title + '” will be permanently deleted.'))) return;
            run(control, async () => {
                await api('tasks/' + task.task_id, 'DELETE');
                message('Task deleted.');
                if (currentView() === 'tasks') await load(pager.page);
            }, 'Deleting…');
        }, 'danger');
        edit.setAttribute('aria-label', 'Edit task ' + task.title);
        remove.setAttribute('aria-label', 'Delete task ' + task.title);
        group.append(statusAction, edit, remove);
        actions.append(group);
        row.append(actions);
        row.setAttribute('role', 'row');
        for (const cell of row.cells) cell.setAttribute('role', 'cell');
        return row;
    }

    function load(page = 1) {
        clearTimeout(searchTimer);
        announcement.textContent = 'Loading tasks…';
        pager.loading();
        table.hidden = true;
        const query = new URLSearchParams({ limit: pageSize });
        for (const [key, id] of [['search', 'search'], ['category_id', 'filter-category'], ['status', 'filter-status']]) {
            const value = byId(id).value.trim();
            if (value) query.set(key, value);
        }
        return loadSection(results, 'tasks', () => readPage(page, number => {
            query.set('page', number);
            return api('tasks?' + query);
        }, 'tasks'), result => {
            const rows = result.tasks.map(row);
            byId('task-rows').replaceChildren(...rows);
            table.hidden = !rows.length;
            if (!rows.length) {
                const filtered = [...query.keys()].some(key => ['search', 'status', 'category_id'].includes(key));
                announcement.textContent = filtered ? 'No matching tasks.' : 'No tasks yet.';
                byId('tasks-state').append(filtered
                    ? empty('No tasks match these filters.', clearFilters, 'Clear filters')
                    : empty('You haven’t created any tasks yet.', () => open(), 'Create your first task'));
            } else announcement.textContent = rows.length + (rows.length === 1 ? ' task' : ' tasks') +
                ' shown on page ' + result.page + '.';
            pager.update(result, rows.length);
        }, byId('tasks-state'));
    }

    function clearFilters() {
        filterForm.reset();
        load();
    }

    byId('search').addEventListener('input', () => {
        // Invalidate immediately, even while the next request is waiting for the debounce.
        invalidate(results);
        pager.loading();
        table.hidden = true;
        byId('tasks-state').replaceChildren(node('p', 'Searching…', 'loading'));
        if (announcement.textContent !== 'Searching tasks…') announcement.textContent = 'Searching tasks…';
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
            if (currentView() === 'tasks') load();
        }, 300);
    });
    byId('filter-category').addEventListener('change', () => load());
    byId('filter-status').addEventListener('change', () => load());
    byId('filter-reset').addEventListener('click', clearFilters);
    filterForm.addEventListener('submit', event => {
        event.preventDefault();
        load();
    });

    function open(task = null) {
        editing = task;
        form.reset();
        message('', true, 'task-form-error');
        const category = byId('task-category');
        if (task) {
            byId('task-title').value = task.title;
            byId('task-description').value = task.description ?? '';
            const categoryId = String(task.category_id ?? '');
            if (![...category.options].some(option => option.value === categoryId)) {
                category.add(new Option(task.category_name || 'Current category', categoryId));
            }
            category.value = categoryId;
            byId('task-status').value = task.status;
        }
        byId('task-form-heading').textContent = task ? 'Edit task' : 'Create task';
        save.textContent = task ? 'Save changes' : 'Create task';
        dialog.showModal();
        prepareCategories(byId('task-category-state'), category);
    }

    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!requiredText(byId('task-title'), 'Enter a task title.')) return;
        run(save, async () => {
            const data = Object.fromEntries(new FormData(form));
            data.title = data.title.trim();
            // The category selector can still be loading when the user saves.
            data.category_id = Number(byId('task-category').value) || null;
            const id = editing?.task_id;
            await api(id ? 'tasks/' + id : 'tasks', id ? 'PUT' : 'POST', data);
            dialog.close();
            message(id ? 'Task updated.' : 'Task created.');
            if (currentView() === 'tasks') await load(id ? pager.page : 1);
            if (currentView() === 'dashboard') await refreshDashboard();
            if (currentView() === 'create') await navigate('tasks');
        }, 'Saving…', 'task-form-error');
    });

    return {
        open,
        enter(status) {
            filterForm.reset();
            byId('filter-status').value = status;
            prepareCategories(byId('categories-status'), byId('filter-category'));
            return load();
        }
    };
}

export function taskStatusButton(task, refresh) {
    const status = task.status === 'Completed' ? 'Incomplete' : 'Completed';
    const label = status === 'Completed' ? 'Complete' : 'Mark incomplete';
    const control = button(label, control => run(control, async () => {
        await api('tasks/' + task.task_id + '/status', 'PATCH', { status });
        message(status === 'Completed' ? 'Task completed.' : 'Task marked incomplete.');
        await refresh();
    }, 'Updating…'));
    control.setAttribute('aria-label', label + ' task ' + task.title);
    return control;
}
