export const byId = id => document.getElementById(id);

// All dynamic labels and descriptions go through textContent.
export function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
}

export function message(text = '', error = false, id = 'message') {
    const element = byId(id);
    element.textContent = text;
    element.classList.toggle('error', error);
}

export async function run(button, action, pending, errorId = 'message') {
    if (button.disabled) return;
    const focused = document.activeElement;
    const shouldRestoreFocus = focused === button || button.form?.contains(focused);
    const label = button.textContent;
    button.disabled = true;
    if (pending) button.textContent = pending;
    message('', false, errorId);
    try {
        await action();
    } catch (error) {
        message(error.message, true, errorId);
    } finally {
        button.disabled = false;
        button.textContent = label;
        if (shouldRestoreFocus) restoreLostFocus(focused);
    }
}

// Native dialogs restore their opener. Recover only if disabling or replacing a control lost focus.
function restoreLostFocus(preferred) {
    if (document.activeElement !== document.body) return;
    const target = preferred?.getClientRects().length && !preferred.disabled
        ? preferred
        : document.querySelector('[data-panel]:not([hidden]) h1[tabindex]');
    target?.focus();
}

export function button(label, action, className = 'secondary') {
    const control = node('button', label, className);
    control.type = 'button';
    control.addEventListener('click', () => action(control));
    return control;
}

export function badge(status) {
    const done = status === 'Completed' ? ' done' : '';
    const active = status === 'Active' ? ' active' : '';
    return node('span', status, 'badge' + done + active);
}

export function empty(text, action, label) {
    const block = node('div', undefined, 'empty');
    block.append(node('p', text));
    if (action) block.append(button(label, action));
    return block;
}

export function today() {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
        .map(part => String(part).padStart(2, '0')).join('-');
}

export function formatDate(value) {
    if (!value) return '—';
    // PostgreSQL returns calendar dates and timezone-free timestamps. Keep their calendar day.
    const date = new Date(value.slice(0, 10) + 'T00:00:00');
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(date);
}

export function meter(label, percentage, detail) {
    const block = node('div', undefined, 'meter');
    const bar = node('progress');
    bar.max = 100;
    bar.value = Math.min(100, percentage);
    bar.setAttribute('aria-label', label);
    block.append(node('p', detail, 'meter-label'), bar);
    return block;
}

const currentLoads = new WeakMap();

export function invalidate(container) {
    currentLoads.delete(container);
    container.removeAttribute('aria-busy');
}

// Each section owns its loading state and retry. A newer load makes older results irrelevant.
export async function loadSection(container, label, request, render, state = container) {
    const load = {};
    currentLoads.set(container, load);
    container.setAttribute('aria-busy', 'true');
    const loading = node('p', 'Loading ' + label + '…', 'loading');
    loading.setAttribute('role', 'status');
    state.replaceChildren(loading);
    try {
        const result = await request();
        if (currentLoads.get(container) !== load) return;
        state.replaceChildren();
        render(result);
    } catch (error) {
        if (currentLoads.get(container) !== load) return;
        const failure = empty(error.message, control => {
            const shouldRestoreFocus = document.activeElement === control;
            loadSection(container, label, request, render, state).then(() => {
                if (shouldRestoreFocus) restoreLostFocus(state.querySelector('button'));
            });
        }, 'Retry');
        failure.firstElementChild.setAttribute('role', 'alert');
        state.replaceChildren(failure);
    } finally {
        if (currentLoads.get(container) === load) container.removeAttribute('aria-busy');
    }
}

export const pageSize = 10;

export async function readPage(page, fetchPage, key) {
    const result = await fetchPage(page);
    if (page > 1 && result[key].length === 0) {
        const previous = await fetchPage(page - 1);
        return { ...previous, lastPage: true };
    }
    return result;
}

export function pagination(kind, load) {
    const controls = byId(kind + '-pagination');
    const previous = byId(kind + '-previous');
    const next = byId(kind + '-next');
    const label = byId(kind + '-page');
    let page = 1;

    async function changePage(control, number) {
        const shouldRestoreFocus = document.activeElement === control;
        await load(number);
        if (shouldRestoreFocus) restoreLostFocus(control.disabled
            ? controls.querySelector('button:not(:disabled)')
            : control);
    }
    previous.addEventListener('click', () => changePage(previous, page - 1));
    next.addEventListener('click', () => changePage(next, page + 1));

    return {
        get page() { return page; },
        loading() { previous.disabled = next.disabled = true; },
        update(result, count) {
            page = result.page;
            label.textContent = 'Page ' + page;
            controls.hidden = page === 1 && count === 0;
            previous.disabled = page === 1;
            const hasMore = result.has_more ?? (count === pageSize);
            next.disabled = !hasMore || result.lastPage === true;
        }
    };
}

export function connectDialogs() {
    for (const dialog of document.querySelectorAll('dialog')) {
        dialog.querySelector('[data-close]')?.addEventListener('click', () => {
            if (!dialog.querySelector('button[type="submit"]:disabled')) dialog.close();
        });
        dialog.addEventListener('cancel', event => {
            if (dialog.querySelector('button[type="submit"]:disabled')) event.preventDefault();
        });
    }
}

export function confirmDelete(label, description) {
    const dialog = byId('confirm-dialog');
    byId('confirm-heading').textContent = label;
    byId('confirm-description').textContent = description;
    dialog.returnValue = '';
    dialog.showModal();
    return new Promise(resolve => {
        dialog.addEventListener('close', () => resolve(dialog.returnValue === 'delete'), { once: true });
    });
}

export function requiredText(input, error) {
    if (input.value.trim()) return true;
    fieldError(input, error);
    return false;
}

export function fieldError(input, error = '') {
    byId(input.id + '-error').textContent = error;
    if (error) {
        input.setAttribute('aria-invalid', 'true');
        input.focus();
    } else {
        input.removeAttribute('aria-invalid');
    }
}

export function connectFieldErrors(form) {
    form.addEventListener('input', ({ target }) => {
        if (target.getAttribute('aria-invalid') === 'true') fieldError(target);
    });
    form.addEventListener('reset', () => {
        for (const input of form.querySelectorAll('[aria-invalid="true"]')) fieldError(input);
    });
}
