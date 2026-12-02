import { api } from './api.js';
import { byId, connectFieldErrors, fieldError, message, requiredText, run } from './ui.js';

const registering = document.body.dataset.page === 'register';
const form = byId('auth-form');
const submit = form.querySelector('button[type="submit"]');
const password = byId('password');
let sessionReady = false;
connectFieldErrors(form);
password.addEventListener('input', () => {
    const confirmation = byId('confirm-password');
    if (confirmation?.getAttribute('aria-invalid') === 'true') fieldError(confirmation);
});

byId('password-toggle')?.addEventListener('click', event => {
    const showing = password.type === 'password';
    password.type = showing ? 'text' : 'password';
    event.currentTarget.textContent = showing ? 'Hide password' : 'Show password';
});

const notices = new URLSearchParams(location.search);
if (notices.has('registered')) message('Account created. Log in to get started.');
if (notices.has('expired')) message('Your session ended. Log in to continue.', true);

async function checkSession() {
    const { user } = await api('me');
    if (user) {
        location.replace('index.php/dashboard');
        return false;
    }
    sessionReady = true;
    return true;
}

form.addEventListener('submit', event => {
    event.preventDefault();
    if (registering && !requiredText(byId('username'), 'Enter a username.')) return;
    const bytes = new TextEncoder().encode(password.value).length;
    if (bytes > 72 || (registering && bytes < 8) || password.value.includes('\0')) {
        fieldError(password, 'Use a password of ' + (registering ? '8–72' : '1–72') + ' bytes with no null characters.');
        return;
    }
    if (registering && /^[\s\p{Z}]+$/u.test(password.value)) {
        fieldError(password, 'Password cannot consist only of whitespace.');
        return;
    }
    if (registering && byId('confirm-password').value !== password.value) {
        fieldError(byId('confirm-password'), 'The passwords must match.');
        return;
    }

    run(submit, async () => {
        if (!sessionReady && !(await checkSession())) return;
        const data = { email: byId('email').value.trim(), password: password.value };
        if (registering) data.username = byId('username').value.trim();
        await api(registering ? 'register' : 'login', 'POST', data);
        location.replace(registering ? 'login.html?registered=1' : 'index.php/dashboard');
        // Keep the submit button locked while the new document loads.
        submit.disabled = true;
        form.inert = true;
    }, registering ? 'Creating account…' : 'Logging in…');
});

const label = submit.textContent;
submit.textContent = 'Connecting…';
try {
    if (await checkSession()) submit.disabled = false;
} catch (error) {
    message(error.message, true);
    submit.disabled = false;
} finally {
    submit.textContent = label;
}
