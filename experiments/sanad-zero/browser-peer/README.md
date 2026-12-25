# SANAD Peer Browser Lab

A standalone browser prototype isolated from the production SANAD app.

## Run
Open `index.html` from a static HTTPS origin (for example the repository's GitHub Pages path under `/experiments/sanad-zero/browser-peer/`). IndexedDB and WebRTC are browser features; HTTPS is required for reliable clipboard and secure-context APIs.

## Connect two browsers manually
1. Open this page on device/browser A and click **إنشاء رمز دعوة**.
2. Copy the generated offer text and send it to device/browser B using any channel you already have.
3. On B, paste the offer and click **إنشاء رد على دعوة**.
4. Copy B's answer and send it back to A.
5. On A, paste the answer and click **معالجة الرمز**.
6. Once connected, create a post on either side; it is stored in that browser's IndexedDB and sent over the WebRTC data channel.

## Architecture and limits
- Local-first: each browser writes to its own IndexedDB before attempting network delivery.
- Direct transport: WebRTC DataChannel; data channels use WebRTC's transport security (DTLS).
- No application server, central database, TURN relay, or signaling server is included.
- Signaling is manual. STUN is configured using Google's public STUN service to help discover network paths. Some NAT/firewall combinations will still prevent direct connections because no TURN relay is provided.
- The initial sync exchanges the current operation list between the two connected browsers. This is a minimal demonstration, not a scalable gossip protocol or durable multi-hop mesh.
- This prototype does not encrypt data at the application layer, authenticate real-world identities, implement access controls, deletion propagation, abuse controls, quota management, or reliable background sync.
- Browser storage is controlled by the browser and may be evicted; local data is not a guaranteed backup.
- Do not use real personal or sensitive information in this experiment.
- GitHub Pages can host these static files, but GitHub is not part of the peer data path. GitHub Actions may test the code, but is not the production runtime.
