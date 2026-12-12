# SSE message flow

## From login to the next message

1. **Log in.** With MongoDB accounts enabled, Alice and Bob each send `POST /login` with `{ user, password }`. The account service checks the password and returns `{ user, token }`. The browser app uses MongoDB accounts for encrypted messaging.
2. **Start listening.** Each client opens `GET /sse?user=...&token=...`. The controller authenticates the request and opens an SSE response. The Hub registers the connection, sends `{ type: "joined", user }`, and replays messages the recipient has yet to acknowledge.
3. **Send.** Alice creates a message ID, encrypts the text on her device, and posts `{ user, token, to: "bob", id, body }` to `/send`. The Hub stores the encrypted body and forwards it to Bob if he is connected. Alice's POST returns `{ type: "sent", id, seq }`. That response confirms the Hub accepted the message.
4. **Receive and acknowledge.** Bob's open stream receives a `msg` event carrying the ID, sender, recipient, sequence number, timestamp, and encrypted body. Bob's client decrypts the body, displays the text, and posts `{ user, token, id }` to `/ack`. The Hub records receipt and returns `{ ok: true }`.
5. **Keep listening.** The POST requests finish while both SSE streams stay open. Either user can receive the next message as soon as the Hub writes another event. The server sends a heartbeat comment every 30 seconds while the connection can accept writes.
6. **Reconnect.** If Bob's connection closes, the server removes it from the Hub. When he reopens `/sse`, the Hub replays messages he has yet to acknowledge. If Alice retries a send, she reuses the original ID and encrypted body so the store can recognize the duplicate. The client should also deduplicate incoming messages by ID in case an acknowledgment was interrupted.

`/sse` carries events from the server to the client. `/send` and `/ack` carry actions from the client to the server as separate HTTP requests. In account mode each request presents the login token. The server derives the authenticated username from that token.

## End-to-end encryption

When a user registers, the browser automatically generates an X25519 key pair. It stores the private key in IndexedDB and sends the public key to the server. Existing accounts publish a key on their first login after this update. Once the public key exists, the other participant can send while the recipient is offline.

For the first send to a peer in a chat session, the browser retrieves and pins that peer's public key, generates an AES-256-GCM key, and wraps it twice. Each wrap uses an ephemeral X25519 exchange with the receiving device's public key, HKDF-SHA-256, and AES-GCM. It wraps one copy for the recipient and another for the sender so both can decrypt their history. Each message carries both wrapped copies and a fresh AES-GCM nonce. The wire body is `v2.<sender-wrap>.<recipient-wrap>.<nonce>.<ciphertext-and-tag>`.

The server validates the envelope format and stores it as a string alongside the usual routing metadata. Each browser unwraps its copy locally and verifies the authentication tag while decrypting. The browser trusts the first public-key lookup and detects changes to a pinned key on subsequent lookups.

Use the original browser profile to reopen encrypted history. Phones can open the laptop IP and port over HTTP because the @noble libraries handle encryption in JavaScript. On HTTP, an attacker who can change the page in transit can compromise the client. Use a controlled demo network. Accounts linked to the earlier RSA keys require fresh test accounts for this setup. Historical plaintext is unchanged and older manually encrypted bodies show a legacy placeholder.

For the existing plaintext and pre-shared-key benchmark baselines, explicitly start an in-memory server with `node server/index.js 8000 --benchmark`. The browser app requires MongoDB accounts and the benchmark flag cannot be combined with MongoDB.
