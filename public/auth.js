const API_BASE = '/api';
const USERS_API = '/api/users';

let refreshPromise = null;
const LAST_REFRESH_KEY = 'imtfpedia_last_refresh_at';

async function executeRefreshRequest() {
    try {
        const lastRefresh = Number(localStorage.getItem(LAST_REFRESH_KEY) || 0);
        if (Date.now() - lastRefresh < 5000) {
            return true;
        }
    } catch {
        // Ignore storage errors (e.g. private mode)
    }

    try {
        const res = await fetch(`${USERS_API}/refresh`, {
            method: 'POST',
            credentials: 'include',
        });
        if (res.ok) {
            try {
                localStorage.setItem(LAST_REFRESH_KEY, String(Date.now()));
            } catch {
                // Ignore storage errors
            }
        }
        return res.ok;
    } catch {
        return false;
    }
}

async function refreshSession() {
    if (!refreshPromise) {
        const runRefresh = async () => {
            if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
                return navigator.locks.request('imtfpedia_refresh_lock', executeRefreshRequest);
            }
            return executeRefreshRequest();
        };

        refreshPromise = runRefresh().finally(() => {
            refreshPromise = null;
        });
    }
    return refreshPromise;
}

// Pembungkus Fetch dengan Auto-Refresh & Single-Flight Lock
async function authFetch(endpoint, options = {}, { redirectOnFail = true } = {}) {
    const headers = { ...options.headers };
    if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }

    const config = {
        ...options,
        headers,
        credentials: 'include',
    };

    const url = endpoint.startsWith('/api') ? endpoint : `${API_BASE}${endpoint}`;
    let response = await fetch(url, config);

    if (response.status === 401) {
        const refreshed = await refreshSession();
        if (refreshed) {
            response = await fetch(url, config);
        } else if (redirectOnFail) {
            const currentPath = `${window.location.pathname}${window.location.search}`;
            window.location.href = `/login.html?redirect=${encodeURIComponent(currentPath)}`;
            throw new Error('Sesi berakhir, silakan login kembali.');
        }
    }

    return response;
}

async function getCurrentUser() {
    try {
        const res = await authFetch('/users/me', { method: 'GET' }, { redirectOnFail: false });
        if (!res.ok) return null;
        const data = await res.json();
        return data?.[0]?.payload || null;
    } catch {
        return null;
    }
}

async function handleRegister(email, username, password) {
    const res = await fetch(`${USERS_API}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email, username, password }),
    });

    const data = await res.json();
    const message = data?.[0]?.message || 'Terjadi kesalahan saat registrasi.';
    return {
        ok: res.ok,
        status: res.status,
        message,
    };
}

async function handleLogin(identifier, password) {
    const res = await fetch(`${USERS_API}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ identifier, password }),
    });

    const data = await res.json();
    const payload = data?.[0]?.payload || null;
    const message = data?.[0]?.message || 'Gagal login.';
    return {
        ok: res.ok,
        status: res.status,
        payload,
        message,
    };
}

async function handleLogout() {
    try {
        await fetch(`${USERS_API}/logout`, {
            method: 'POST',
            credentials: 'include',
        });
    } finally {
        window.location.href = '/landing.html';
    }
}

async function syncNavbarAuth() {
    const loginBtn = document.querySelector('.navbar .login-btn');
    if (!loginBtn) return null;

    const user = await getCurrentUser();
    if (!user) return null;

    loginBtn.href = '/dashboard.html';
    loginBtn.innerHTML = '';
    const userIcon = document.createElement('i');
    userIcon.className = 'bi bi-person-check-fill';
    const userText = document.createElement('span');
    userText.textContent = user.username;
    loginBtn.append(userIcon, userText);

    if (user.role === 'admin' && !document.querySelector('.navbar .admin-nav-btn')) {
        const adminLink = document.createElement('a');
        adminLink.href = '/admin.html';
        adminLink.className = 'admin-nav-btn';
        adminLink.innerHTML = '<i class="bi bi-shield-lock"></i><span>Admin</span>';
        loginBtn.parentElement.insertBefore(adminLink, loginBtn);
    }

    return user;
}
