
import {
    sendMessage,
    acknowledgeMessage
} from './api.js';

export function createWebSocketTransport(
    user, token, onFrame, onStatus
) {
    const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(
        `${scheme}//${location.host}/ws`
    );

    let joined = false;

    onStatus('connecting');

    socket.onopen = () => {
        socket.send(JSON.stringify({
            type: 'join',
            user,
            token
        }));
    };

    socket.onmessage = (event) => {
        const frame = JSON.parse(event.data);

        if (frame.type === 'joined') {
            joined = true;
            onStatus('connected');
        }

        onFrame(frame);
    };

    socket.onclose = () => {
        joined = false;
        onStatus('disconnected');
    };

    socket.onerror = () => {
        joined = false;
        onStatus('disconnected');
    };

    function transmit(frame) {
        if (!joined || socket.readyState !== WebSocket.OPEN) {
            throw new Error('WebSocket is not connected');
        }

        socket.send(JSON.stringify(frame));
    }

    return {
        async send(to, id, body) {
            transmit({ type: 'msg', to, id, body });
        },

        async ack(id) {
            transmit({ type: 'ack', id });
        },

        close() {
            joined = false;
            socket.close();
        }
    };
}

export function createSSETransport(
    user, token, onFrame, onStatus
) {
    const params = new URLSearchParams({ user });

    if (token) {
        params.set('token', token);
    }

    const stream = new EventSource(`/sse?${params}`);
    let joined = false;

    onStatus('connecting');

    stream.onmessage = (event) => {
        const frame = JSON.parse(event.data);

        if (frame.type === 'joined') {
            joined = true;
            onStatus('connected');
        }

        onFrame(frame);
    };

    stream.onerror = () => {
        joined = false;
        onStatus('disconnected');
    };

    return {
        async send(to, id, body) {
            if (!joined) {
                throw new Error('SSE is not connected');
            }

            const frame = await sendMessage(
                user, token, to, id, body
            );

            onFrame(frame);
        },

        async ack(id) {
            await acknowledgeMessage(user, token, id);
        },

        close() {
            joined = false;
            stream.close();
        }
    };
}
