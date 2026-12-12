// Device keys use X25519 (elliptic-curve Diffie-Hellman) from the pure-JavaScript @noble libraries.
// Making a key takes milliseconds on a phone (an RSA key took minutes), and nothing here needs the
// browser's crypto.subtle, which only exists on https:// and localhost.
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const WRAP_INFO = new TextEncoder().encode('sechat conversation key wrap v1');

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
        if (typeof saved.privateKey !== 'string' || saved.privateKey.length !== 43 || saved.publicKey.length !== 43) {
            throw new Error('This account uses the previous encryption setup. Register a fresh test account.');
        }
        return saved;
    }
    const secretKey = randomBytes(KEY_BYTES);
    return storedKey(id, { privateKey: encode(secretKey), publicKey: encode(x25519.getPublicKey(secretKey)) });
}

export async function pinPeerKey(user, peer, publicKey) {
    const pinned = await storedKey(['peer', user, peer], publicKey);
    if (pinned !== publicKey) throw new Error(`The encryption key for ${peer} changed.`);
}

function encode(bytes) {
    return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url data');
    const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
    if (encode(bytes) !== value) throw new Error('Invalid base64url data');
    return bytes;
}

// The key that encrypts a conversation key comes from a Diffie-Hellman secret and is tied to both public keys.
function wrappingKey(sharedSecret, ephemeralPublic, recipientPublic) {
    const salt = new Uint8Array([...ephemeralPublic, ...recipientPublic]);
    return hkdf(sha256, sharedSecret, salt, WRAP_INFO, KEY_BYTES);
}

// Wrapped key = ephemeral public key (32) + nonce (12) + AES-GCM(conversation key) (32 + 16 tag) = 92 bytes, 123 base64url characters.
export async function wrapConversationKey(key, publicKey) {
    const recipientPublic = decode(publicKey);
    if (recipientPublic.length !== KEY_BYTES) throw new Error('Invalid public key');
    const ephemeralSecret = randomBytes(KEY_BYTES);
    const ephemeralPublic = x25519.getPublicKey(ephemeralSecret);
    const kek = wrappingKey(x25519.getSharedSecret(ephemeralSecret, recipientPublic), ephemeralPublic, recipientPublic);
    const nonce = randomBytes(NONCE_BYTES);
    const sealed = gcm(kek, nonce).encrypt(key);
    return encode(new Uint8Array([...ephemeralPublic, ...nonce, ...sealed]));
}

const opened = new Map(); // device private key -> (wrapped key -> conversation key)

export async function unwrapConversationKey(value, privateKey) {
    // Every message of a chat session carries the same wrapped key, so open each one only once per device key.
    let keys = opened.get(privateKey);
    if (!keys) opened.set(privateKey, keys = new Map());
    if (keys.has(value)) return keys.get(value);
    const bytes = decode(value);
    if (bytes.length !== KEY_BYTES + NONCE_BYTES + KEY_BYTES + 16) throw new Error('Invalid wrapped key');
    const secretKey = decode(privateKey);
    const ephemeralPublic = bytes.subarray(0, KEY_BYTES);
    const nonce = bytes.subarray(KEY_BYTES, KEY_BYTES + NONCE_BYTES);
    const ownPublic = x25519.getPublicKey(secretKey);
    const kek = wrappingKey(x25519.getSharedSecret(secretKey, ephemeralPublic), ephemeralPublic, ownPublic);
    const key = gcm(kek, nonce).decrypt(bytes.subarray(KEY_BYTES + NONCE_BYTES));
    keys.set(value, key);
    return key;
}
