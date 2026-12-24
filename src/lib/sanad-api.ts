export type SanadConversationStart = { listingId: string };
export type SanadDirectConversationStart = { targetUserId: string };
export type SanadMessageInput = { body: string };

export type SanadReplyInput = { body: string };
export type SanadInteractionTarget = "listing" | "reply";
export type SanadReactionType = "like" | "endorse";

export type SanadListingInput = { kind: "request" | "offer"; postType?: "request" | "offer" | "question"; title: string; description: string; category: string; skills: string[]; city: string; remote: boolean; availability: string; terms: string };

export type AccessTokenProvider = () => Promise<string | null | undefined>;
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class SanadApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "SanadApiError";
    this.status = status;
    this.code = code;
  }
}

export function createSanadApiClient(options: {
  baseUrl: string;
  getAccessToken?: AccessTokenProvider;
  fetcher?: FetchLike;
  fallbackBaseUrls?: string[];
}) {
  const fetcher = options.fetcher || fetch;
  // Safe reads may fall back to the direct Worker if the Pages gateway is unreachable.
  let activeBaseUrl = options.baseUrl;

  async function request<T>(
    path: string,
    init: RequestInit & { idempotencyKey?: string; timeoutMs?: number } = {},
  ): Promise<T> {
    if (!options.baseUrl) throw new SanadApiError(0, "api_not_configured", "خدمة سند غير مهيأة بعد.");
    // Reject an insecure or malformed primary origin before obtaining a bearer token.
    try {
      const primary = new URL(options.baseUrl);
      if (primary.protocol !== "https:" && !(primary.protocol === "http:" && ["localhost", "127.0.0.1"].includes(primary.hostname))) throw new Error("insecure-api-url");
    } catch {
      throw new SanadApiError(0, "invalid_api_url", "عنوان خدمة سند غير صالح.");
    }
    const headers = new Headers(init.headers || {});
    headers.set("Accept", "application/json");
    if (typeof init.body === "string" && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (init.idempotencyKey) headers.set("Idempotency-Key", init.idempotencyKey);
    if (options.getAccessToken) {
      let token: string | null | undefined;
      try {
        token = await Promise.race([
          options.getAccessToken(),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("token-timeout")), 20000)),
        ]);
      } catch {
        throw new SanadApiError(0, "auth_token_timeout", "تعذر تجهيز جلسة الدخول في الوقت المحدد. تحقق من اتصالك ثم حاول مجدداً.");
      }
      if (token) headers.set("Authorization", "Bearer " + token);
    }

    const fetchInit: RequestInit = { ...init };
    delete (fetchInit as RequestInit & { idempotencyKey?: string; timeoutMs?: number }).idempotencyKey;
    delete (fetchInit as RequestInit & { timeoutMs?: number }).timeoutMs;
    const method = (init.method || "GET").toUpperCase();
    const canFailOver = method === "GET" || method === "HEAD";
    const candidates = [...new Set([activeBaseUrl, ...(canFailOver ? options.fallbackBaseUrls || [] : [])].filter(Boolean))];
    const timeoutMs = init.timeoutMs ?? 35000;
    let response: Response | undefined;
    let lastNetworkError: SanadApiError | undefined;

    for (const candidate of candidates) {
      let url: URL;
      try {
        const isHealthCheck = path === "/health" || path === "health";
        url = new URL(isHealthCheck ? "health" : "api", candidate.endsWith("/") ? candidate : candidate + "/");
        if (!isHealthCheck) url.searchParams.set("path", path.startsWith("/") ? path : "/" + path);
        if (url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) throw new Error("insecure-api-url");
      } catch {
        throw new SanadApiError(0, "invalid_api_url", "عنوان خدمة سند غير صالح.");
      }
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        response = await fetcher(url, { ...fetchInit, headers, signal: controller.signal, cache: "no-store", credentials: "omit" });
        if (canFailOver) activeBaseUrl = candidate;
        lastNetworkError = undefined;
        break;
      } catch {
        lastNetworkError = controller.signal.aborted
          ? new SanadApiError(0, "request_timeout", `استغرق طلب خدمة سند (${method} ${url.pathname}) وقتاً أطول من المتوقع. تحقق من الاتصال ثم حاول مجدداً.`)
          : new SanadApiError(0, "network_error", `تعذر الاتصال بخدمة سند (${method} ${url.pathname}). تحقق من اتصال الإنترنت.`);
        if (!canFailOver || candidate === candidates[candidates.length - 1]) throw lastNetworkError;
      } finally {
        clearTimeout(timeout);
      }
    }
    if (!response) throw lastNetworkError || new SanadApiError(0, "network_error", "تعذر الاتصال بخدمة سند.");

    let data: unknown = null;
    try { data = await response.json(); } catch { /* handled as an empty response */ }
    if (!response.ok) {
      const error = (data as { error?: { code?: unknown; message?: unknown } } | null)?.error || {};
      throw new SanadApiError(
        response.status,
        String(error.code || "request_failed"),
        String(error.message || "تعذر تنفيذ الطلب."),
      );
    }
    return data as T;
  }

  return {
    request,
    registerAccount: (input: { email: string; password: string; displayName: string }) =>
      request("/api/v1/auth/register", { method: "POST", body: JSON.stringify(input), timeoutMs: 30000 }),
    loginAccount: (input: { email: string; password: string }) =>
      request("/api/v1/auth/login", { method: "POST", body: JSON.stringify(input), timeoutMs: 30000 }),
    logoutAccount: () => request("/api/v1/auth/logout", { method: "POST", timeoutMs: 10000 }),
    health: () => request("/health", { timeoutMs: 10000 }),
    session: () => request("/api/v1/session"),
    getMyProfile: () => request("/api/v1/me/profile"),
    getProfile: (userId: string) => request("/api/v1/profiles/" + encodeURIComponent(userId)),
    getProfileByUsername: (username: string) => request("/api/v1/profiles/by-username/" + encodeURIComponent(username)),
    checkUsername: (username: string) => request("/api/v1/profiles/username-availability?username=" + encodeURIComponent(username)),
    updateProfile: (profile: Record<string, unknown>, idempotencyKey?: string) =>
      request("/api/v1/me/profile", { method: "PUT", body: JSON.stringify(profile), idempotencyKey }),
    listListings: (filters: { city?: string; ownerId?: string; status?: "open" | "completed"; postType?: "request" | "offer" | "question"; limit?: number; offset?: number } = {}) => {
      const query = new URLSearchParams();
      for (const [key, value] of Object.entries(filters)) if (value !== undefined && value !== "") query.set(key, String(value));
      const encoded = query.toString();
      return request("/api/v1/listings" + (encoded ? "?" + encoded : ""));
    },
    createListing: (listing: SanadListingInput) => request("/api/v1/listings", { method: "POST", body: JSON.stringify(listing) }),
    updateListingStatus: (listingId: string, status: "open" | "completed") => request("/api/v1/listings/" + encodeURIComponent(listingId) + "/status", { method: "PATCH", body: JSON.stringify({ status }) }),
    deleteListing: (listingId: string) => request("/api/v1/listings/" + encodeURIComponent(listingId), { method: "DELETE" }),
    updateListing: (listingId: string, patch: Partial<{ title: string; description: string; category: string; skills: string[]; city: string; remote: boolean; availability: string; terms: string }>) => request("/api/v1/listings/" + encodeURIComponent(listingId), { method: "PATCH", body: JSON.stringify(patch) }),
    listReplies: (listingId: string) => request("/api/v1/listings/" + encodeURIComponent(listingId) + "/replies"),
    listMemberReplies: (ownerId: string) => request("/api/v1/replies?ownerId=" + encodeURIComponent(ownerId)),
    createReply: (listingId: string, reply: SanadReplyInput) => request("/api/v1/listings/" + encodeURIComponent(listingId) + "/replies", { method: "POST", body: JSON.stringify(reply) }),
    getInteractionSummaries: (targetType: SanadInteractionTarget, targetIds: string[]) => request("/api/v1/interactions?targetType=" + encodeURIComponent(targetType) + "&targetIds=" + encodeURIComponent(targetIds.join(","))),
    toggleInteraction: (targetType: SanadInteractionTarget, targetId: string, reactionType: SanadReactionType) => request("/api/v1/interactions", { method: "POST", body: JSON.stringify({ targetType, targetId, reactionType }) }),
    getQuestionFollowSummaries: (listingIds: string[]) => request("/api/v1/question-follows?listingIds=" + encodeURIComponent(listingIds.join(","))),
    toggleQuestionFollow: (listingId: string) => request("/api/v1/question-follows/" + encodeURIComponent(listingId), { method: "POST" }),
    listConversations: () => request("/api/v1/conversations"),
    startConversation: (listingId: string) => request("/api/v1/conversations", { method: "POST", body: JSON.stringify({ listingId }) }),
    startDirectConversation: (targetUserId: string) => request("/api/v1/direct-conversations", { method: "POST", body: JSON.stringify({ targetUserId }) }),
    listMessages: (conversationId: string) => request("/api/v1/conversations/" + encodeURIComponent(conversationId) + "/messages"),
    listLatestMessages: (conversationIds: string[]) => request("/api/v1/messages/latest?conversationIds=" + encodeURIComponent(conversationIds.join(","))),
    pollUpdates: (since?: string) => request("/api/v1/updates" + (since ? "?since=" + encodeURIComponent(since) : "")),
    sendMessage: (conversationId: string, message: SanadMessageInput) => request("/api/v1/conversations/" + encodeURIComponent(conversationId) + "/messages", { method: "POST", body: JSON.stringify(message) }),
    markMessageDelivered: (messageId: string) => request("/api/v1/messages/" + encodeURIComponent(messageId) + "/delivered", { method: "POST" }),
    heartbeatPresence: () => request("/api/v1/me/presence", { method: "PUT" }),
    getPresence: (userIds: string[]) => request("/api/v1/presence?userIds=" + encodeURIComponent(userIds.join(","))),
    listNotifications: () => request("/api/v1/notifications"),
    createNotification: (notification: { recipientId: string; type: "profile_follow" | "social_like" | "social_comment" | "social_share" | "listing_like" | "reply_like" | "question_follow" | "question_answer" | "message"; targetType: "profile" | "social_post" | "listing" | "reply" | "conversation"; targetId: string; title: string; body: string }) => request("/api/v1/notifications", { method: "POST", body: JSON.stringify(notification) }),
    markNotificationRead: (notificationId: string) => request("/api/v1/notifications/" + encodeURIComponent(notificationId) + "/read", { method: "PATCH" }),
    markAllNotificationsRead: () => request("/api/v1/notifications/read-all", { method: "POST" }),
    listCollaborations: () => request("/api/v1/collaborations"),
    startCollaboration: (listingId: string) => request("/api/v1/collaborations", { method: "POST", body: JSON.stringify({ listingId }) }),
    updateCollaborationStatus: (collaborationId: string, status: "proposed" | "in_progress" | "completed" | "cancelled") => request("/api/v1/collaborations/" + encodeURIComponent(collaborationId) + "/status", { method: "PATCH", body: JSON.stringify({ status }) }),
    submitCollaborationReview: (collaborationId: string, review: { rating: number; comment?: string }) => request("/api/v1/collaborations/" + encodeURIComponent(collaborationId) + "/reviews", { method: "POST", body: JSON.stringify(review) }),
    getMemberRating: (userId: string) => request("/api/v1/profiles/" + encodeURIComponent(userId) + "/rating"),
    listMyBlocks: () => request("/api/v1/me/blocks"),
    blockMember: (userId: string) => request("/api/v1/blocks/" + encodeURIComponent(userId), { method: "POST" }),
    unblockMember: (userId: string) => request("/api/v1/blocks/" + encodeURIComponent(userId), { method: "DELETE" }),
    createSupportTicket: (ticket: { category: "report" | "complaint" | "technical" | "suggestion"; subject: string; details: string; targetReference?: string }) => request("/api/v1/support/tickets", { method: "POST", body: JSON.stringify(ticket) }),
    listMySupportTickets: () => request("/api/v1/support/tickets"),
    getMySupportTicket: (ticketId: string) => request("/api/v1/support/tickets/" + encodeURIComponent(ticketId)),
    replyToMySupportTicket: (ticketId: string, body: string) => request("/api/v1/support/tickets/" + encodeURIComponent(ticketId) + "/messages", { method: "POST", body: JSON.stringify({ body }) }),
    adminLogin: (password: string) => request("/api/v1/admin/login", { method: "POST", body: JSON.stringify({ password }) }),
    adminListTickets: (adminToken: string) => request("/api/v1/admin/tickets/list", { method: "POST", body: JSON.stringify({ adminToken }) }),
    adminGetTicket: (adminToken: string, ticketId: string) => request("/api/v1/admin/tickets/get", { method: "POST", body: JSON.stringify({ adminToken, ticketId }) }),
    adminUpdateTicketStatus: (adminToken: string, ticketId: string, status: "new" | "in_progress" | "waiting_user" | "resolved" | "closed") => request("/api/v1/admin/tickets/status", { method: "POST", body: JSON.stringify({ adminToken, ticketId, status }) }),
    adminReplyTicket: (adminToken: string, ticketId: string, body: string) => request("/api/v1/admin/tickets/reply", { method: "POST", body: JSON.stringify({ adminToken, ticketId, body }) }),
    adminListUsers: (adminToken: string) => request("/api/v1/admin/users", { method: "POST", body: JSON.stringify({ adminToken }) }),
    listSocialPosts: (filters: { ownerId?: string; limit?: number; offset?: number } = {}) => { const query = new URLSearchParams(); for (const [key,value] of Object.entries(filters)) if(value!==undefined&&value!=="") query.set(key,String(value)); const encoded=query.toString(); return request("/api/v1/social/posts"+(encoded?"?"+encoded:"")); },
    search: (query: string, type: "all" | "users" | "listings" | "posts" = "all") => request("/api/v1/search?q=" + encodeURIComponent(query) + "&type=" + type),
    getSocialFeed: (limit = 30, offset = 0) => request("/api/v1/feed/social?limit=" + limit + "&offset=" + offset),
    getListingFeed: (limit = 30, offset = 0) => request("/api/v1/feed/listings?limit=" + limit + "&offset=" + offset),
    getCommunityFeed: (limit = 30, offset = 0) => request("/api/v1/feed/community?limit=" + limit + "&offset=" + offset),
    getProfileMatches: () => request("/api/v1/me/matches"),
    getListingMatches: (listingId: string) => request("/api/v1/listings/" + encodeURIComponent(listingId) + "/matches"),
    getMemberSuggestions: () => request("/api/v1/me/suggestions"),
    getFeedContext: () => request("/api/v1/me/feed-context"),
    recordFeedEvent: (event: { eventType: "impression" | "like" | "comment" | "share" | "follow" | "open"; targetType: "listing" | "social_post" | "reply"; targetId: string; ownerId?: string; city?: string; topics?: string[] }) => request("/api/v1/feed/events", { method: "POST", body: JSON.stringify(event) }),
    recordContentView: (view: { targetType: "social_post" | "listing"; targetId: string; ownerId: string; source?: "home_feed" | "community_feed" | "profile" | "listing_detail" | "search" | "other" }) => request("/api/v1/content-views", { method: "POST", body: JSON.stringify(view) }),
    listOwnedContentViews: () => request("/api/v1/me/content-views"),
    getMemberInsights: () => request("/api/v1/me/insights"),
    createMediaUploadIntent: (input: { purpose: "post" | "avatar" | "cover"; contentType: string; sizeBytes: number }) => request("/api/v1/media/upload-intents", { method: "POST", body: JSON.stringify(input) }),
    uploadMedia: async (uploadUrl: string, file: Blob): Promise<void> => {
      let signedUrl: URL;
      try {
        signedUrl = new URL(uploadUrl);
        if (signedUrl.protocol !== "https:") throw new Error("insecure-upload-url");
      } catch {
        throw new SanadApiError(0, "invalid_upload_url", "عنوان رفع الملف غير صالح.");
      }
      let response: Response;
      try {
        // B2 presigned URLs are self-authenticating; never attach the Firebase bearer token.
        response = await fetcher(signedUrl, {
          method: "PUT",
          headers: { "Content-Type": file.type },
          body: file,
          cache: "no-store",
          credentials: "omit",
        });
      } catch {
        throw new SanadApiError(0, "media_upload_network_error", "تعذر الاتصال بمخزن الصور.");
      }
      if (!response.ok) {
        throw new SanadApiError(response.status, "media_upload_failed", "تعذر رفع الملف إلى مخزن الصور.");
      }
    },
    getMediaView: (key: string) => request("/api/v1/media/view?key=" + encodeURIComponent(key)),
    attachAvatar: (intentId: string) => request("/api/v1/me/media/avatar", { method: "POST", body: JSON.stringify({ intentId }) }),
    attachCover: (intentId: string) => request("/api/v1/me/media/cover", { method: "POST", body: JSON.stringify({ intentId }) }),
    removeAvatar: () => request("/api/v1/me/media/avatar", { method: "DELETE" }),
    removeCover: () => request("/api/v1/me/media/cover", { method: "DELETE" }),
    createSocialPost: (body: string, mediaIntentIds: string[] = []) => request("/api/v1/social/posts", { method: "POST", body: JSON.stringify({ body, mediaIntentIds }) }),
    updateSocialPost: (postId: string, body: string) => request("/api/v1/social/posts/" + encodeURIComponent(postId), { method: "PATCH", body: JSON.stringify({ body }) }),
    deleteSocialPost: (postId: string) => request("/api/v1/social/posts/" + encodeURIComponent(postId), { method: "DELETE" }),
    shareSocialPost: (postId: string, caption = "") => request("/api/v1/social/posts/" + encodeURIComponent(postId) + "/share", { method: "POST", body: JSON.stringify({ caption }) }),
    toggleSocialLike: (postId: string) => request("/api/v1/social/posts/" + encodeURIComponent(postId) + "/like", { method: "POST" }),
    getSocialCounts: (postIds: string[]) => request("/api/v1/social/counts?postIds=" + encodeURIComponent(postIds.join(","))),
    listSocialComments: (postId: string) => request("/api/v1/social/posts/" + encodeURIComponent(postId) + "/comments"),
    addSocialComment: (postId: string, body: string) => request("/api/v1/social/posts/" + encodeURIComponent(postId) + "/comments", { method: "POST", body: JSON.stringify({ body }) }),
    toggleSocialFollow: (ownerId: string) => request("/api/v1/social/follows/" + encodeURIComponent(ownerId), { method: "POST" }),
    getSocialFollowState: (ownerId: string) => request("/api/v1/social/profiles/" + encodeURIComponent(ownerId) + "/follow-state"),
    listSocialFollowMembers: (ownerId: string, kind: "followers" | "following" = "followers") => request("/api/v1/social/profiles/" + encodeURIComponent(ownerId) + "/members?kind=" + kind),
    setPinnedSocialPost: (postId: string) => request("/api/v1/me/pinned-post", { method: "PUT", body: JSON.stringify({ postId }) }),
  };
}
