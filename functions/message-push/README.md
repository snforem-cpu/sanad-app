# SANAD message push function

This Appwrite Function sends a privacy-preserving push notification to the other participant whenever a new row is created in `sanad.messages`.

## Function configuration

- Name: `SANAD Message Push`
- Runtime: Node.js 22 (or the newest Node.js runtime offered by the Appwrite project)
- Root directory: `functions/message-push`
- Entrypoint: `index.js`
- Build command: `npm install`
- Event: `tablesdb.sanad.tables.messages.rows.*.create`

Appwrite Functions provide the ephemeral key in the `x-appwrite-key` request header. The function uses that key and the function's configured scopes; do not add a permanent API key to the function or browser.

## Required function scopes

Grant only:
- `databases.read` (to read the conversation row)
- `messaging.write` (to create push messages)

If the Appwrite console presents granular scopes for TablesDB, choose the read scope for database rows and the write scope for messaging.

## Push provider

In Appwrite Console, create/enable the Appwrite Push provider under Messaging > Providers > Create provider > Push > Appwrite. No Firebase service-account key is required for the Appwrite Push provider.

## Important delivery behavior

The function queues a push for the recipient only. The notification intentionally does not include the private message text. Its data contains the conversation ID so a future native SANAD app can open the correct conversation.

The web SDK can receive Appwrite Push while the page is open. Background/system delivery after the app is closed requires the native Appwrite SDK integration in the Android app. A website wrapped in a plain WebView does not gain native background push automatically.
