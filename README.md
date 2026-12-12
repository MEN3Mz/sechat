# sechat — Real-Time Client-Server Messaging (CSEN 503)

A real-time chat app. One laptop runs the server; team members' phones are web clients on the same Wi-Fi. Stack: Node.js + Express, MongoDB, React (Vite).

**Team:** Karma Remon – server core (hub, delivery, layering); Abdelmenem – protocols, transports and encryption; Abdulrahman Nassar – React client; Nada Enaba – MongoDB storage, accounts (JWT/bcrypt), tests, load testing.

## How to run
Requirements: Node.js 22+, MongoDB running locally.
```
cd server && npm install
cd ../client && npm install && npm run build
cd ../server && node index.js --mongo mongodb://127.0.0.1:27017/chat
```
- On phones connected to the same Wi-Fi, open the laptop's `http://<laptop-ip>:8000` address.
- Live statistics: `/stats` (JSON at `/metrics`).
- The browser chat requires MongoDB accounts. For the HTTP demo, register fresh test accounts if the old accounts already have Web Crypto keys.
- For the development load tests, run `node index.js 8001 --benchmark` without MongoDB. The benchmark server permits the plaintext and pre-shared-key test baselines.
- Tests: `cd server && node --test "test/*.test.js"` (MongoDB must be running).
- Load test (against a benchmark-mode server): `cd bench && node loadTest.js --url http://127.0.0.1:8001 --clients 10 --messages 20 --protocol ws|sse|mixed [--encrypt]`.

## 1. Architecture and IP-stack decisions
- **Link/Network:** laptop and phones on one Wi-Fi/hotspot. The server listens on `0.0.0.0`, and phones reach it by the laptop's LAN IP (no code changes on phones).
- **Transport:** TCP only (WebSocket and HTTP both run on it), on one port (8000), so no extra firewall rules.
- **Application:** two protocols (section 2) plus a shared reliability layer (section 3).
- **Server layout:** `routes → controllers → services → repositories`. `server/accounts` (login, history, JWT), `server/chat` (protocols, hub, message stores), `server/status` (metrics), `client/` (React), `bench/` (load test).

## 2. Application-layer protocols
**Protocol A — WebSocket (`/ws`)**: one persistent connection, JSON text frames with a `type` field.

| Direction | Frame | Fields |
|---|---|---|
| client→server | `join` | `user`, `token` (token decides identity in accounts mode) |
| client→server | `msg` | `id` (unique per message, ≤64 chars), `to`, `body` (≤2000 chars) |
| client→server | `ack` | `id` (recipient confirms receipt) |
| server→client | `joined` | `user` |
| server→client | `msg` | `id`, `seq`, `from`, `to`, `body`, `ts` |
| server→client | `sent` | `id`, `seq` (message was stored) |
| server→client | `error` | `reason` |

Rules: `join` first (else `error`); the sender is the authenticated user, never a field the client controls; frames ≤32 KB; a ping/pong heartbeat drops dead sockets (interval: see section 3).

**Protocol B — HTTP + Server-Sent Events**: the same logical messages over three endpoints.
- `GET /sse?user=&token=` stays open; each event is `data: <json>` + blank line (same `joined`/`msg` objects); comment lines act as heartbeats.
- `POST /send` `{user, token, to, id, body}` → `{type:'sent', id, seq}`.
- `POST /ack` `{user, token, id}` → `{ok:true}`. Errors: 401 bad token, 400 bad request.

**Difference:** A uses one bidirectional connection (low per-message overhead). B uses a one-way server→client stream plus a separate HTTP request for every send and ack (headers on every message, simpler through proxies, built-in browser reconnect). Measured: A 0.8 ms vs B 6.7 ms average latency (section 6).

