# sechat — Real-Time Client-Server Messaging (CSEN 503)

A real-time chat app. One laptop runs the server; team members' phones are web clients on the same Wi-Fi. Stack: Node.js + Express, MongoDB, React (Vite). The PDF report is in `docs/report.pdf`.

**Team:**
- **Karma Remon** (64-28092) — server core: the delivery `Hub`, the in-memory store, metrics and `/stats`, server start-up.
- **Abdelmenem** (64-15149) — protocols and encryption: WebSocket and SSE controllers and routes, heartbeat, the end-to-end encryption design (automatic key sharing, `v2` envelope, plaintext rejected), benchmark mode.
- **Abdulrahman Nassar** (64-22477) — React client: login and chat UI, the reliable client (outbox, retries, reconnection, offline recovery), multi-line messages.
- **Nada Enaba** (64-5162) — Feature 1: accounts (bcrypt, JWT, history) and the MongoDB message repository; tests; load testing; the X25519 device-key change; this README.

## How to run
Requirements: Node.js 22+, MongoDB running locally.
```
cd server && npm install
cd ../client && npm install && npm run build
cd ../server && node index.js 8000 --mongo mongodb://127.0.0.1:27017/chat
```
- On phones connected to the same Wi-Fi, open the laptop's `http://<laptop-ip>:8000` address (printed in the terminal), then register a user.
- Live statistics: `/stats` (JSON at `/metrics`).
- The browser chat requires MongoDB accounts. Accounts created with an earlier encryption setup are not accepted, so register fresh accounts after updating.
- For the load tests, run `node index.js 8001 --benchmark` (in-memory, no accounts, no MongoDB). The benchmark server accepts the plaintext and pre-shared-key test baselines.
- Tests: `cd server && node --test "test/*.test.js"` (MongoDB must be running).
- Load test: `cd bench && node loadTest.js --url http://127.0.0.1:8001 --clients 10 --messages 20 --protocol ws|sse|mixed [--encrypt]`.

## Repository layout
- `server/` — Express server: `chat/` (protocols, `Hub`, message stores), `accounts/` (register, login, history), `status/` (metrics), `test/`.
- `client/` — React + Vite web client (built to `client/dist` and served by the server).
- `bench/` — load test (`loadTest.js`, results in `results.csv`).
- `docs/` — protocol notes and the PDF report (`docs/report.pdf`).

## 1. Architecture and IP-stack decisions
- **Link/Network:** laptop and phones on one Wi-Fi/hotspot. The server listens on `0.0.0.0`, and phones reach it by the laptop's LAN IP (no code changes on phones).
- **Transport:** TCP only (WebSocket and HTTP both run on it), on one port (8000), so no extra firewall rules.
- **Application:** two protocols (section 2) plus a shared reliability layer (section 3).
- **Server layout:** `routes → controllers → services → repositories`.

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
- **Closed sockets:** a failed send removes only that connection; others keep working. `leave` is idempotent. A heartbeat every 4 s (ping/pong on WebSocket, comment lines plus TCP keep-alive on SSE) removes connections that stop answering; a silent WebSocket client is dropped within about 8 s, so the active-connection count falls by one.
- **Metrics:** active connections (per protocol), messages/s (last 10 s), bytes in/out; `/stats` refreshes every second.

## 4. Feature 1 — Registration and persistent storage
- **What:** register/login, wrong passwords rejected, full history on any device after login, nothing lost across a server restart.
- **How:** passwords hashed with **bcrypt (cost 10, salted)**; login returns a **JWT** (signed HMAC, 7-day expiry) used for WebSocket join, SSE and `/history`. MongoDB collections `users`, `messages`, `counters`.
- **Main design decision:** MongoDB enforces correctness: a unique index on message `id` removes duplicates even when retries race, and an atomic `$inc` counter gives every message a unique increasing `seq`.
- **Limits:** passwords travel over plain HTTP on the LAN (bcrypt protects only stored data); default JWT secret unless `JWT_SECRET` is set; no password reset or token revocation; history is not paginated.

## 5. Feature 2 — End-to-end encryption
- **What:** message bodies are encrypted on the sender's device and decrypted only on the recipient's; the server and database only hold ciphertext. The normal server rejects plaintext submissions, and its log prints each stored body, which is ciphertext (`v2.…`).
- **Algorithm and library:** AES-256-GCM with a fresh random 96-bit nonce per message, from `@noble/ciphers`; X25519 and HKDF-SHA-256 from `@noble/curves` and `@noble/hashes`. No homemade cipher.
- **Device keys:** the browser creates an X25519 key pair (a few milliseconds, pure JavaScript) at registration, or at first login for an existing account. The private key stays in IndexedDB on that browser; the public key is registered in MongoDB. Accounts are therefore linked to one browser profile.
- **Conversation keys:** on the first send to a peer in a session, the browser fetches the peer's public key and pins it on first use. It generates an AES-256-GCM key and wraps a copy for each participant: an ephemeral X25519 Diffie-Hellman exchange with that participant's public key gives a wrapping key (HKDF-SHA-256) that encrypts the conversation key with AES-GCM. The server relays `v2.<sender-wrap>.<recipient-wrap>.<nonce>.<ciphertext-and-tag>`, and the key never reaches it in readable form. Both devices decrypt their history with their own private key, and the recipient can be offline once their public key is registered.
- **Main design decision:** the browser's Web Crypto only exists on HTTPS or localhost, which a phone on `http://192.168.x.x` does not have, so all cryptography uses pure-JavaScript libraries. An earlier RSA version took over a minute per key on a phone, so device keys were changed to X25519.
- **Limits:** plain HTTP lets an attacker on the network modify the downloaded page or read login traffic, so use a controlled demo network; the first public-key lookup trusts the server (later changes are detected); clearing browser data loses the private key and the old history; no forward secrecy; sender, recipient, time and size remain visible to the server.

## 6. Performance evaluation
Setup: ring test (client *i* sends to *i+1*, all at once), 20 messages per client, ~22-byte messages, 50 ms between sends, localhost, server in benchmark mode (`--benchmark`). Latency = send to readable at recipient. Repeats: 1 run per row.

| Metric / run | Clients | Samples | Avg ms | p95 ms | msgs/s | Lost |
|---|---|---|---|---|---|---|
| **Protocol:** WebSocket | 10 | 200 | 0.8 | 1.5 | 160.5 | 0 |
| **Protocol:** SSE | 10 | 200 | 6.7 | 24.9 | 156.4 | 0 |
| Mixed (half/half) | 10 | 200 | 2.6 | 5.1 | 160.1 | 0 |
| **Encryption:** WebSocket + AES-GCM | 10 | 200 | ENC_AVG | ENC_P95 | ENC_RATE | ENC_LOST |
| **Scalability:** WebSocket | 50 | 1000 | 2.9 | 5.3 | 807.1 | 0 |

- **Protocol:** SSE needs a separate HTTP POST for each send and ack, so it is ~8× slower on average and ~16× at p95.
- **Scalability:** 5× more clients gave ~5× the throughput with latency still under 3 ms and no loss. Throughput is capped by the send rate, not by the server.
- **Encryption:** ENC_SENTENCE
- **Limit:** localhost is not a real network; Wi-Fi latency will be higher.

## 7. Known limitations
- A client that disappears (airplane mode) is removed within about 8 s on WebSocket; SSE relies on the operating system to notice a dead peer and can be slower.
- Everything runs over plain HTTP on a local network (see sections 4 and 5).
- No password reset, token revocation, or history pagination.
