import { getPublicKey } from './api.js';
import { pinPeerKey } from './deviceKeys.js';
import { createConversationKey, decryptMessage, encryptMessage } from './encryptedMessages.js';

import {
    createWebSocketTransport,
    createSSETransport
} from './transports.js';

const RETRY_MS = 3000;
const RECONNECT_MS = 2000;

export class ChatClient {

    // 1. Initialize the chat client
    constructor(user, token = null, protocol = 'ws', identity) {
        this.user = user;
        this.token = token;
        this.protocol = protocol;

        this.transport = null;
        this.status = 'disconnected';

        this.messages = [];
        this.outbox = new Map();
        
        this.seen = new Set();
        this.listeners = new Set();

        this.reconnectTimer = null;
        this.retryTimer = null;
        this.running = false;
        this.generation = 0;
        this.error = null;
        this.identity = identity;
        this.conversationKeys = new Map();
        // Network changes can leave a browser socket apparently open.
        this.onOnline = () => { if (this.running) this.connect(); };
        this.onOffline = () => {
            if (!this.running) return;
            this.generation++;
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
            this.transport?.close();
            this.transport = null;
            this.status = 'disconnected';
            this.notify();
            this.scheduleReconnect();
        };
    }

    // 2. Notify the user interface
    subscribe(listener) {
        this.listeners.add(listener);

        return () => {
            this.listeners.delete(listener);
        };
    }

    notify() {
        for (const listener of this.listeners) {
            listener();
        }
    }

    getMessages() {
        return [...this.messages];
    }

    // 3. Start the client
    start() {
        if (this.running) return;

        this.running = true;
        globalThis.addEventListener?.('online', this.onOnline);
        globalThis.addEventListener?.('offline', this.onOffline);
        this.connect();

        this.retryTimer = setInterval(() => {
            this.retryPending();
        }, RETRY_MS);
    }

    // 4. Establish a connection
    connect() {
        if (!this.running) return;

        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;

        const generation = ++this.generation;

        if (this.transport) {
            this.transport.close();
        }

        this.transport = null;
        this.status = 'connecting';
        this.notify();

        const createTransport =
            this.protocol === 'ws'
                ? createWebSocketTransport
                : createSSETransport;

        try {
            this.transport = createTransport(
                this.user,
                this.token,

                (frame) => {
                    if (generation === this.generation) {
                        this.handleFrame(frame);
                    }
                },

                (status) => {
                    if (generation === this.generation) {
                        this.handleStatus(status);
                    }
                }
            );
        } catch (error) {
            this.error = error.message;
            this.handleStatus('disconnected');
        }
    }

    // 5. Handle connection status
    handleStatus(status) {
        this.status = status;

        if (status === 'connected') {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
            this.error = null;

            this.retryPending(true);
        }

        if (status === 'disconnected') {
            this.scheduleReconnect();
        }

        this.notify();
    }

    // 6. Automatic reconnection
    scheduleReconnect() {
        if (!this.running || this.reconnectTimer) {
            return;
        }

        this.reconnectTimer = setTimeout(() => {
            this.reconnectTimer = null;
            this.connect();
        }, RECONNECT_MS);
    }

    async sendEncrypted(to, text) {
        let pending = this.conversationKeys.get(to);
        if (!pending) {
            pending = this.prepareConversationKey(to);
            this.conversationKeys.set(to, pending);
        }
        let conversation;
        try {
            conversation = await pending;
        } catch (err) {
            this.conversationKeys.delete(to);
            throw err;
        }
        const body = await encryptMessage(text, conversation);
        return this.send(to, body);
    }

    async prepareConversationKey(peer) {
        const { publicKey } = await getPublicKey(this.token, peer);
        await pinPeerKey(this.user, peer, publicKey);
        return createConversationKey(this.identity.publicKey, publicKey);
    }

