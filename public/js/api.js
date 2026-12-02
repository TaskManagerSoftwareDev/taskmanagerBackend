// Explicit front-controller URLs also work in an Apache subfolder without rewriting.
const base = new URL('index.php/api/', document.baseURI);
let csrfToken = '';

export function goToLogin(expired = false) {
    location.replace(new URL(expired ? 'login.html?expired=1' : 'login.html', document.baseURI));
}

export async function api(path, method = 'GET', data) {
    const headers = { Accept: 'application/json' };
    const options = { method, headers, credentials: 'same-origin' };
    if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
    if (data !== undefined) {
        headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(data);
    }

    let response;
    try {
        response = await fetch(new URL(path, base), options);
    } catch {
        throw new Error('Could not reach the server. Check your connection and try again.');
    }
    if (response.status === 401 && document.body.dataset.view) goToLogin(true);
    if (response.status >= 500) throw new Error('The server is unavailable right now. Try again shortly.');

    let result;
    try {
        result = await response.json();
    } catch {
        throw new Error('The server returned an unexpected response. Try again.');
    }
    if (!response.ok) {
        let message = result.error || 'The request could not be completed.';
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
    if (result.csrf_token) csrfToken = result.csrf_token;
    return result;
}
