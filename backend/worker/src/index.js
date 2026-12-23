import { verifyFirebaseIdToken } from "./auth.js";
import { createD1Store } from "./d1.js";
import { bearerToken, buildCorsHeaders, errorResponse, jsonResponse, parseAllowedOrigins } from "./http.js";
import { normalizeUsername, validateUsername } from "./username.js";
import { enforceIpRateLimit, enforceUserRateLimit } from "./rate-limit.js";

const DEFAULT_ALLOWED_ORIGINS = ["https://snforem-cpu.github.io"];
const MAX_PROFILE_BODY_BYTES = 16 * 1024;

function serializePublicProfile(row) {
  if (!row) return null;
  return {
    $id: row.id,
    $createdAt: row.created_at,
    $updatedAt: row.updated_at || null,
    userId: row.user_id,
    username: row.username || "",
    displayName: row.display_name || "عضو سند",
    bio: row.bio || "",
    city: row.city || "",
    interests: row.interests || "",
    website: row.website || "",
    avatarId: row.avatar_id || "",
    coverId: row.cover_id || "",
    pinnedPostId: row.pinned_post_id || "",
  };
}

function rateLimitResponse(result, cors) {
  if (result.allowed) return null;
  const response = errorResponse("rate_limited", "تم تجاوز عدد الطلبات المسموح مؤقتاً. حاول بعد قليل.", 429, cors);
  response.headers.set("Retry-After", String(result.retryAfterSeconds));
  return response;
}

async function authenticate(request, env) {
  const token = bearerToken(request);
  if (!token) return { ok: false, unavailable: false };
  if (!env.FIREBASE_PROJECT_ID) return { ok: false, unavailable: true };
  const result = await verifyFirebaseIdToken(token, env.FIREBASE_PROJECT_ID);
  if (!result.ok) return { ok: false, unavailable: result.reason === "provider_unavailable" };
  return { ok: true, identity: result.identity };
}

async function readJson(request) {
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_PROFILE_BODY_BYTES) return { ok: false, tooLarge: true };
  try {
    const value = text ? JSON.parse(text) : {};
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false };
    return { ok: true, value };
  } catch {
    return { ok: false };
  }
}

function boundedText(value, maxLength, fallback = "") {
  const text = value === undefined || value === null ? fallback : String(value);
  return text.trim().slice(0, maxLength);
}


