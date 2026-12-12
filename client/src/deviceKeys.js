import forge from 'node-forge';

// Use Forge's JavaScript RSA implementation on both HTTP and HTTPS.
forge.options.usePureJavaScript = true;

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
    const id = ['device', user];
    const saved = await storedKey(id);
    if (saved) {
        if (typeof saved.privateKey !== 'string') {
            throw new Error('This account uses the previous encryption setup. Register a fresh test account.');
        }
        return saved;
    }
    const pair = await new Promise((resolve, reject) => {
        forge.pki.rsa.generateKeyPair({ bits: 2048, workers: 0 }, (err, keys) => {
            if (err) reject(err);
            else resolve(keys);
        });
    });
    const publicDer = forge.asn1.toDer(forge.pki.publicKeyToAsn1(pair.publicKey)).getBytes();
    return storedKey(id, { privateKey: forge.pki.privateKeyToPem(pair.privateKey), publicKey: encode(publicDer) });
}

export async function pinPeerKey(user, peer, publicKey) {
    const pinned = await storedKey(['peer', user, peer], publicKey);
    if (pinned !== publicKey) throw new Error(`The encryption key for ${peer} changed.`);
}

function encode(bytes) {
    return btoa(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
    return atob(value.replaceAll('-', '+').replaceAll('_', '/'));
}

function oaepOptions() {
    return { md: forge.md.sha256.create(), mgf1: { md: forge.md.sha256.create() } };
}

export async function wrapConversationKey(key, publicKey) {
    const recipient = forge.pki.publicKeyFromAsn1(forge.asn1.fromDer(decode(publicKey)));
    return encode(recipient.encrypt(String.fromCharCode(...key), 'RSA-OAEP', oaepOptions()));
}

export async function unwrapConversationKey(value, privateKey) {
    const recipient = forge.pki.privateKeyFromPem(privateKey);
    const raw = recipient.decrypt(decode(value), 'RSA-OAEP', oaepOptions());
    return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}
