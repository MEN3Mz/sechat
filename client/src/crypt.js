// AES-256-GCM message encryption from the @noble/ciphers library (pure JavaScript, so it also works
// on plain http:// pages where the browser's crypto.subtle is missing).
import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';

const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_BODY_LENGTH = 2000; // Matches the server's message body limit.
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function decode(value) {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('Invalid base64url data');
  const bytes = Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
  if (encode(bytes) !== value) throw new Error('Invalid base64url data');
  return bytes;
}

// Pre-shared-secret helpers, used by the load test baseline.
export function generateConversationSecret() {
  return encode(randomBytes(KEY_BYTES));
}

export async function makeKey(secret) {
  if (typeof secret !== 'string' || secret.length !== 43) {
    throw new Error('Expected a 32-byte conversation secret encoded as base64url');
  }
  const bytes = decode(secret);
  if (bytes.length !== KEY_BYTES) throw new Error(`Expected a ${KEY_BYTES}-byte key for AES-256-GCM`);
  return bytes;
}

export async function encrypt(text, key) {
  if (typeof text !== 'string') throw new TypeError('Expected message text');
  const plaintext = encoder.encode(text);
  const bodyLength = 4 + (NONCE_BYTES * 4 / 3) + Math.ceil((plaintext.length + TAG_BYTES) * 4 / 3);
  if (bodyLength > MAX_BODY_LENGTH) throw new Error('Message is too long after encryption');

  // Encrypt each new message with a fresh nonce, even when its text matches an earlier message.
  const iv = randomBytes(NONCE_BYTES);
  const ciphertext = gcm(key, iv).encrypt(plaintext); // ciphertext followed by the 16-byte tag
  return `v1.${encode(iv)}.${encode(ciphertext)}`;
}

export async function decrypt(body, key) {
  if (typeof body !== 'string' || body.length > MAX_BODY_LENGTH) throw new Error('Invalid encrypted body');
  const parts = body.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') throw new Error('Invalid encrypted body format');
  const iv = decode(parts[1]);
  const ciphertext = decode(parts[2]);
  if (iv.length !== NONCE_BYTES || ciphertext.length < TAG_BYTES) throw new Error('Invalid encrypted body');

  // AES-GCM rejects a modified payload or a key that cannot authenticate it.
  return decoder.decode(gcm(key, iv).decrypt(ciphertext));
}