## 3. Delivery guarantees (both protocols)
- **No loss:** the client keeps an outbox and retries until it gets `sent`; the server stores a message **before** replying `sent`.
- **No duplicates:** each message has a client-generated `id`; the server drops repeats (unique index on `id`).
- **Offline sync:** unacknowledged messages are replayed to a user on every join, so a phone back from airplane mode receives them without refreshing.
- **Closed sockets:** a failed send removes only that connection; others keep working. `leave` is idempotent. A heartbeat every 30 s (ping/pong on WebSocket, comment lines on SSE) removes connections that stop answering.
- **Metrics:** active connections (per protocol), messages/s (last 10 s), bytes in/out; `/stats` refreshes every second.

## 4. Feature 1 — Registration and persistent storage
- **What:** register/login, wrong passwords rejected, full history on any device after login, nothing lost across a server restart.
- **How:** passwords hashed with **bcrypt (cost 10, salted)**; login returns a **JWT** (signed HMAC, 7-day expiry) used for WebSocket join, SSE and `/history`. MongoDB collections `users`, `messages`, `counters`. **Main design decision:** MongoDB enforces correctness: a unique index on message `id` removes duplicates even when retries race, and an atomic `$inc` counter gives every message a unique increasing `seq`.
- **Limits:** passwords travel over plain HTTP on the LAN (bcrypt protects only stored data); default JWT secret unless `JWT_SECRET` is set; no password reset or token revocation; history is not paginated.

## 5. Feature 2 — End-to-end encryption

The browser creates an X25519 key pair (a few milliseconds, pure JavaScript) during registration, or on first login for an existing account. It stores the private key in IndexedDB and registers the public key in MongoDB. Accounts are linked to one browser profile. Use the original profile to read history.

On the first send to a peer in a chat session, the browser looks up the recipient's public key and pins it on first use. It generates an AES-256-GCM key and wraps a copy for each participant: an ephemeral X25519 Diffie-Hellman exchange with the participant's public key gives a wrapping key (HKDF-SHA-256) that encrypts the conversation key with AES-GCM. The server stores and relays `v2.<sender-wrap>.<recipient-wrap>.<nonce>.<ciphertext-and-tag>`. Both devices can decrypt their history using their own private key. The recipient can be offline once their public key is registered.

The normal server rejects plaintext submissions. The browser uses the pure-JavaScript @noble libraries (X25519, HKDF, AES-GCM), so it does not need the browser's Web Crypto. (An earlier RSA version took over a minute per key on phones.) Plain HTTP permits an attacker on the network to modify the downloaded code or observe login traffic. Use this setup on a controlled demo network. The server validates the envelope shape and the receiving browser verifies the authentication tag. The first public-key lookup trusts the server. Existing plaintext history stays readable and legacy manually encrypted messages display a legacy placeholder.

## 6. Performance evaluation
Setup: ring test (client *i* sends to *i+1*, all at once), 20 messages per client, ~22-byte messages, 50 ms between sends, localhost, server in open mode. Latency = send to readable at recipient. Repeats: 1 run per row.

| Metric / run | Clients | Samples | Avg ms | p95 ms | msgs/s | Lost |
|---|---|---|---|---|---|---|
| **Protocol:** WebSocket | 10 | 200 | 0.8 | 1.5 | 160.5 | 0 |
| **Protocol:** SSE | 10 | 200 | 6.7 | 24.9 | 156.4 | 0 |
| Mixed (half/half) | 10 | 200 | 2.6 | 5.1 | 160.1 | 0 |
| **Encryption:** WebSocket + AES-GCM | 10 | 200 | 3.8 | 7.1 | 161.5 | 0 |
| **Scalability:** WebSocket | 50 | 1000 | 2.9 | 5.3 | 807.1 | 0 |

- **Protocol:** SSE needs a separate HTTP POST for each send and ack, so it is ~8× slower on average and ~16× at p95.
- **Encryption:** +3 ms average; the figure includes encrypt and decrypt time in the test process.
- **Scalability:** 5× more clients gave ~5× the throughput with latency still under 3 ms and no loss. Throughput is capped by the send rate, not by the server.
- **Limit:** localhost is not a real network; Wi-Fi latency will be higher.