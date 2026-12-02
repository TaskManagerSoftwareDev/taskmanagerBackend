// Explicit front-controller URLs also work in an Apache subfolder without rewriting.
const base = new URL('index.php/api/', document.baseURI);
const timeoutMs = 15_000;
const invalidResponse = 'The server returned an unexpected response. Try again.';
let csrfToken = '';

export function goToLogin(expired = false) {
    location.replace(new URL(expired ? 'login.html?expired=1' : 'login.html', document.baseURI));
}

async function fetchJson(path, method, data) {
    const headers = { Accept: 'application/json' };
    const controller = new AbortController();
    const options = { method, headers, credentials: 'same-origin', signal: controller.signal };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    if (data !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(data);
    }

    let response;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        response = await fetch(new URL(path, base), options);
        if (response.status === 401 && document.body.dataset.view) goToLogin(true);
        if (response.status >= 500) return { response, result: null };
        if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('Content-Type') || '')) {
            throw new Error(invalidResponse);
        }
        const result = await response.json();
        if (!isObject(result)) throw new Error(invalidResponse);
        return { response, result };
    } catch {
        if (controller.signal.aborted) {
            throw new Error(method === 'GET'
                ? 'The request timed out. Try again.'
                : 'The request timed out. Check whether the change was saved before trying again.');
        }
        throw new Error(response ? invalidResponse : 'Could not reach the server. Check your connection and try again.');
    } finally {
        clearTimeout(timer);
    }
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasId = (value, key) => isObject(value) && Number.isInteger(value[key]) && value[key] > 0;
const records = (items, key) => Array.isArray(items) && items.every(item => hasId(item, key));
const hasToken = result => typeof result.csrf_token === 'string' && /^[a-f0-9]{64}$/.test(result.csrf_token);

// A successful status alone cannot confirm a write or provide data for a view.
function expectedResponse(path, method, result) {
    const [resource, id, action] = path.split('?')[0].split('/');
    if (method === 'DELETE' || resource === 'logout') return typeof result.message === 'string';
    if (resource === 'me' || resource === 'login' || resource === 'register') {
        const user = result.user;
        const validUser = hasId(user, 'user_id') && typeof user.username === 'string';
        if (resource === 'register') return validUser;
        return hasToken(result) && (validUser || (resource === 'me' && user === null));
    }
    if (resource === 'categories') return records(result.categories, 'category_id');
    if (resource === 'dashboard') {
        const keys = ['total_tasks', 'completed_tasks', 'incomplete_tasks', 'active_goals'];
        if (new URLSearchParams(path.split('?')[1]).get('include') === 'goal_counts') keys.push('completed_goals');
        return keys.every(key => Number.isInteger(result[key]) && result[key] >= 0);
    }
    if (action === 'progress') {
        if (method === 'POST') return hasId(result.progress, 'progress_id');
        return records(result.entries, 'progress_id') && typeof result.period_start === 'string' &&
            typeof result.period_end === 'string' && ['total_progress', 'target_value', 'percentage']
                .every(key => Number.isFinite(result[key]));
    }
    const name = resource === 'tasks' ? 'task' : 'goal';
    if (!id && method === 'GET') {
        return records(result[resource], name + '_id') && Number.isInteger(result.page) && Number.isInteger(result.limit);
    }
    return hasId(result[name], name + '_id');
}

export async function api(path, method = 'GET', data) {
    const { response, result } = await fetchJson(path, method, data);
    if (response.status >= 500) throw new Error('The server is unavailable right now. Try again shortly.');
    if (!response.ok) {
        let message = typeof result.error === 'string' ? result.error : 'The request could not be completed.';
        if (response.status === 403) {
            // A tab can keep an old token when another tab logs in or out.
            // Refresh session state without automatically repeating a write.
            if (method !== 'GET') {
                const session = await api('me');
                if (!session.user && document.body.dataset.view) goToLogin(true);
                message = 'Your session changed. Please try again.';
            } else {
                message = 'You do not have permission to do that.';
            }
        }
        throw new Error(message);
    }
    if (!expectedResponse(path, method, result)) throw new Error(invalidResponse);
    if (hasToken(result)) csrfToken = result.csrf_token;
    return result;
}