    async getDisplayBody(message) {
        if (message.body.startsWith('v1.')) return '[Legacy encrypted message]';
        if (!message.body.startsWith('v2.')) return message.body;
        try {
            return await decryptMessage(message.body, this.identity.privateKey, message.direction === 'outgoing');
        } catch {
            return '[Unable to decrypt message]';
        }
    }
    // 7. Create a new outgoing message
    send(to, body) {
        to = to.trim();

        if (!/^[a-zA-Z0-9_]{1,32}$/.test(to)) {
            throw new Error('Invalid recipient name');
        }

        if (!body.trim() || body.length > 2000) {
            throw new Error('Invalid message body');
        }

        const id = Array.from(
            crypto.getRandomValues(new Uint8Array(16)),
            byte => byte.toString(16).padStart(2, '0')
        ).join('');

        const message = {
            id,
            from: this.user,
            to,
            body,
            direction: 'outgoing',
            status: 'pending',
            timestamp: Date.now(),
            attempts: 0,
            lastAttempt: 0,
            ackTime: null,
            seq: null,
            inFlight: false
        };

        this.messages.push(message);
        this.outbox.set(id, message);

        this.notify();
        this.transmit(message);

        return id;
    }

    // 8. Transmit an existing message
    async transmit(message) {
        if (
            this.status !== 'connected' ||
            !this.transport ||
            message.inFlight ||
            !this.outbox.has(message.id)
        ) {
            return;
        }

        message.inFlight = true;
        message.attempts++;
        message.lastAttempt = Date.now();

        message.status =
            message.attempts > 1
                ? 'retrying'
                : 'pending';

        this.notify();

        try {
            await this.transport.send(
                message.to,
                message.id,
                message.body
            );
        } catch (error) {
            if (this.outbox.has(message.id)) {
                message.status = 'pending';
                this.error = error.message;
            }
        } finally {
            message.inFlight = false;
            this.notify();
        }
    }

    // 9. Retry unconfirmed messages
    retryPending(force = false) {
        if (this.status !== 'connected') return;

        const now = Date.now();

        for (const message of this.outbox.values()) {
            if (
                force ||
                now - message.lastAttempt >= RETRY_MS
            ) {
                this.transmit(message);
            }
        }
    }

    // 10. Process incoming server frames
    handleFrame(frame) {
        switch (frame.type) {

            case 'joined':
                this.notify();
                break;

            case 'sent':
                this.confirmMessage(frame);
                break;

            case 'msg':
                this.receiveMessage(frame);
                break;

            case 'error':
                this.error = frame.reason;
                this.notify();
                break;
        }
    }

    // 11. Process server confirmation
    confirmMessage(frame) {
        const message = this.outbox.get(frame.id);

        if (!message) return;

        message.status = 'sent';
        message.seq = frame.seq;

        message.ackTime =
            Date.now() - message.lastAttempt;

        this.outbox.delete(frame.id);

        this.notify();
    }

    // 12. Receive messages and prevent duplicates
    async receiveMessage(frame) {
        if (!this.seen.has(frame.id)) {
            this.seen.add(frame.id);

            this.messages.push({
                ...frame,
                direction: 'incoming',
                status: 'received',
                timestamp: frame.timestamp || Date.now()
            });

            this.notify();
        }

        // Acknowledge even if it was a duplicate
        try {
            if (this.transport) {
                await this.transport.ack(frame.id);
            }
        } catch (error) {
            this.error = error.message;
            this.notify();
        }
    }

    // 13. Switch communication protocol
    setProtocol(protocol) {
        if (protocol !== 'ws' && protocol !== 'sse') {
            throw new Error('Unknown protocol');
        }

        if (this.protocol === protocol) return;

        this.protocol = protocol;

        if (this.running) {
            this.connect();
        }

        this.notify();
    }

    // 14. Disconnect and clean up
    stop() {
        this.running = false;
        globalThis.removeEventListener?.('online', this.onOnline);
        globalThis.removeEventListener?.('offline', this.onOffline);
        this.generation++;

        clearTimeout(this.reconnectTimer);
        clearInterval(this.retryTimer);

        this.reconnectTimer = null;
        this.retryTimer = null;

        if (this.transport) {
            this.transport.close();
            this.transport = null;
        }

        this.status = 'disconnected';
        this.notify();
    }
}
