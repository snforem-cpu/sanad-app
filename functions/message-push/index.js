import { Client, ID, Messaging, Permission, Query, Role, TablesDB } from "node-appwrite";

const DATABASE_ID = "sanad";
const CONVERSATIONS_TABLE_ID = "conversations";
const MESSAGES_TABLE_ID = "messages";

export default async ({ req, res, log, error }) => {
  try {
    const message = req.bodyJson;
    const messageId = message?.$id;
    const conversationId = message?.conversationId;
    const senderId = message?.senderId;
    const listingId = message?.listingId;
    const replyOwnerId = message?.ownerId;
    const updatedQuestionId = message?.postType === "question" ? messageId : null;

    if (!messageId) return res.json({ ok: true, skipped: "not-a-supported-row" });

    const client = new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT || "https://fra.cloud.appwrite.io/v1")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(req.headers["x-appwrite-key"]);

    const tables = new TablesDB(client);
    const messaging = new Messaging(client);\n\n    const saveNotifications = async (recipients, input) => {\n      for (const recipientId of recipients) {\n        await tables.createRow({\n          databaseId: DATABASE_ID, tableId: "notifications", rowId: ID.unique(),\n          data: { recipientId, actorId: input.actorId || "", type: input.type, title: input.title, body: input.body, targetType: input.targetType, targetId: input.targetId, read: false, createdAt: new Date().toISOString() },\n          permissions: [Permission.read(Role.user(recipientId)), Permission.update(Role.user(recipientId)), Permission.delete(Role.user(recipientId))],\n        });\n      }\n    };

    // Collaboration lifecycle events notify the other participant and persist the notice.
    if (message.requesterId && message.ownerId && message.status && !conversationId && !senderId) {
      const actorId = message.updatedBy || message.requesterId;
      const recipientId = actorId === message.ownerId ? message.requesterId : message.ownerId;
      if (!recipientId || recipientId === actorId) return res.json({ ok: true, skipped: "no-collaboration-recipient" });
      const titles = {
        proposed: "طلب تعاون جديد في سند",
        in_progress: "بدأ التعاون",
        completed: "تم إكمال التعاون",
        cancelled: "تم إلغاء التعاون",
      };
      const title = titles[message.status] || "تحديث على تعاونك في سند";
      const body = message.status === "proposed"
        ? "هناك عضو يرغب في بدء تعاون بخصوص أحد منشوراتك."
        : message.status === "in_progress" && (message.requesterCompleted || message.ownerCompleted)
          ? "أكد الطرف الآخر إكمال التعاون. يرجى تأكيد الإكمال من جانبك أيضاً."
          : message.status === "in_progress"
            ? "تم قبول طلب التعاون وبدء العمل."
            : message.status === "completed"
              ? "أكد الطرفان إكمال التعاون. يمكنك الآن تقييم التجربة."
              : "تم إلغاء التعاون.";
      await saveNotifications([recipientId], { actorId, type: "collaboration", title, body, targetType: "collaboration", targetId: message.$id });
      await messaging.createPush({ messageId: ID.unique(), title, body, users: [recipientId], data: { type: "collaboration", collaborationId: message.$id }, priority: "high" });
      log("Collaboration notification queued.");
      return res.json({ ok: true, notified: 1 });
    }

    // A new answer on a community question notifies every member following that question.
    if (updatedQuestionId && replyOwnerId && !conversationId && !listingId) {
      const followers = await tables.listRows({
        databaseId: DATABASE_ID,
        tableId: "question_followers",
        queries: [Query.equal("listingId", [updatedQuestionId]), Query.limit(500)],
      });
      const recipients = [...new Set(followers.rows.map((row) => row.userId).filter((userId) => userId && userId !== replyOwnerId))];
      if (!recipients.length) return res.json({ ok: true, skipped: "no-question-followers" });
      await messaging.createPush({
        messageId: ID.unique(),
        title: "تم تحديث سؤال تتابعه",
        body: "أجرى صاحب السؤال تحديثاً جديداً على منشوره في سند.",
        users: recipients,
        data: { type: "question_update", listingId: updatedQuestionId, updateId: messageId },
        priority: "high",
      });
      log(`Question edit notification queued for ${recipients.length} follower(s).`);
      return res.json({ ok: true, notified: recipients.length });
    }

    if (listingId && replyOwnerId && !conversationId) {
      const followers = await tables.listRows({
        databaseId: DATABASE_ID,
        tableId: "question_followers",
        queries: [Query.equal("listingId", [listingId]), Query.limit(500)],
      });
      const recipients = [...new Set(followers.rows.map((row) => row.userId).filter((userId) => userId && userId !== replyOwnerId))];
      if (!recipients.length) return res.json({ ok: true, skipped: "no-question-followers" });

      const question = await tables.getRow({
        databaseId: DATABASE_ID,
        tableId: "listings",
        rowId: listingId,
      });
      if (question.postType !== "question") return res.json({ ok: true, skipped: "not-a-question" });

      await messaging.createPush({
        messageId: ID.unique(),
        title: "تحديث جديد على سؤال تتابعه",
        body: "أُضيفت إجابة جديدة إلى سؤال تتابعه في سند.",
        users: recipients,
        data: { type: "question_update", listingId, replyId: messageId },
        priority: "high",
      });
      log(`Question update notification queued for ${recipients.length} follower(s).`);
      return res.json({ ok: true, notified: recipients.length });
    }

    if (!conversationId || !senderId) {
      return res.json({ ok: true, skipped: "not-a-message-row" });
    }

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
