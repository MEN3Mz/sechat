
async function request(path, options = {}) {
    const response = await fetch(path, options);
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.reason || data.error || 'Request failed');
    }

    return data;
}

function post(path, body) {
    return request(path, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
    });
}

export function getConfig() {
    return request('/config');
}

export function getUsers() {
    return request('/users');
}

export function getMetrics() {
    return request('/metrics');
}

export function login(user, password) {
    return post('/login', { user, password });
}

export function register(user, password, publicKey) {
    return post('/register', { user, password, publicKey });
}

export function publishPublicKey(token, publicKey) {
    return request('/keys', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ publicKey })
    });
}

export function getPublicKey(token, user) {
    return request(`/keys/${encodeURIComponent(user)}`, {
        headers: { Authorization: `Bearer ${token}` }
    });
}

export function getHistory(token) {
    return request('/history', {
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
}

export function sendMessage(user, token, to, id, body) {
    return post('/send', { user, token, to, id, body });
}

export function acknowledgeMessage(user, token, id) {
    return post('/ack', { user, token, id });
}
