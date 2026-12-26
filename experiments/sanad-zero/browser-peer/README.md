# SANAD Peer Browser Lab — signed multi-peer prototype

A standalone experiment isolated from the production SANAD app. It tests whether participating browsers can hold and exchange signed SANAD operations without an application server or central database.

## Run
Open `index.html` from a static HTTPS origin. The browser supplies IndexedDB, WebCrypto (Ed25519), and WebRTC.

## Connect two browsers manually
1. On browser A, click **إنشاء رمز دعوة** and send the generated offer to browser B through any separate channel.
2. On B, paste the offer and click **إنشاء رد على دعوة**.
3. Send B's answer back to A.
4. On A, paste the answer and click **معالجة الرمز**.
5. Once connected, publish on either side. Each operation is stored locally, signed by the browser's persistent Ed25519 identity, and verified before another peer accepts it.

Repeat the invitation process to connect additional browsers. Every active peer connection receives new signed operations.

## What is implemented
- Local-first append-only operation storage in IndexedDB.
- Persistent Ed25519 key pair per browser profile; the public-key fingerprint is the author identity.
- Signature verification before accepting remote operations.
- Bounded anti-entropy exchange: peers compare operation identifiers and request missing operations in batches.
- Basic message-size, batch-size, text-length, and sync-inventory bounds.
- No application server, central database, signaling service, STUN server, or TURN relay is used by this prototype.

## Important limitations — not production ready
- Signaling is manual. There is no automatic peer discovery or bootstrap network.
- With no STUN/TURN/relay, direct WebRTC connectivity may fail across NATs, carrier networks, and restrictive firewalls.
- Browser peers are available only while their tabs/devices are online; if all copies of data go offline, the network cannot serve it.
- IndexedDB can be evicted or cleared by the browser. It is not a durable backup guarantee.
- The prototype is append-only and currently exchanges a bounded inventory (up to 5,000 operation IDs per handshake). It is not yet a scalable DHT, consensus protocol, replicated storage system, or production identity/recovery model.
- Application-level encryption, moderation, authorization, deletion propagation, abuse resistance, quotas, and real SANAD account integration are not implemented.
- This lab is separate from the real SANAD app and must not be used for personal or sensitive information.

GitHub Pages may serve these static files only; GitHub is not in the peer data path. GitHub Actions validates the code but is not the production runtime.
