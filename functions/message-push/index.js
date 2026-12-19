import { Client, ID, Messaging, TablesDB } from "node-appwrite";

const DATABASE_ID = "sanad";
const CONVERSATIONS_TABLE_ID = "conversations";
const MESSAGES_TABLE_ID = "messages";

export default async ({ req, res, log, error }) => {
  try {
    const message = req.bodyJson;
    const messageId = message?.$id;
    const conversationId = message?.conversationId;
    const senderId = message?.senderId;

    if (!messageId || !conversationId || !senderId) {
      return res.json({ ok: true, skipped: "not-a-message-row" });
    }

    const client = new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT || "https://fra.cloud.appwrite.io/v1")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(req.headers["x-appwrite-key"]);

    const tables = new TablesDB(client);
    const messaging = new Messaging(client);

    const conversation = await tables.getRow({
      databaseId: DATABASE_ID,
      tableId: CONVERSATIONS_TABLE_ID,
      rowId: conversationId,
    });

    const participants = Array.isArray(conversation.participantIds)
      ? conversation.participantIds
      : [conversation.participantOneId, conversation.participantTwoId].filter(Boolean);

    if (!participants.includes(senderId)) {
      log("Skipped message: sender is not a conversation participant.");
      return res.json({ ok: true, skipped: "sender-not-a-participant" });
    }

    const recipientId = participants.find((participantId) => participantId !== senderId);
    if (!recipientId) {
      return res.json({ ok: true, skipped: "recipient-not-found" });
    }

    await messaging.createPush({
      messageId: ID.unique(),
      title: "رسالة جديدة في سند",
      body: "لديك رسالة جديدة في إحدى محادثاتك.",
      users: [recipientId],
      data: {
        type: "message",
        conversationId,
        messageId,
      },
      priority: "high",
    });

    log("Push notification queued for the conversation recipient.");
    return res.json({ ok: true });
  } catch (err) {
    error(err?.message || String(err));
    return res.json({ ok: false, error: "push-notification-failed" }, 500);
  }
};