const MAX_LISTING_BODY_BYTES = 24 * 1024;
function serializeListing(row) { return { $id: row.id, $createdAt: row.created_at, $updatedAt: row.updated_at || null, ownerId: row.owner_id, ownerName: row.owner_name || "عضو سند", kind: row.kind, postType: row.post_type || row.kind, title: row.title, description: row.description, category: row.category, skills: safeJsonArray(row.skills_json), city: row.city, remote: Boolean(row.remote), availability: row.availability, terms: row.terms, createdAt: row.created_at_value, status: row.status }; }
function safeJsonArray(value) { try { const parsed = JSON.parse(value || "[]"); return Array.isArray(parsed) ? parsed : []; } catch { return []; } }
async function readListingJson(request) { const text = await request.text(); if (new TextEncoder().encode(text).length > MAX_LISTING_BODY_BYTES) return { ok: false, tooLarge: true }; try { const value = text ? JSON.parse(text) : {}; return value && typeof value === "object" && !Array.isArray(value) ? { ok: true, value } : { ok: false }; } catch { return { ok: false }; } }
function validateListingInput(body) {
 const kind=String(body.kind||""),postType=String(body.postType||kind),limits={title:160,description:5000,category:100,city:100,availability:120,terms:500};
 const fields=Object.fromEntries(Object.entries(limits).map(([key,max])=>[key,boundedText(body[key],max)]));
 if(!["request","offer"].includes(kind)||!["request","offer","question"].includes(postType))return{ok:false,code:"invalid_listing_type",message:"نوع المساهمة غير صالح."};
 if(Object.entries(limits).some(([key,max])=>String(body[key]??"").length>max))return{ok:false,code:"listing_field_too_long",message:"أحد حقول المساهمة تجاوز الحد المسموح."};
 if(Object.values(fields).some(value=>!value))return{ok:false,code:"listing_fields_required",message:"يرجى استكمال عنوان المساهمة ووصفها ومجالها والمدينة والتوفر وشروط التعاون."};
 if(typeof body.remote!=="boolean")return{ok:false,code:"invalid_remote_value",message:"يرجى تحديد ما إذا كان التعاون عن بُعد."};
 if(!Array.isArray(body.skills)||body.skills.length>30||body.skills.some(skill=>typeof skill!=="string"||!skill.trim()||skill.length>80))return{ok:false,code:"invalid_skills",message:"قائمة المهارات غير صالحة."};
 return{ok:true,value:{kind,postType,...fields,remote:body.remote,skills:[...new Set(body.skills.map(skill=>skill.trim()))]}};
}
async function createListing(store,identity,body){const checked=validateListingInput(body);if(!checked.ok)return{status:400,body:{ok:false,error:{code:checked.code,message:checked.message}}};const profile=await store.first("SELECT display_name FROM user_profiles WHERE user_id = ? LIMIT 1",[identity.uid]);const now=new Date().toISOString(),id=crypto.randomUUID(),v=checked.value;await store.run("INSERT INTO listings(id,owner_id,owner_name,post_type,kind,title,description,category,skills_json,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'open')",[id,identity.uid,profile?.display_name||identity.name||"عضو سند",v.postType,v.kind,v.title,v.description,v.category,JSON.stringify(v.skills),v.city,v.remote?1:0,v.availability,v.terms,now]);return{status:201,body:{ok:true,listing:serializeListing(await store.first("SELECT * FROM listings WHERE id = ? LIMIT 1",[id]))}};}
async function listListings(store,url,viewerId=""){const rawLimit=Number(url.searchParams.get("limit")||30),rawOffset=Number(url.searchParams.get("offset")||0),limit=Number.isInteger(rawLimit)?Math.min(50,Math.max(1,rawLimit)):30,offset=Number.isInteger(rawOffset)?Math.min(5000,Math.max(0,rawOffset)):0;const conditions=[],params=[],status=url.searchParams.get("status"),city=boundedText(url.searchParams.get("city"),100),postType=url.searchParams.get("postType");if(status==="open"||status==="completed"){conditions.push("l.status = ?");params.push(status);}if(city){conditions.push("l.city = ? COLLATE NOCASE");params.push(city);}if(["request","offer","question"].includes(postType)){if(postType==="question"){conditions.push("l.post_type = ?");params.push(postType);}else{conditions.push("(l.post_type = ? OR (l.post_type IS NULL AND l.kind = ?))");params.push(postType,postType);}}if(viewerId){conditions.push("NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = l.owner_id) OR (b.blocker_id = l.owner_id AND b.blocked_id = ?))");params.push(viewerId,viewerId);}const where=conditions.length?" WHERE "+conditions.join(" AND "):"";const rows=await store.all("SELECT l.* FROM listings l"+where+" ORDER BY l.created_at DESC,l.id DESC LIMIT ? OFFSET ?",[...params,limit,offset]);return{listings:rows.map(serializeListing),limit,offset};}
async function setListingStatus(store,identity,listingId,status){if(status!=="open"&&status!=="completed")return{status:400,body:{ok:false,error:{code:"invalid_listing_status",message:"حالة المساهمة غير صالحة."}}};const existing=await store.first("SELECT * FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!existing)return{status:404,body:{ok:false,error:{code:"not_found",message:"المساهمة غير موجودة."}}};if(existing.owner_id!==identity.uid)return{status:403,body:{ok:false,error:{code:"forbidden",message:"لا يمكنك تغيير حالة مساهمة لا تملكها."}}};await store.run("UPDATE listings SET status = ?,updated_at = ? WHERE id = ? AND owner_id = ?",[status,new Date().toISOString(),listingId,identity.uid]);return{status:200,body:{ok:true,listing:serializeListing(await store.first("SELECT * FROM listings WHERE id = ? LIMIT 1",[listingId]))}};}

async function getProfileByUsername(store, username) {
  const current = await store.first(
    "SELECT * FROM user_profiles WHERE username = ? COLLATE NOCASE LIMIT 1",
    [username],
  );
  if (current) return { row: current, matchedAlias: false };
  const alias = await store.first(
    "SELECT user_id FROM username_aliases WHERE username = ? COLLATE NOCASE LIMIT 1",
    [username],
  );
  if (!alias) return { row: null, matchedAlias: false };
  const row = await store.first("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [alias.user_id]);
  return { row, matchedAlias: Boolean(row) };
}

async function updateOwnProfile(store, identity, body) {
  const existing = await store.first("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [identity.uid]);
  const username = normalizeUsername(body.username ?? existing?.username ?? "");
  if (!validateUsername(username)) {
    return { status: 400, body: { ok: false, error: { code: "invalid_username", message: "اسم المستخدم يجب أن يبدأ بحرف إنجليزي ويتكون من 3 إلى 24 حرفاً أو رقماً أو _." } } };
  }

  const reservation = await store.first("SELECT user_id FROM username_reservations WHERE username = ? LIMIT 1", [username]);
  const currentOwner = await store.first("SELECT user_id FROM user_profiles WHERE username = ? COLLATE NOCASE LIMIT 1", [username]);
  const aliasOwner = await store.first("SELECT user_id FROM username_aliases WHERE username = ? COLLATE NOCASE LIMIT 1", [username]);
  for (const owner of [reservation?.user_id, currentOwner?.user_id, aliasOwner?.user_id]) {
    if (owner && owner !== identity.uid) {
      return { status: 409, body: { ok: false, error: { code: "username_taken", message: "اسم المستخدم مستخدم أو محجوز بالفعل." } } };
    }
  }

  const displayName = boundedText(body.displayName, 80, existing?.display_name || identity.name || "عضو سند");
  const bio = boundedText(body.bio, 500, existing?.bio || "");
  const city = boundedText(body.city, 100, existing?.city || "");
  const interests = boundedText(body.interests, 500, existing?.interests || "");
  const website = boundedText(body.website, 200, existing?.website || "");
  if (!displayName) {
    return { status: 400, body: { ok: false, error: { code: "invalid_display_name", message: "يرجى إدخال الاسم المعروض." } } };
  }
  if (String(body.displayName ?? existing?.display_name ?? identity.name ?? "").length > 80 ||
      String(body.bio ?? existing?.bio ?? "").length > 500 ||
      String(body.city ?? existing?.city ?? "").length > 100 ||
      String(body.interests ?? existing?.interests ?? "").length > 500 ||
      String(body.website ?? existing?.website ?? "").length > 200) {
    return { status: 400, body: { ok: false, error: { code: "profile_field_too_long", message: "أحد حقول الملف الشخصي تجاوز الحد المسموح." } } };
  }

  const now = new Date().toISOString();
  const operations = [];
  const oldUsername = existing?.username ? normalizeUsername(existing.username) : "";
  if (oldUsername && oldUsername !== username) {
    const oldReservation = await store.first("SELECT user_id FROM username_reservations WHERE username = ? LIMIT 1", [oldUsername]);
    const oldAlias = await store.first("SELECT user_id FROM username_aliases WHERE username = ? COLLATE NOCASE LIMIT 1", [oldUsername]);
    if ((oldReservation && oldReservation.user_id !== identity.uid) || (oldAlias && oldAlias.user_id !== identity.uid)) {
      return { status: 409, body: { ok: false, error: { code: "username_reservation_conflict", message: "تعذر الاحتفاظ باسم المستخدم السابق." } } };
    }
    if (oldReservation) {
      operations.push({
        sql: "UPDATE username_reservations SET reservation_type = 'alias' WHERE username = ? AND user_id = ?",
        params: [oldUsername, identity.uid],
      });
    } else {
      operations.push({
        sql: "INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,'alias')",
        params: [oldUsername, identity.uid],
      });
    }
    operations.push({
      sql: "INSERT INTO username_aliases(id,username,user_id,created_at_value) VALUES(?,?,?,?) ON CONFLICT(username) DO NOTHING",
      params: [crypto.randomUUID(), oldUsername, identity.uid, now],
    });
  }

  if (reservation?.user_id === identity.uid) {
    operations.push({
      sql: "UPDATE username_reservations SET reservation_type = 'current' WHERE username = ? AND user_id = ?",
      params: [username, identity.uid],
    });
  } else {
    operations.push({
      sql: "INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,'current')",
      params: [username, identity.uid],
    });
  }

  const upsertProfileSql =
    "INSERT INTO user_profiles(" +
    "id,user_id,username,display_name,bio,city,interests,website,avatar_id,cover_id,email,phone,pinned_post_id,updated_at" +
    ") VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) " +
    "ON CONFLICT(user_id) DO UPDATE SET " +
    "username=excluded.username,display_name=excluded.display_name,bio=excluded.bio," +
    "city=excluded.city,interests=excluded.interests,website=excluded.website," +
    "email=excluded.email,updated_at=excluded.updated_at";
  operations.push({
    sql: upsertProfileSql,
    params: [
      identity.uid,
      identity.uid,
      username,
      displayName,
      bio,
      city,
      interests,
      website,
      existing?.avatar_id || "",
      existing?.cover_id || "",
      identity.email || existing?.email || "",
      existing?.phone || null,
      existing?.pinned_post_id || null,
      now,
    ],
  });

  try {
    await store.batch(operations);
  } catch (error) {
    if (String(error?.message || "").includes("UNIQUE constraint failed")) {
      return { status: 409, body: { ok: false, error: { code: "username_taken", message: "اسم المستخدم مستخدم أو محجوز بالفعل." } } };
    }
    throw error;
  }
  const saved = await store.first("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [identity.uid]);
  return { status: 200, body: { ok: true, profile: serializePublicProfile(saved) } };
}

export async function handleRequest(request, env = {}) {
  const origin = request.headers.get("Origin") || "";
  const configuredOrigins = parseAllowedOrigins(env.ALLOWED_ORIGINS);
  const allowedOrigins = configuredOrigins.length ? configuredOrigins : DEFAULT_ALLOWED_ORIGINS;
  const cors = buildCorsHeaders(origin, allowedOrigins);

  if (request.method === "OPTIONS") {
    if (origin && !allowedOrigins.includes(origin)) {
      return errorResponse("origin_not_allowed", "مصدر الطلب غير مسموح.", 403, cors);
    }
    return new Response(null, { status: 204, headers: cors });
  }
  if (origin && !allowedOrigins.includes(origin)) {
    return errorResponse("origin_not_allowed", "مصدر الطلب غير مسموح.", 403, cors);
  }
  if (!env.DB) return errorResponse("database_unavailable", "الخدمة غير متاحة مؤقتاً.", 503, cors);

  const store = createD1Store(env.DB);
  const url = new URL(request.url);
  const path = url.pathname.replace(new RegExp("/+$"), "") || "/";

  try {
    if (request.method === "GET" && path === "/health") {
      await store.first("SELECT 1 AS ok");
      return jsonResponse({ ok: true, service: "sanad-api", version: "v1" }, 200, cors);
    }

    if (request.method === "GET" && path === "/api/v1/session") {
      const ipLimit = await enforceIpRateLimit(store, request, "session", 60, 60_000);
      const ipLimited = rateLimitResponse(ipLimit, cors);
      if (ipLimited) return ipLimited;
      const auth = await authenticate(request, env);
      if (!auth.ok) {
        return errorResponse(auth.unavailable ? "auth_provider_unavailable" : "unauthenticated",
          auth.unavailable ? "خدمة تسجيل الدخول غير متاحة مؤقتاً." : "يرجى تسجيل الدخول أولاً.",
          auth.unavailable ? 503 : 401, cors);
      }
      const userLimit = await enforceUserRateLimit(store, auth.identity.uid, "session", 120, 60_000);
      const userLimited = rateLimitResponse(userLimit, cors);
      if (userLimited) return userLimited;
      const profile = await store.first("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [auth.identity.uid]);
      return jsonResponse({
        ok: true,
        identity: { $id: auth.identity.uid, email: auth.identity.email, name: auth.identity.name },
        profile: serializePublicProfile(profile),
      }, 200, cors);
    }

    if (request.method === "GET" && path === "/api/v1/profiles/username-availability") {
      const ipLimit = await enforceIpRateLimit(store, request, "username-availability", 60, 60_000);
      const ipLimited = rateLimitResponse(ipLimit, cors);
      if (ipLimited) return ipLimited;
      const auth = await authenticate(request, env);
      if (!auth.ok) {
        return errorResponse(auth.unavailable ? "auth_provider_unavailable" : "unauthenticated",
          auth.unavailable ? "خدمة تسجيل الدخول غير متاحة مؤقتاً." : "يرجى تسجيل الدخول أولاً.",
          auth.unavailable ? 503 : 401, cors);
      }
      const userLimit = await enforceUserRateLimit(store, auth.identity.uid, "username-availability", 30, 60_000);
      const userLimited = rateLimitResponse(userLimit, cors);
      if (userLimited) return userLimited;
      const username = normalizeUsername(url.searchParams.get("username") || "");
      if (!validateUsername(username)) return jsonResponse({ ok: true, valid: false, available: false }, 200, cors);
      const reservation = await store.first("SELECT user_id FROM username_reservations WHERE username = ? LIMIT 1", [username]);
      const current = await store.first("SELECT user_id FROM user_profiles WHERE username = ? COLLATE NOCASE LIMIT 1", [username]);
      const alias = await store.first("SELECT user_id FROM username_aliases WHERE username = ? COLLATE NOCASE LIMIT 1", [username]);
      const owners = [reservation?.user_id, current?.user_id, alias?.user_id].filter(Boolean);
      const available = owners.every(owner => owner === auth.identity.uid);
      return jsonResponse({ ok: true, valid: true, available }, 200, cors);
    }

    if (request.method === "GET" && path.startsWith("/api/v1/profiles/by-username/")) {
      const ipLimit = await enforceIpRateLimit(store, request, "public-profile", 120, 60_000);
      const ipLimited = rateLimitResponse(ipLimit, cors);
      if (ipLimited) return ipLimited;
      let decodedUsername;
      try {
        decodedUsername = decodeURIComponent(path.slice("/api/v1/profiles/by-username/".length));
      } catch {
        return errorResponse("invalid_username", "اسم المستخدم غير صالح.", 400, cors);
      }
      const username = normalizeUsername(decodedUsername);
      if (!validateUsername(username)) return errorResponse("invalid_username", "اسم المستخدم غير صالح.", 400, cors);
      const result = await getProfileByUsername(store, username);
      if (!result.row) return errorResponse("not_found", "الملف الشخصي غير موجود.", 404, cors);
      return jsonResponse({ ok: true, profile: serializePublicProfile(result.row), matchedAlias: result.matchedAlias }, 200, cors);
    }

    if (request.method === "GET" && path.startsWith("/api/v1/profiles/")) {
      const ipLimit = await enforceIpRateLimit(store, request, "public-profile", 120, 60_000);
      const ipLimited = rateLimitResponse(ipLimit, cors);
      if (ipLimited) return ipLimited;
      let userId;
      try {
        userId = decodeURIComponent(path.slice("/api/v1/profiles/".length));
      } catch {
        return errorResponse("not_found", "الملف الشخصي غير موجود.", 404, cors);
      }
      if (!userId || userId.includes("/")) return errorResponse("not_found", "الملف الشخصي غير موجود.", 404, cors);
      const profile = await store.first("SELECT * FROM user_profiles WHERE user_id = ? LIMIT 1", [userId]);
      if (!profile) return errorResponse("not_found", "الملف الشخصي غير موجود.", 404, cors);
      return jsonResponse({ ok: true, profile: serializePublicProfile(profile) }, 200, cors);
    }

    if (request.method === "PUT" && path === "/api/v1/me/profile") {
      const ipLimit = await enforceIpRateLimit(store, request, "profile-update", 30, 60_000);
      const ipLimited = rateLimitResponse(ipLimit, cors);
      if (ipLimited) return ipLimited;
      const auth = await authenticate(request, env);
      if (!auth.ok) {
        return errorResponse(auth.unavailable ? "auth_provider_unavailable" : "unauthenticated",
          auth.unavailable ? "خدمة تسجيل الدخول غير متاحة مؤقتاً." : "يرجى تسجيل الدخول أولاً.",
          auth.unavailable ? 503 : 401, cors);
      }
      const userLimit = await enforceUserRateLimit(store, auth.identity.uid, "profile-update", 10, 60_000);
      const userLimited = rateLimitResponse(userLimit, cors);
      if (userLimited) return userLimited;
      const parsed = await readJson(request);
      if (!parsed.ok) {
        return errorResponse(parsed.tooLarge ? "request_too_large" : "invalid_json",
          parsed.tooLarge ? "حجم الطلب أكبر من المسموح." : "صيغة البيانات غير صالحة.",
          parsed.tooLarge ? 413 : 400, cors);
      }
      const result = await updateOwnProfile(store, auth.identity, parsed.value);
      return jsonResponse(result.body, result.status, cors);
    }


    if (request.method === "GET" && path === "/api/v1/listings") {
      const limited = rateLimitResponse(await enforceIpRateLimit(store, request, "public-listings", 120, 60_000), cors); if (limited) return limited;
      let viewerId = ""; if (bearerToken(request)) { const auth = await authenticate(request, env); if (!auth.ok) return errorResponse("unauthenticated", "انتهت جلسة الدخول. يرجى تسجيل الدخول مجدداً.", 401, cors); viewerId = auth.identity.uid; }
      return jsonResponse({ ok: true, ...await listListings(store, url, viewerId) }, 200, cors);
    }
    if (request.method === "POST" && path === "/api/v1/listings") {
      const limited = rateLimitResponse(await enforceIpRateLimit(store, request, "create-listing", 20, 60_000), cors); if (limited) return limited;
      const auth = await authenticate(request, env); if (!auth.ok) return errorResponse(auth.unavailable ? "auth_provider_unavailable" : "unauthenticated", auth.unavailable ? "خدمة تسجيل الدخول غير متاحة مؤقتاً." : "يرجى تسجيل الدخول أولاً.", auth.unavailable ? 503 : 401, cors);
      const userLimited = rateLimitResponse(await enforceUserRateLimit(store, auth.identity.uid, "create-listing", 10, 60_000), cors); if (userLimited) return userLimited;
      const parsed = await readListingJson(request); if (!parsed.ok) return errorResponse(parsed.tooLarge ? "request_too_large" : "invalid_json", parsed.tooLarge ? "حجم الطلب أكبر من المسموح." : "صيغة البيانات غير صالحة.", parsed.tooLarge ? 413 : 400, cors);
      const result = await createListing(store, auth.identity, parsed.value); return jsonResponse(result.body, result.status, cors);
    }
    if (request.method === "PATCH" && path.startsWith("/api/v1/listings/") && path.endsWith("/status")) {
      const ipLimited = rateLimitResponse(await enforceIpRateLimit(store, request, "listing-status", 30, 60_000), cors); if (ipLimited) return ipLimited;
      const listingId = path.slice("/api/v1/listings/".length, -7); if (!listingId || listingId.includes("/")) return errorResponse("not_found", "المساهمة غير موجودة.", 404, cors);
      const auth = await authenticate(request, env); if (!auth.ok) return errorResponse(auth.unavailable ? "auth_provider_unavailable" : "unauthenticated", auth.unavailable ? "خدمة تسجيل الدخول غير متاحة مؤقتاً." : "يرجى تسجيل الدخول أولاً.", auth.unavailable ? 503 : 401, cors);
      const userLimited = rateLimitResponse(await enforceUserRateLimit(store, auth.identity.uid, "listing-status", 10, 60_000), cors); if (userLimited) return userLimited;
      const parsed = await readListingJson(request); if (!parsed.ok) return errorResponse(parsed.tooLarge ? "request_too_large" : "invalid_json", parsed.tooLarge ? "حجم الطلب أكبر من المسموح." : "صيغة البيانات غير صالحة.", parsed.tooLarge ? 413 : 400, cors);
      let decodedId; try { decodedId = decodeURIComponent(listingId); } catch { return errorResponse("not_found", "المساهمة غير موجودة.", 404, cors); }
      const result = await setListingStatus(store, auth.identity, decodedId, parsed.value.status); return jsonResponse(result.body, result.status, cors);
    }

    return errorResponse("not_found", "المسار غير موجود.", 404, cors);
  } catch {
    return errorResponse("internal_error", "حدث خطأ مؤقت. حاول مرة أخرى.", 500, cors);
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
