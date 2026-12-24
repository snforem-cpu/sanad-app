import { Client, ID, Messaging, Permission, Query, Role, TablesDB } from "node-appwrite";

const DATABASE_ID = "sanad";
const CONVERSATIONS_TABLE_ID = "conversations";
const MESSAGES_TABLE_ID = "messages";

export default async ({ req, res, log, error }) => {
  try {
    const client = new Client()
      .setEndpoint(process.env.APPWRITE_FUNCTION_API_ENDPOINT || "https://fra.cloud.appwrite.io/v1")
      .setProject(process.env.APPWRITE_FUNCTION_PROJECT_ID)
      .setKey(req.headers["x-appwrite-key"]);

    const tables = new TablesDB(client);
    const messaging = new Messaging(client);
    const message = req.bodyJson;

    // Private support desk: admin access is independent from ordinary SANAD accounts.
    const crypto = await import("node:crypto");
    const adminPassword = process.env.SANAD_ADMIN_PASSWORD || "";
    const sessionSecret = process.env.SANAD_ADMIN_SESSION_SECRET || "";
    const adminAttempts = globalThis.__sanadAdminAttempts || (globalThis.__sanadAdminAttempts = new Map());
    const supportNow = () => new Date().toISOString();
    const safeEqual = (left, right) => {
      const a = Buffer.from(String(left || ""));
      const b = Buffer.from(String(right || ""));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    };
    const signAdminToken = (payload) => {
      const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
      const signature = crypto.createHmac("sha256", sessionSecret).update(encoded).digest("base64url");
      return encoded + "." + signature;
    };
    const verifyAdminToken = (token) => {
      if (!sessionSecret || typeof token !== "string") return false;
      const [encoded, signature] = token.split(".");
      if (!encoded || !signature) return false;
      const expected = crypto.createHmac("sha256", sessionSecret).update(encoded).digest("base64url");
      if (!safeEqual(signature, expected)) return false;
      try {
        const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
        return payload.role === "admin" && Number(payload.exp) > Date.now();
      } catch { return false; }
    };
    if (message?.action === "create-notification") {
      const actorId = req.headers["x-appwrite-user-id"];
      if (!actorId) return res.json({ ok: false, error: "authentication-required" }, 401);
      const recipientId = String(message.recipientId || "");
      const type = String(message.type || "");
      const targetType = String(message.targetType || "");
      const targetId = String(message.targetId || "");
      const title = String(message.title || "").trim().slice(0, 160);
      const body = String(message.body || "").trim().slice(0, 500);
      if (!recipientId || recipientId === actorId || !targetId || !title || !body ||
          !["profile_follow", "social_like", "social_comment", "social_share", "listing_like", "reply_like", "question_follow", "question_answer", "message"].includes(type) ||
          !["profile", "social_post", "listing", "reply", "conversation"].includes(targetType)) {
        return res.json({ ok: false, error: "invalid-notification" }, 400);
      }
      const existing = await tables.listRows({
        databaseId: DATABASE_ID, tableId: "notifications",
        queries: [Query.equal("recipientId", [recipientId]), Query.equal("actorId", [actorId]),
          Query.equal("type", [type]), Query.equal("targetId", [targetId]), Query.equal("read", [false]), Query.limit(1)],
      });
      if (existing.rows.length) return res.json({ ok: true, duplicate: true });
      const createdAt = new Date().toISOString();
      await tables.createRow({
        databaseId: DATABASE_ID, tableId: "notifications", rowId: ID.unique(),
        data: { recipientId, actorId, type, title, body, targetType, targetId, read: false, createdAt },
        permissions: [Permission.read(Role.user(recipientId)), Permission.update(Role.user(recipientId)), Permission.delete(Role.user(recipientId))],
      });
      return res.json({ ok: true });
    }

    const supportAction = message?.action;
    const supportStatuses = ["new", "in_progress", "waiting_user", "resolved", "closed"];
    const getSupportMessages = async (ticketId) => {
      const result = await tables.listRows({
        databaseId: DATABASE_ID, tableId: "support_messages",
        queries: [Query.equal("ticketId", [ticketId]), Query.orderAsc("createdAt"), Query.limit(100)],
      });
      return result.rows;
    };
    const getSupportEvents = async (ticketId) => {
      const result = await tables.listRows({
        databaseId: DATABASE_ID, tableId: "support_events",
        queries: [Query.equal("ticketId", [ticketId]), Query.orderAsc("createdAt"), Query.limit(100)],
      });
      return result.rows;
    };
    const saveSupportEvent = async (ticketId, actorType, actorId, eventType, details = "") => tables.createRow({
      databaseId: DATABASE_ID, tableId: "support_events", rowId: ID.unique(),
      data: { ticketId, actorType, actorId: actorId || "", eventType, details: String(details).slice(0, 500), createdAt: supportNow() },
      permissions: [],
    });
    if (supportAction === "admin-login") {
      if (!adminPassword || !sessionSecret) return res.json({ ok: false, error: "admin-not-configured" }, 503);
      const ip = String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "unknown").split(",")[0].trim();
      const attempts = adminAttempts.get(ip) || { count: 0, until: 0 };
      if (attempts.until > Date.now() && attempts.count >= 8) return res.json({ ok: false, error: "too-many-attempts" }, 429);
      if (!safeEqual(message?.password, adminPassword)) {
        const next = attempts.until > Date.now() ? attempts : { count: 0, until: Date.now() + 15 * 60 * 1000 };
        next.count += 1; adminAttempts.set(ip, next);
        return res.json({ ok: false, error: "invalid-admin-credentials" }, 401);
      }
      adminAttempts.delete(ip);
      const token = signAdminToken({ role: "admin", exp: Date.now() + 8 * 60 * 60 * 1000 });
      return res.json({ ok: true, token, expiresIn: 28800 });
    }
    if (["admin-list", "admin-users", "admin-get", "admin-reply", "admin-status"].includes(supportAction)) {
      if (!verifyAdminToken(message?.adminToken)) return res.json({ ok: false, error: "admin-session-invalid" }, 401);
      if (supportAction === "admin-users") {
        const result = await tables.listRows({
          databaseId: DATABASE_ID, tableId: "user_profiles",
          queries: [Query.orderDesc("$createdAt"), Query.limit(500)],
        });
        const members = result.rows.map((row) => ({
          $id: row.$id, userId: row.userId, username: row.username || "",
          displayName: row.displayName || "", city: row.city || "",
          bio: row.bio || "", $createdAt: row.$createdAt || "",
        }));
        return res.json({ ok: true, members });
      }
      if (supportAction === "admin-list") {
        const result = await tables.listRows({ databaseId: DATABASE_ID, tableId: "support_tickets", queries: [Query.orderDesc("updatedAt"), Query.limit(100)] });
        return res.json({ ok: true, tickets: result.rows });
      }
      const ticketId = String(message.ticketId || "");
      if (!ticketId) return res.json({ ok: false, error: "ticket-not-found" }, 404);
      let ticket;
      try { ticket = await tables.getRow({ databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ticketId }); }
      catch { return res.json({ ok: false, error: "ticket-not-found" }, 404); }
      if (supportAction === "admin-get") return res.json({ ok: true, ticket, messages: await getSupportMessages(ticketId), events: await getSupportEvents(ticketId) });
      if (supportAction === "admin-status") {
        const status = String(message.status || "");
        if (!supportStatuses.includes(status)) return res.json({ ok: false, error: "invalid-status" }, 400);
        const previousStatus = ticket.status;
        const changedAt = supportNow();
        const updated = await tables.updateRow({ databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ticketId, data: { status, updatedAt: changedAt } });
        await saveSupportEvent(ticketId, "admin", "admin", "status_changed", previousStatus + " → " + status);
        return res.json({ ok: true, ticket: updated });
      }
      const body = String(message.body || "").trim();
      if (!body || body.length > 4000) return res.json({ ok: false, error: "invalid-message" }, 400);
      const createdAt = supportNow();
      const created = await tables.createRow({
        databaseId: DATABASE_ID, tableId: "support_messages", rowId: ID.unique(),
        data: { ticketId, senderType: "admin", senderId: "admin", body, createdAt }, permissions: [],
      });
      const updated = await tables.updateRow({
        databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ticketId,
        data: { status: "waiting_user", updatedAt: createdAt },
      });
      await saveSupportEvent(ticketId, "admin", "admin", "admin_reply_sent", "تم إرسال رد من الإدارة.");
      await tables.createRow({
        databaseId: DATABASE_ID, tableId: "notifications", rowId: ID.unique(),
        data: {
          recipientId: ticket.requesterId, actorId: "", type: "support_admin_reply",
          title: "لديك رد جديد من فريق سند",
          body: "وصل رد جديد بخصوص طلبك " + ticket.ticketNumber + ". اضغط لعرض المحادثة.",
          targetType: "support_ticket", targetId: ticketId, read: false, createdAt,
        },
        permissions: [
          Permission.read(Role.user(ticket.requesterId)),
          Permission.update(Role.user(ticket.requesterId)),
          Permission.delete(Role.user(ticket.requesterId)),
        ],
      });
      return res.json({ ok: true, message: created, ticket: updated });
    }
    if (["support-create", "support-my-list", "support-my-get", "support-user-reply"].includes(supportAction)) {
      const actorId = req.headers["x-appwrite-user-id"];
      if (!actorId) return res.json({ ok: false, error: "authentication-required" }, 401);
      if (supportAction === "support-my-list") {
        const result = await tables.listRows({ databaseId: DATABASE_ID, tableId: "support_tickets", queries: [Query.equal("requesterId", [actorId]), Query.orderDesc("updatedAt"), Query.limit(100)] });
        return res.json({ ok: true, tickets: result.rows });
      }
      if (supportAction === "support-create") {
        const category = String(message.category || "");
        const subject = String(message.subject || "").trim();
        const details = String(message.details || "").trim();
        const targetReference = String(message.targetReference || "").trim().slice(0, 500);
        if (!["report", "complaint", "technical", "suggestion"].includes(category) || subject.length < 3 || subject.length > 180 || details.length < 10 || details.length > 4000) {
          return res.json({ ok: false, error: "invalid-ticket" }, 400);
        }
        let requesterName = "";
        try {
          const profiles = await tables.listRows({ databaseId: DATABASE_ID, tableId: "user_profiles", queries: [Query.equal("userId", [actorId]), Query.limit(1)] });
          requesterName = String(profiles.rows[0]?.displayName || profiles.rows[0]?.name || "").slice(0, 120);
        } catch {}
        if (category === "report" && targetReference) {
          const prior = await tables.listRows({
            databaseId: DATABASE_ID, tableId: "support_tickets",
            queries: [Query.equal("requesterId", [actorId]), Query.equal("category", ["report"]), Query.equal("targetReference", [targetReference]), Query.limit(20)],
          });
          if (prior.rows.some((row) => !["resolved", "closed"].includes(row.status))) {
            return res.json({ ok: false, error: "duplicate-report" }, 409);
          }
        }
        const createdAt = supportNow();
        const ticketNumber = "SAN-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomBytes(2).toString("hex").toUpperCase();
        const ticket = await tables.createRow({
          databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ID.unique(),
          data: { ticketNumber, requesterId: actorId, requesterName, category, subject, details, targetReference, status: "new", createdAt, updatedAt: createdAt },
          permissions: [],
        });
        await tables.createRow({
          databaseId: DATABASE_ID, tableId: "support_messages", rowId: ID.unique(),
          data: { ticketId: ticket.$id, senderType: "user", senderId: actorId, body: details, createdAt },
          permissions: [],
        });
        await saveSupportEvent(ticket.$id, "user", actorId, "ticket_created", "تم إنشاء تذكرة " + ticketNumber);
        return res.json({ ok: true, ticket });
      }
      const ticketId = String(message.ticketId || "");
      let ticket;
      try { ticket = await tables.getRow({ databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ticketId }); }
      catch { return res.json({ ok: false, error: "ticket-not-found" }, 404); }
      if (ticket.requesterId !== actorId) return res.json({ ok: false, error: "not-ticket-owner" }, 403);
      if (supportAction === "support-my-get") return res.json({ ok: true, ticket, messages: await getSupportMessages(ticketId) });
      const body = String(message.body || "").trim();
      if (!body || body.length > 4000) return res.json({ ok: false, error: "invalid-message" }, 400);
      const createdAt = supportNow();
      const created = await tables.createRow({
        databaseId: DATABASE_ID, tableId: "support_messages", rowId: ID.unique(),
        data: { ticketId, senderType: "user", senderId: actorId, body, createdAt }, permissions: [],
      });
      const previousStatus = ticket.status;
      const updated = await tables.updateRow({
        databaseId: DATABASE_ID, tableId: "support_tickets", rowId: ticketId,
        data: { status: "in_progress", updatedAt: createdAt },
      });
      await saveSupportEvent(ticketId, "user", actorId, "user_reply_sent", "رد المستخدم." + (previousStatus === "closed" ? " تمت إعادة فتح التذكرة." : ""));
      return res.json({ ok: true, message: created, ticket: updated });
    }

    // User-initiated messaging actions run with the function's scoped server key.
    // The caller identity is supplied by Appwrite from the authenticated execution session.
    if (message?.action === "start-conversation" || message?.action === "start-direct-conversation" || message?.action === "send-message") {
      const actorId = req.headers["x-appwrite-user-id"];
      if (!actorId) return res.json({ ok: false, error: "authentication-required" }, 401);

      const blocked = async (firstId, secondId) => {
        const [forward, reverse] = await Promise.all([
          tables.listRows({ databaseId: DATABASE_ID, tableId: "user_blocks", queries: [Query.equal("blockerId", [firstId]), Query.equal("blockedId", [secondId]), Query.limit(1)] }),
          tables.listRows({ databaseId: DATABASE_ID, tableId: "user_blocks", queries: [Query.equal("blockerId", [secondId]), Query.equal("blockedId", [firstId]), Query.limit(1)] }),
        ]);
        return forward.rows.length > 0 || reverse.rows.length > 0;
      };

      if (message.action === "start-direct-conversation") {
        const targetId = String(message.targetUserId || "");
        if (!targetId) return res.json({ ok: false, error: "recipient-required" }, 400);
        if (targetId === actorId) return res.json({ ok: false, error: "cannot-contact-self" }, 400);
        if (await blocked(actorId, targetId)) return res.json({ ok: false, error: "blocked-between-members" }, 403);

        // Store direct chats under a stable participant pair so both users reopen the same thread.
        const [firstId, secondId] = [actorId, targetId].sort();
        const existing = await tables.listRows({
          databaseId: DATABASE_ID,
          tableId: CONVERSATIONS_TABLE_ID,
          queries: [
            Query.equal("participantOneId", [firstId]),
            Query.equal("participantTwoId", [secondId]),
            Query.limit(1),
          ],
        });
        if (existing.rows[0]) return res.json({ ok: true, conversation: existing.rows[0], existing: true });

        const now = new Date().toISOString();
        const conversation = await tables.createRow({
          databaseId: DATABASE_ID,
          tableId: CONVERSATIONS_TABLE_ID,
          rowId: ID.unique(),
          data: {
            listingId: "direct",
            listingTitle: "محادثة مباشرة",
            participantIds: [firstId, secondId],
            participantOneId: firstId,
            participantTwoId: secondId,
            createdAt: now,
            updatedAt: now,
          },
          permissions: [
            Permission.read(Role.user(firstId)), Permission.read(Role.user(secondId)),
            Permission.update(Role.user(firstId)), Permission.update(Role.user(secondId)),
          ],
        });
        return res.json({ ok: true, conversation, existing: false });
      }

      if (message.action === "start-conversation") {
        const listingId = String(message.listingId || "");
        if (!listingId) return res.json({ ok: false, error: "listing-required" }, 400);
        const listing = await tables.getRow({ databaseId: DATABASE_ID, tableId: "listings", rowId: listingId });
        const ownerId = listing.ownerId;
        if (!ownerId || ownerId === actorId) return res.json({ ok: false, error: "cannot-contact-self" }, 400);
        if (listing.postType === "question") return res.json({ ok: false, error: "private-messaging-not-available-for-questions" }, 400);
        if (await blocked(actorId, ownerId)) return res.json({ ok: false, error: "blocked-between-members" }, 403);

        const existing = await tables.listRows({
          databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID,
          queries: [Query.equal("listingId", [listingId]), Query.limit(100)],
        });
        const match = existing.rows.find((row) => Array.isArray(row.participantIds) && row.participantIds.includes(actorId) && row.participantIds.includes(ownerId));
        if (match) return res.json({ ok: true, conversation: match, existing: true });

        const now = new Date().toISOString();
        const participants = [actorId, ownerId];
        const conversation = await tables.createRow({
          databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID, rowId: ID.unique(),
          data: { listingId, listingTitle: listing.title, participantIds: participants, participantOneId: actorId, participantTwoId: ownerId, createdAt: now, updatedAt: now },
          permissions: [
            Permission.read(Role.user(actorId)), Permission.read(Role.user(ownerId)),
            Permission.update(Role.user(actorId)), Permission.update(Role.user(ownerId)),
          ],
        });
        return res.json({ ok: true, conversation, existing: false });
      }

      if (message.action === "mark-delivered") {
        const messageId = String(message.messageId || "");
        if (!messageId) return res.json({ ok: false, error: "message-required" }, 400);
        const row = await tables.getRow({ databaseId: DATABASE_ID, tableId: MESSAGES_TABLE_ID, rowId: messageId });
        const conversation = await tables.getRow({ databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID, rowId: row.conversationId });
        const participants = Array.isArray(conversation.participantIds) ? conversation.participantIds : [conversation.participantOneId, conversation.participantTwoId].filter(Boolean);
        if (!participants.includes(actorId) || row.senderId === actorId) return res.json({ ok: false, error: "not-a-recipient" }, 403);
        if (!row.deliveredAt) await tables.updateRow({ databaseId: DATABASE_ID, tableId: MESSAGES_TABLE_ID, rowId: messageId, data: { deliveredAt: new Date().toISOString() } });
        return res.json({ ok: true });
      }

      if (message.action === "mark-read") {
        const conversationId = String(message.conversationId || "");
        if (!conversationId) return res.json({ ok: false, error: "conversation-required" }, 400);
        const conversation = await tables.getRow({ databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID, rowId: conversationId });
        const participants = Array.isArray(conversation.participantIds) ? conversation.participantIds : [conversation.participantOneId, conversation.participantTwoId].filter(Boolean);
        if (!participants.includes(actorId)) return res.json({ ok: false, error: "not-a-participant" }, 403);
        const unread = await tables.listRows({ databaseId: DATABASE_ID, tableId: MESSAGES_TABLE_ID, queries: [Query.equal("conversationId", [conversationId]), Query.notEqual("senderId", [actorId]), Query.limit(100)] });
        const readAt = new Date().toISOString();
        for (const row of unread.rows) {
          if (!row.readAt) await tables.updateRow({ databaseId: DATABASE_ID, tableId: MESSAGES_TABLE_ID, rowId: row.$id, data: { deliveredAt: row.deliveredAt || readAt, readAt } });
        }
        return res.json({ ok: true, read: unread.rows.length });
      }

      const conversationId = String(message.conversationId || "");
      const body = String(message.body || "").trim();
      if (!conversationId || body.length < 1 || body.length > 3000) return res.json({ ok: false, error: "invalid-message" }, 400);
      const conversation = await tables.getRow({ databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID, rowId: conversationId });
      const participants = Array.isArray(conversation.participantIds) ? conversation.participantIds : [conversation.participantOneId, conversation.participantTwoId].filter(Boolean);
      if (!participants.includes(actorId)) return res.json({ ok: false, error: "not-a-participant" }, 403);
      const otherParticipant = participants.find((id) => id !== actorId);
      if (!otherParticipant || await blocked(actorId, otherParticipant)) return res.json({ ok: false, error: "blocked-between-members" }, 403);
      const createdAt = new Date().toISOString();
      const created = await tables.createRow({
        databaseId: DATABASE_ID, tableId: MESSAGES_TABLE_ID, rowId: ID.unique(),
        data: { conversationId, senderId: actorId, body, createdAt },
        permissions: [
          ...participants.map((id) => Permission.read(Role.user(id))),
          Permission.update(Role.user(actorId)), Permission.delete(Role.user(actorId)),
        ],
      });
      await tables.updateRow({ databaseId: DATABASE_ID, tableId: CONVERSATIONS_TABLE_ID, rowId: conversationId, data: { updatedAt: createdAt } });
      await tables.createRow({
        databaseId: DATABASE_ID, tableId: "notifications", rowId: ID.unique(),
        data: { recipientId: otherParticipant, actorId, type: "message", title: "رسالة جديدة في سند", body: body.slice(0, 240), targetType: "conversation", targetId: conversationId, read: false, createdAt },
        permissions: [Permission.read(Role.user(otherParticipant)), Permission.update(Role.user(otherParticipant)), Permission.delete(Role.user(otherParticipant))],
      });
      return res.json({ ok: true, message: created });
    }

    const messageId = message?.$id;
    const conversationId = message?.conversationId;
    const senderId = message?.senderId;
    const listingId = message?.listingId;
    const replyOwnerId = message?.ownerId;
    const updatedQuestionId = message?.postType === "question" ? messageId : null;

    if (!messageId) return res.json({ ok: true, skipped: "not-a-supported-row" });

    const saveNotifications = async (recipients, input) => {
      for (const recipientId of recipients) {
        const duplicate = await tables.listRows({
          databaseId: DATABASE_ID, tableId: "notifications",
          queries: [Query.equal("recipientId", [recipientId]), Query.equal("actorId", [input.actorId || ""]),
            Query.equal("type", [input.type]), Query.equal("targetId", [input.targetId]), Query.equal("read", [false]), Query.limit(1)],
        });
        if (duplicate.rows.length) continue;
        await tables.createRow({
          databaseId: DATABASE_ID, tableId: "notifications", rowId: ID.unique(),
          data: { recipientId, actorId: input.actorId || "", type: input.type, title: input.title, body: input.body, targetType: input.targetType, targetId: input.targetId, read: false, createdAt: new Date().toISOString() },
          permissions: [Permission.read(Role.user(recipientId)), Permission.update(Role.user(recipientId)), Permission.delete(Role.user(recipientId))],
        });
      }
    };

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
      await saveNotifications(recipients, { actorId: replyOwnerId, type: "question_update", title: "تم تحديث سؤال تتابعه", body: "أجرى صاحب السؤال تحديثاً جديداً على منشوره في سند.", targetType: "listing", targetId: updatedQuestionId });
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

      await saveNotifications(recipients, { actorId: replyOwnerId, type: "question_answer", title: "إجابة جديدة على سؤال تتابعه", body: "أُضيفت إجابة جديدة إلى سؤال تتابعه في سند.", targetType: "listing", targetId: listingId });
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
    const detail = err?.message || String(err);
    error(detail);
    return res.json({ ok: false, error: "messaging-operation-failed", detail }, 500);
  }
};
