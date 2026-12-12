const algorithm = { name: 'RSA-OAEP', hash: 'SHA-256' };

function database() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open('sechat-encryption', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('keys');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// A single read/write transaction makes the first saved value win across tabs.
async function storedKey(id, initialValue) {
    const db = await database();
    try {
        return await new Promise((resolve, reject) => {
            const transaction = db.transaction('keys', 'readwrite');
            const store = transaction.objectStore('keys');
            const request = store.get(id);
            let value;
            request.onsuccess = () => {
                value = request.result ?? initialValue;
                if (request.result === undefined && initialValue !== undefined) store.add(value, id);
            };
            transaction.oncomplete = () => resolve(value);
            transaction.onabort = () => reject(transaction.error);
        });
    } finally {
        db.close();
    }
}

export async function deviceIdentity(user) {
    if (!globalThis.crypto?.subtle) {
        throw new Error('Encrypted chat requires trusted HTTPS or localhost.');
    }
    const id = ['device', user];
    const saved = await storedKey(id);
    if (saved) return saved;
    const pair = await crypto.subtle.generateKey({
        ...algorithm, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1])
    }, false, ['wrapKey', 'unwrapKey']);
    const publicKey = encode(new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey)));
    return storedKey(id, { privateKey: pair.privateKey, publicKey });
}

export async function pinPeerKey(user, peer, publicKey) {
    const pinned = await storedKey(['peer', user, peer], publicKey);
    if (pinned !== publicKey) throw new Error(`The encryption key for ${peer} changed.`);
}

function encode(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
    return Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
}

export async function wrapConversationKey(key, publicKey) {
    const recipient = await crypto.subtle.importKey('spki', decode(publicKey), algorithm, false, ['wrapKey']);
    return encode(new Uint8Array(await crypto.subtle.wrapKey('raw', key, recipient, algorithm)));
}

export function unwrapConversationKey(value, privateKey) {
    return crypto.subtle.unwrapKey('raw', decode(value), privateKey, algorithm, 'AES-GCM', false, ['decrypt']);
}
