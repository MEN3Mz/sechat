import { encrypt, decrypt } from './crypt.js';
import { wrapConversationKey, unwrapConversationKey } from './deviceKeys.js';

export async function createConversationKey(ownPublicKey, peerPublicKey) {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt']);
    const [senderKey, recipientKey] = await Promise.all([
        wrapConversationKey(key, ownPublicKey),
        wrapConversationKey(key, peerPublicKey)
    ]);
    return { key, senderKey, recipientKey };
}

export async function encryptMessage(text, { key, senderKey, recipientKey }) {
    const payload = await encrypt(text, key);
    const body = `v2.${senderKey}.${recipientKey}.${payload.slice(3)}`;
    if (body.length > 2000) throw new Error('Message is too long after encryption.');
    return body;
}

export async function decryptMessage(body, privateKey, outgoing) {
    const [version, senderKey, recipientKey, nonce, ciphertext, extra] = body.split('.');
    if (version !== 'v2' || !ciphertext || extra !== undefined) throw new Error('Invalid encrypted message');
    const key = await unwrapConversationKey(outgoing ? senderKey : recipientKey, privateKey);
    return decrypt(`v1.${nonce}.${ciphertext}`, key);
}
