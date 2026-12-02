import { api, goToLogin } from './js/api.js';
import { connectGoals } from './js/goals.js';
import { connectOverview } from './js/overview.js';
import { connectTasks } from './js/tasks.js';
import { byId, connectDialogs, message, run } from './js/ui.js';

// Keep earlier links working and translate their status segments into preset filters.
const routes = {
    dashboard: { path: 'dashboard', panel: 'dashboard', title: 'Dashboard' },
    tasks: { path: 'tasks', panel: 'tasks', title: 'My Tasks' },
    'active-tasks': { path: 'tasks/active', panel: 'tasks', title: 'My Tasks', status: 'Incomplete' },
    'completed-tasks': { path: 'tasks/completed', panel: 'tasks', title: 'My Tasks', status: 'Completed' },
    goals: { path: 'goals', panel: 'goals', title: 'Goals' },
    'active-goals': { path: 'goals/active', panel: 'goals', title: 'Goals', status: 'Active' },
    'completed-goals': { path: 'goals/completed', panel: 'goals', title: 'Goals', status: 'Completed' },
    progress: { path: 'progress', panel: 'progress', title: 'Progress' },
    create: { path: 'create', panel: 'create', title: 'Create' }
};
let route = document.body.dataset.view;
let ready = false;

const currentView = () => routes[route].panel;
const tasks = connectTasks(currentView, () => overview.refreshTasks(), navigate);
const goals = connectGoals(currentView, () => overview.refreshGoals(), navigate);
const overview = connectOverview(currentView, () => tasks.open(), () => goals.open(), goals.viewProgress);
const menu = byId('menu-toggle');

function setMenu(open) {
    menu.setAttribute('aria-expanded', String(open));
}

menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') === 'false'));
byId('sidebar-menu').addEventListener('keydown', event => {
    if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
        setMenu(false);
        menu.focus();
    }
});

connectDialogs();
for (const control of document.querySelectorAll('[data-create]')) {
    control.addEventListener('click', () => (control.dataset.create === 'task' ? tasks : goals).open());
}
document.querySelector('.skip-link').addEventListener('click', event => {
    event.preventDefault();
    byId('content').focus();
});

function renderView(focus = false) {
    const { title, panel, status = '' } = routes[route];
    byId('page-title').textContent = title;
    document.title = title + ' | Taskiefy';
    for (const section of document.querySelectorAll('[data-panel]')) {
        section.hidden = !ready || section.dataset.panel !== panel;
    }
    for (const link of document.querySelectorAll('[data-nav]')) {
        if (link.dataset.nav === panel) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
    if (!ready) return;
    if (focus) focusView();
    if (panel === 'tasks') return tasks.enter(status);
    if (panel === 'goals') return goals.enter(status);
    if (panel === 'dashboard') return overview.dashboard();
    if (panel === 'progress') return overview.progress();
}

function focusView() {
    byId('content').focus({ preventScroll: true });
    window.scrollTo(0, 0);
}

function navigate(next, url, fromHistory = false) {
    if (!fromHistory && next !== route) {
        history.pushState({ view: next }, '', url || new URL('index.php/' + routes[next].path, document.baseURI));
    }
    setMenu(false);
    if (next === route) {
        if (ready) focusView();
        return;
    }
    if (url || fromHistory) message();
    route = next;
    return renderView(true);
}

for (const link of document.querySelectorAll('[data-route]')) {
    link.addEventListener('click', event => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const next = link.dataset.nav || Object.keys(routes).find(key => link.href ===
            new URL('index.php/' + routes[key].path, document.baseURI).href);
        navigate(next, link.href);
    });
}

history.replaceState({ view: route }, '');
window.addEventListener('popstate', event => {
    if (routes[event.state?.view]) navigate(event.state.view, undefined, true);
});
window.addEventListener('pageshow', event => {
    if (event.persisted) {
        ready = false;
        byId('account').hidden = true;
        byId('logout').disabled = true;
        renderView();
        start();
    }
});

const logout = byId('logout');
logout.addEventListener('click', () => run(logout, async () => {
    await api('logout', 'POST');
    ready = false;
    byId('account').hidden = true;
    renderView();
    goToLogin();
}, 'Logging out…'));

const retry = byId('session-retry');
retry.addEventListener('click', start);
async function start() {
    const status = byId('session-status');
    status.hidden = false;
    status.textContent = 'Checking your session…';
    retry.hidden = true;
    try {
        const { user } = await api('me');
        if (!user) {
            goToLogin();
            return;
        }
        const name = user.username;
        byId('account-name').textContent = name;
        byId('avatar').textContent = name.trim().split(/\s+/u).slice(0, 2)
            .map(word => [...word][0]).join('').toLocaleUpperCase();
        byId('welcome-name').textContent = name;
        byId('account').hidden = false;
        logout.disabled = false;
        status.hidden = true;
        ready = true;
        renderView();
    } catch (error) {
        status.textContent = error.message;
        retry.hidden = false;
    }
}

renderView();
start();
