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


const MAX_REPLY_BODY_LENGTH = 2000;
function serializeReply(row){return{$id:row.id,$createdAt:row.created_at,listingId:row.listing_id,ownerId:row.owner_id,ownerName:row.owner_name||"عضو سند",body:row.body,createdAt:row.created_at_value};}
async function getOptionalViewer(request,env){if(!bearerToken(request))return{ok:true,uid:""};const auth=await authenticate(request,env);return auth.ok?{ok:true,uid:auth.identity.uid}:{ok:false};}
async function isBlockedBetween(store,firstId,secondId){if(!firstId||!secondId||firstId===secondId)return false;return Boolean(await store.first("SELECT id FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?) LIMIT 1",[firstId,secondId,secondId,firstId]));}
async function listReplies(store,listingId,viewerId){const parent=await store.first("SELECT id FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!parent)return{status:404,body:{ok:false,error:{code:"not_found",message:"السؤال غير موجود."}}};const rows=await store.all("SELECT r.* FROM replies r WHERE r.listing_id = ? AND (? = '' OR NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id = ? AND b.blocked_id = r.owner_id) OR (b.blocker_id = r.owner_id AND b.blocked_id = ?))) ORDER BY r.created_at ASC,r.id ASC LIMIT 100",[listingId,viewerId,viewerId,viewerId]);return{status:200,body:{ok:true,replies:rows.map(serializeReply)}};}
async function createReply(store,identity,listingId,body){const parent=await store.first("SELECT id,owner_id,post_type FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!parent)return{status:404,body:{ok:false,error:{code:"not_found",message:"السؤال غير موجود."}}};if(parent.post_type!=="question")return{status:400,body:{ok:false,error:{code:"reply_target_not_question",message:"يمكن إضافة الإجابات إلى أسئلة المجتمع فقط."}}};const clean=String(body.body||"").trim();if(clean.length<2||clean.length>MAX_REPLY_BODY_LENGTH)return{status:400,body:{ok:false,error:{code:"invalid_reply_body",message:"يجب أن يتراوح الرد بين حرفين و2000 حرف."}}};if(await isBlockedBetween(store,identity.uid,parent.owner_id))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكنك الإجابة بسبب الحظر بين الحسابين."}}};const profile=await store.first("SELECT display_name FROM user_profiles WHERE user_id = ? LIMIT 1",[identity.uid]);const now=new Date().toISOString(),id=crypto.randomUUID(),name=profile?.display_name||identity.name||"عضو سند";const operations=[{sql:"INSERT INTO replies(id,listing_id,owner_id,owner_name,body,created_at_value) VALUES(?,?,?,?,?,?)",params:[id,listingId,identity.uid,name,clean,now]}];if(parent.owner_id&&parent.owner_id!==identity.uid){operations.push({sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",params:[crypto.randomUUID(),parent.owner_id,identity.uid,"question_answer","إجابة جديدة على سؤالك",name+" أضاف إجابة: "+clean.slice(0,100),"listing",listingId,now]});}await store.batch(operations);return{status:201,body:{ok:true,reply:serializeReply(await store.first("SELECT * FROM replies WHERE id = ? LIMIT 1",[id]))}};}
async function interactionTarget(store,targetType,targetId){if(targetType==="listing")return store.first("SELECT id,owner_id,kind,post_type FROM listings WHERE id = ? LIMIT 1",[targetId]);if(targetType==="reply")return store.first("SELECT id,owner_id,listing_id FROM replies WHERE id = ? LIMIT 1",[targetId]);return null;}
async function interactionSummaries(store,url,viewerId){const type=url.searchParams.get("targetType"),ids=[...new Set((url.searchParams.get("targetIds")||"").split(",").map(x=>x.trim()).filter(Boolean))];if(!["listing","reply"].includes(type)||!ids.length||ids.length>50||ids.some(x=>x.length>128))return{status:400,body:{ok:false,error:{code:"invalid_interaction_query",message:"طلب ملخص التفاعلات غير صالح."}}};const placeholders=ids.map(()=>"?").join(",");const rows=await store.all("SELECT target_id,user_id,reaction_type FROM interactions WHERE target_type = ? AND target_id IN ("+placeholders+")",[type,...ids]);const summaries={};for(const id of ids)summaries[id]={likeCount:0,endorseCount:0,liked:false,endorsed:false};for(const row of rows){const item=summaries[row.target_id];if(!item)continue;if(row.reaction_type==="like"){item.likeCount++;if(viewerId&&row.user_id===viewerId)item.liked=true;}if(row.reaction_type==="endorse"){item.endorseCount++;if(viewerId&&row.user_id===viewerId)item.endorsed=true;}}return{status:200,body:{ok:true,summaries}};}
async function toggleInteraction(store,identity,body){const targetType=String(body.targetType||""),targetId=String(body.targetId||""),reactionType=String(body.reactionType||"");if(!["listing","reply"].includes(targetType)||!targetId||targetId.length>128||!["like","endorse"].includes(reactionType))return{status:400,body:{ok:false,error:{code:"invalid_interaction",message:"بيانات التفاعل غير صالحة."}}};const target=await interactionTarget(store,targetType,targetId);if(!target)return{status:404,body:{ok:false,error:{code:"not_found",message:"المحتوى غير موجود."}}};if(await isBlockedBetween(store,identity.uid,target.owner_id))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكنك التفاعل بسبب الحظر بين الحسابين."}}};const existing=await store.first("SELECT id FROM interactions WHERE target_type = ? AND target_id = ? AND user_id = ? AND reaction_type = ? LIMIT 1",[targetType,targetId,identity.uid,reactionType]);if(existing){await store.run("DELETE FROM interactions WHERE id = ? AND user_id = ?",[existing.id,identity.uid]);return{status:200,body:{ok:true,active:false}};}const now=new Date().toISOString(),id=crypto.randomUUID(),operations=[{sql:"INSERT INTO interactions(id,target_type,target_id,user_id,reaction_type) VALUES(?,?,?,?,?)",params:[id,targetType,targetId,identity.uid,reactionType]}];if(reactionType==="like"&&target.owner_id&&target.owner_id!==identity.uid){const listingId=targetType==="listing"?targetId:target.listing_id;operations.push({sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",params:[crypto.randomUUID(),target.owner_id,identity.uid,targetType==="listing"?"listing_like":"reply_like","إعجاب جديد","أحد أعضاء سند أعجب بمساهمتك.", "listing",listingId,now]});}try{await store.batch(operations);}catch(error){if(String(error?.message||"").includes("UNIQUE constraint failed"))return{status:200,body:{ok:true,active:true}};throw error;}return{status:200,body:{ok:true,active:true}};}
async function questionFollowSummaries(store,url,viewerId){const ids=[...new Set((url.searchParams.get("listingIds")||"").split(",").map(x=>x.trim()).filter(Boolean))];if(!ids.length||ids.length>50||ids.some(x=>x.length>128))return{status:400,body:{ok:false,error:{code:"invalid_follow_query",message:"طلب متابعة الأسئلة غير صالح."}}};const placeholders=ids.map(()=>"?").join(",");const rows=await store.all("SELECT listing_id,user_id FROM question_followers WHERE listing_id IN ("+placeholders+")",[...ids]);const summaries={};for(const id of ids)summaries[id]={followerCount:0,following:false};for(const row of rows){const item=summaries[row.listing_id];if(item){item.followerCount++;if(viewerId&&row.user_id===viewerId)item.following=true;}}return{status:200,body:{ok:true,summaries}};}
async function toggleQuestionFollow(store,identity,listingId){const listing=await store.first("SELECT id,owner_id,post_type FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!listing)return{status:404,body:{ok:false,error:{code:"not_found",message:"السؤال غير موجود."}}};if(listing.post_type!=="question")return{status:400,body:{ok:false,error:{code:"follow_target_not_question",message:"المتابعة متاحة لأسئلة المجتمع فقط."}}};if(await isBlockedBetween(store,identity.uid,listing.owner_id))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكنك متابعة هذا السؤال بسبب الحظر."}}};const existing=await store.first("SELECT id FROM question_followers WHERE listing_id = ? AND user_id = ? LIMIT 1",[listingId,identity.uid]);if(existing){await store.run("DELETE FROM question_followers WHERE id = ? AND user_id = ?",[existing.id,identity.uid]);return{status:200,body:{ok:true,following:false}};}const now=new Date().toISOString(),operations=[{sql:"INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)",params:[crypto.randomUUID(),listingId,identity.uid]}];if(listing.owner_id&&listing.owner_id!==identity.uid)operations.push({sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",params:[crypto.randomUUID(),listing.owner_id,identity.uid,"question_follow","عضو جديد يتابع سؤالك","أحد أعضاء سند بدأ بمتابعة سؤالك.","listing",listingId,now]});try{await store.batch(operations);}catch(error){if(String(error?.message||"").includes("UNIQUE constraint failed"))return{status:200,body:{ok:true,following:true}};throw error;}return{status:200,body:{ok:true,following:true}};}


function serializeConversation(row){return{$id:row.id,listingId:row.listing_id,listingTitle:row.listing_title,participantIds:safeJsonArray(row.participant_ids_json),updatedAt:row.updated_at_value};}
function serializeMessage(row){return{$id:row.id,conversationId:row.conversation_id,senderId:row.sender_id,body:row.body,createdAt:row.created_at_value,deliveredAt:row.delivered_at||"",readAt:row.read_at||""};}
function conversationIncludes(row,uid){return row&&(row.participant_one_id===uid||row.participant_two_id===uid);}
async function ensureConversation(store,actorId,targetId,listingId,listingTitle){if(!targetId||targetId===actorId)return{status:400,body:{ok:false,error:{code:"invalid_participant",message:"لا يمكنك بدء محادثة مع نفسك."}}};if(await isBlockedBetween(store,actorId,targetId))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكن بدء التواصل بسبب الحظر بين الحسابين."}}};const firstId=[actorId,targetId].sort()[0],secondId=[actorId,targetId].sort()[1];const existing=await store.first("SELECT * FROM conversations WHERE listing_id = ? AND participant_one_id = ? AND participant_two_id = ? LIMIT 1",[listingId,firstId,secondId]);if(existing)return{status:200,body:{ok:true,conversation:serializeConversation(existing)}};const now=new Date().toISOString(),id=crypto.randomUUID();try{await store.run("INSERT INTO conversations(id,listing_id,listing_title,participant_ids_json,participant_one_id,participant_two_id,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?)",[id,listingId,listingTitle,JSON.stringify([firstId,secondId]),firstId,secondId,now,now]);}catch(error){if(!String(error?.message||"").includes("UNIQUE constraint failed"))throw error;}const saved=await store.first("SELECT * FROM conversations WHERE listing_id = ? AND participant_one_id = ? AND participant_two_id = ? LIMIT 1",[listingId,firstId,secondId]);return{status:201,body:{ok:true,conversation:serializeConversation(saved)}};}
async function listConversations(store,uid){const rows=await store.all("SELECT * FROM conversations WHERE participant_one_id = ? OR participant_two_id = ? ORDER BY updated_at_value DESC LIMIT 100",[uid,uid]);return rows.map(serializeConversation);}
async function listConversationMessages(store,uid,conversationId){const conversation=await store.first("SELECT * FROM conversations WHERE id = ? LIMIT 1",[conversationId]);if(!conversation)return{status:404,body:{ok:false,error:{code:"not_found",message:"المحادثة غير موجودة."}}};if(!conversationIncludes(conversation,uid))return{status:403,body:{ok:false,error:{code:"forbidden",message:"ليس لديك صلاحية الوصول إلى هذه المحادثة."}}};const otherId=conversation.participant_one_id===uid?conversation.participant_two_id:conversation.participant_one_id;if(await isBlockedBetween(store,uid,otherId))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"توقف التواصل بسبب الحظر بين الحسابين."}}};const now=new Date().toISOString();await store.run("UPDATE messages SET delivered_at = COALESCE(delivered_at, ?), read_at = COALESCE(read_at, ?) WHERE conversation_id = ? AND sender_id <> ?",[now,now,conversationId,uid]);const rows=await store.all("SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at_value ASC,id ASC LIMIT 100",[conversationId]);return{status:200,body:{ok:true,messages:rows.map(serializeMessage)}};}
async function sendConversationMessage(store,identity,conversationId,body){const conversation=await store.first("SELECT * FROM conversations WHERE id = ? LIMIT 1",[conversationId]);if(!conversation)return{status:404,body:{ok:false,error:{code:"not_found",message:"المحادثة غير موجودة."}}};if(!conversationIncludes(conversation,identity.uid))return{status:403,body:{ok:false,error:{code:"forbidden",message:"ليس لديك صلاحية الوصول إلى هذه المحادثة."}}};const recipientId=conversation.participant_one_id===identity.uid?conversation.participant_two_id:conversation.participant_one_id;if(await isBlockedBetween(store,identity.uid,recipientId))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكن إرسال الرسائل بسبب الحظر بين الحسابين."}}};const clean=String(body.body||"").trim();if(clean.length<1||clean.length>3000)return{status:400,body:{ok:false,error:{code:"invalid_message",message:"يجب أن تكون الرسالة بين حرف واحد و3000 حرف."}}};const profile=await store.first("SELECT display_name FROM user_profiles WHERE user_id = ? LIMIT 1",[identity.uid]);const now=new Date().toISOString(),id=crypto.randomUUID(),name=profile?.display_name||identity.name||"عضو سند";await store.batch([{sql:"INSERT INTO messages(id,conversation_id,sender_id,body,created_at_value) VALUES(?,?,?,?,?)",params:[id,conversationId,identity.uid,clean,now]},{sql:"UPDATE conversations SET updated_at = ?,updated_at_value = ? WHERE id = ?",params:[now,now,conversationId]},{sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",params:[crypto.randomUUID(),recipientId,identity.uid,"new_message","رسالة جديدة",name+": "+clean.slice(0,120),"conversation",conversationId,now]}]);return{status:201,body:{ok:true,message:serializeMessage(await store.first("SELECT * FROM messages WHERE id = ? LIMIT 1",[id]))}};}
async function markMessageDelivered(store,uid,messageId){const message=await store.first("SELECT * FROM messages WHERE id = ? LIMIT 1",[messageId]);if(!message)return{status:404,body:{ok:false,error:{code:"not_found",message:"الرسالة غير موجودة."}}};const conversation=await store.first("SELECT * FROM conversations WHERE id = ? LIMIT 1",[message.conversation_id]);if(!conversation||!conversationIncludes(conversation,uid)||message.sender_id===uid)return{status:403,body:{ok:false,error:{code:"forbidden",message:"ليس لديك صلاحية تأكيد استلام هذه الرسالة."}}};const senderId=message.sender_id;if(await isBlockedBetween(store,uid,senderId))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"توقف التواصل بسبب الحظر بين الحسابين."}}};const now=new Date().toISOString();await store.run("UPDATE messages SET delivered_at = COALESCE(delivered_at, ?) WHERE id = ?",[now,messageId]);return{status:200,body:{ok:true,delivered:true}};}
async function heartbeatPresence(store,uid){const now=new Date().toISOString();await store.run("INSERT INTO user_presence(id,user_id,last_seen_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=excluded.last_seen_at",[uid,uid,now]);return{ok:true,lastSeenAt:now};}
async function getPresence(store,url){const ids=[...new Set((url.searchParams.get("userIds")||"").split(",").map(x=>x.trim()).filter(Boolean))];if(ids.length>100||ids.some(x=>x.length>128))return{status:400,body:{ok:false,error:{code:"invalid_presence_query",message:"طلب حالة الحضور غير صالح."}}};if(!ids.length)return{status:200,body:{ok:true,presence:{}}};const placeholders=ids.map(()=>"?").join(",");const rows=await store.all("SELECT user_id,last_seen_at FROM user_presence WHERE user_id IN ("+placeholders+")",ids);return{status:200,body:{ok:true,presence:Object.fromEntries(rows.map(row=>[row.user_id,{userId:row.user_id,lastSeenAt:row.last_seen_at}]))}};}


function serializeNotification(row){return{$id:row.id,type:row.type,title:row.title,body:row.body,targetType:row.target_type,targetId:row.target_id,read:Boolean(row.is_read),createdAt:row.created_at_value};}
async function listNotifications(store,uid){const rows=await store.all("SELECT * FROM notifications WHERE recipient_id = ? ORDER BY created_at_value DESC,id DESC LIMIT 100",[uid]);const unread=await store.first("SELECT COUNT(*) AS count FROM notifications WHERE recipient_id = ? AND is_read = 0",[uid]);return{notifications:rows.map(serializeNotification),unreadCount:Number(unread?.count||0)};}
async function markNotificationRead(store,uid,id){const row=await store.first("SELECT id,recipient_id FROM notifications WHERE id = ? LIMIT 1",[id]);if(!row)return{status:404,body:{ok:false,error:{code:"not_found",message:"الإشعار غير موجود."}}};if(row.recipient_id!==uid)return{status:403,body:{ok:false,error:{code:"forbidden",message:"لا يمكنك تعديل إشعار لا يخصك."}}};await store.run("UPDATE notifications SET is_read = 1 WHERE id = ? AND recipient_id = ?",[id,uid]);return{status:200,body:{ok:true,read:true}};}
async function markAllNotificationsRead(store,uid){await store.run("UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND is_read = 0",[uid]);return{status:200,body:{ok:true,readAll:true}};}


function serializeCollaboration(row,reviewedByMe=false){return{$id:row.id,listingId:row.listing_id,listingTitle:row.listing_title,listingType:row.listing_type||"",requesterId:row.requester_id,ownerId:row.owner_id,updatedBy:row.updated_by||"",requesterCompleted:Boolean(row.requester_completed),ownerCompleted:Boolean(row.owner_completed),status:row.status,startedAt:row.started_at,updatedAt:row.updated_at_value,completedAt:row.completed_at||"",reviewedByMe};}
async function createCollaboration(store,uid,listingId){const listing=await store.first("SELECT id,owner_id,title,kind,post_type,status FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!listing)return{status:404,body:{ok:false,error:{code:"not_found",message:"المساهمة غير موجودة."}}};if(listing.post_type==="question")return{status:400,body:{ok:false,error:{code:"question_not_collaborable",message:"إدارة التعاون متاحة للطلبات والعروض فقط."}}};if(listing.owner_id===uid)return{status:400,body:{ok:false,error:{code:"cannot_collaborate_with_self",message:"لا يمكنك بدء تعاون مع نفسك."}}};if(await isBlockedBetween(store,uid,listing.owner_id))return{status:403,body:{ok:false,error:{code:"blocked_between_members",message:"لا يمكن بدء التعاون بسبب الحظر بين الحسابين."}}};const existing=await store.first("SELECT * FROM collaborations WHERE listing_id = ? AND requester_id = ? AND status IN ('proposed','in_progress') LIMIT 1",[listingId,uid]);if(existing)return{status:200,body:{ok:true,collaboration:serializeCollaboration(existing)}};const now=new Date().toISOString(),id=crypto.randomUUID();try{await store.run("INSERT INTO collaborations(id,listing_id,listing_title,listing_type,requester_id,owner_id,updated_by,requester_completed,owner_completed,status,started_at,updated_at_value) VALUES(?,?,?,?,?,?,?,0,0,'proposed',?,?)",[id,listing.id,listing.title,listing.post_type||listing.kind,uid,listing.owner_id,uid,now,now]);}catch(error){if(!String(error?.message||"").includes("UNIQUE constraint failed"))throw error;}const saved=await store.first("SELECT * FROM collaborations WHERE listing_id = ? AND requester_id = ? AND status IN ('proposed','in_progress') LIMIT 1",[listingId,uid]);if(saved&&saved.owner_id!==uid){await store.run("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",[crypto.randomUUID(),saved.owner_id,uid,"collaboration_proposed","طلب تعاون جديد","يرغب أحد الأعضاء ببدء تعاون على مساهمتك.","collaboration",saved.id,now]);}return{status:201,body:{ok:true,collaboration:serializeCollaboration(saved)}};}
async function listCollaborations(store,uid){const rows=await store.all("SELECT * FROM collaborations WHERE requester_id = ? OR owner_id = ? ORDER BY updated_at_value DESC LIMIT 100",[uid,uid]);const ids=rows.map(row=>row.id);const reviewed=new Set();if(ids.length){const marks=await store.all("SELECT collaboration_id FROM reviews WHERE reviewer_id = ? AND collaboration_id IN ("+ids.map(()=>"?").join(",")+")",[uid,...ids]);for(const row of marks)reviewed.add(row.collaboration_id);}return rows.map(row=>serializeCollaboration(row,reviewed.has(row.id)));}
async function updateCollaboration(store,uid,id,status){const allowed=["proposed","in_progress","completed","cancelled"];if(!allowed.includes(status))return{status:400,body:{ok:false,error:{code:"invalid_collaboration_status",message:"حالة التعاون غير صالحة."}}};const row=await store.first("SELECT * FROM collaborations WHERE id = ? LIMIT 1",[id]);if(!row)return{status:404,body:{ok:false,error:{code:"not_found",message:"التعاون غير موجود."}}};if(row.requester_id!==uid&&row.owner_id!==uid)return{status:403,body:{ok:false,error:{code:"forbidden",message:"هذه الخطوة متاحة لطرفي التعاون فقط."}}};if(row.status==="completed"||row.status==="cancelled")return{status:409,body:{ok:false,error:{code:"collaboration_closed",message:"تم إغلاق هذا التعاون ولا يمكن تغيير حالته."}}};if(status==="in_progress"&&row.status==="proposed"&&uid!==row.owner_id)return{status:403,body:{ok:false,error:{code:"owner_approval_required",message:"قبول بدء التعاون متاح لصاحب العرض أو الطلب فقط."}}};const now=new Date().toISOString();let requesterCompleted=Boolean(row.requester_completed),ownerCompleted=Boolean(row.owner_completed),nextStatus=status,completedAt=row.completed_at||null;if(status==="completed"){if(row.status!=="in_progress")return{status:409,body:{ok:false,error:{code:"collaboration_not_started",message:"ابدأ التعاون أولاً قبل تأكيد إكماله."}}};if(uid===row.requester_id)requesterCompleted=true;if(uid===row.owner_id)ownerCompleted=true;nextStatus=requesterCompleted&&ownerCompleted?"completed":"in_progress";if(nextStatus==="completed")completedAt=now;}await store.run("UPDATE collaborations SET status=?,updated_by=?,requester_completed=?,owner_completed=?,updated_at=?,updated_at_value=?,completed_at=? WHERE id=?",[nextStatus,uid,requesterCompleted?1:0,ownerCompleted?1:0,now,now,completedAt,id]);const saved=await store.first("SELECT * FROM collaborations WHERE id = ? LIMIT 1",[id]);const recipient=row.requester_id===uid?row.owner_id:row.requester_id;await store.run("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,0,?)",[crypto.randomUUID(),recipient,uid,"collaboration_update","تحديث حالة التعاون","تم تحديث حالة التعاون إلى: "+nextStatus,"collaboration",id,now]);return{status:200,body:{ok:true,collaboration:serializeCollaboration(saved)}};}
async function submitReview(store,uid,id,body){const collaboration=await store.first("SELECT * FROM collaborations WHERE id = ? LIMIT 1",[id]);if(!collaboration)return{status:404,body:{ok:false,error:{code:"not_found",message:"التعاون غير موجود."}}};const listing=await store.first("SELECT kind,post_type FROM listings WHERE id = ? LIMIT 1",[collaboration.listing_id]);if(collaboration.status!=="completed")return{status:400,body:{ok:false,error:{code:"review_not_eligible",message:"يمكن تقييم التعاون بعد إكماله فقط."}}};if((listing?.post_type||listing?.kind)!=="offer")return{status:400,body:{ok:false,error:{code:"review_offer_only",message:"التقييم متاح للخدمات والمهارات المعروضة فقط."}}};if(uid!==collaboration.requester_id)return{status:403,body:{ok:false,error:{code:"review_requester_only",message:"التقييم مخصص للشخص الذي استفاد من الخدمة."}}};const rating=Number(body.rating),comment=String(body.comment||"").trim();if(!Number.isInteger(rating)||rating<1||rating>5)return{status:400,body:{ok:false,error:{code:"invalid_rating",message:"التقييم يجب أن يكون من نجمة إلى خمس نجوم."}}};if(comment.length>1000)return{status:400,body:{ok:false,error:{code:"review_comment_too_long",message:"تعليق التقييم طويل جداً."}}};const existing=await store.first("SELECT id FROM reviews WHERE collaboration_id = ? AND reviewer_id = ? LIMIT 1",[id,uid]);if(existing)return{status:409,body:{ok:false,error:{code:"review_already_submitted",message:"لقد قيّمت هذا التعاون بالفعل."}}};const reviewId=crypto.randomUUID(),now=new Date().toISOString();try{await store.run("INSERT INTO reviews(id,collaboration_id,reviewer_id,reviewed_user_id,rating,comment,created_at_value) VALUES(?,?,?,?,?,?,?)",[reviewId,id,uid,collaboration.owner_id,rating,comment,now]);}catch(error){if(String(error?.message||"").includes("UNIQUE constraint failed"))return{status:409,body:{ok:false,error:{code:"review_already_submitted",message:"لقد قيّمت هذا التعاون بالفعل."}}};throw error;}return{status:201,body:{ok:true,review:{$id:reviewId,collaborationId:id,reviewerId:uid,reviewedUserId:collaboration.owner_id,rating,comment,createdAt:now}}};}
async function getMemberRating(store,userId){const result=await store.first("SELECT COUNT(*) AS count,COALESCE(AVG(rating),0) AS average FROM reviews WHERE reviewed_user_id = ?",[userId]);return{count:Number(result?.count||0),average:Math.round(Number(result?.average||0)*10)/10};}


async function listMyBlocks(store,uid){const rows=await store.all("SELECT blocker_id,blocked_id,created_at_value FROM user_blocks WHERE blocker_id = ? ORDER BY created_at_value DESC LIMIT 500",[uid]);return rows.map(row=>({blockedId:row.blocked_id,createdAt:row.created_at_value}));}
async function blockMember(store,uid,blockedId){if(!blockedId||blockedId.length>128||blockedId===uid)return{status:400,body:{ok:false,error:{code:"invalid_block_target",message:"لا يمكنك حظر هذا الحساب."}}};const target=await store.first("SELECT user_id FROM user_profiles WHERE user_id = ? LIMIT 1",[blockedId]);if(!target)return{status:404,body:{ok:false,error:{code:"not_found",message:"الحساب غير موجود."}}};const now=new Date().toISOString();await store.run("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?) ON CONFLICT(blocker_id,blocked_id) DO NOTHING",[crypto.randomUUID(),uid,blockedId,now]);return{status:200,body:{ok:true,blocked:true}};}
async function unblockMember(store,uid,blockedId){await store.run("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?",[uid,blockedId]);return{status:200,body:{ok:true,blocked:false}};}


function serializeSupportTicket(row){return{$id:row.id,ticketNumber:row.ticket_number,requesterId:row.requester_id,requesterName:row.requester_name||"",category:row.category,subject:row.subject,details:row.details,targetReference:row.target_reference||"",status:row.status,createdAt:row.created_at_value,updatedAt:row.updated_at_value};}
function serializeSupportMessage(row){return{$id:row.id,ticketId:row.ticket_id,senderType:row.sender_type,senderId:row.sender_id||"",body:row.body,createdAt:row.created_at_value};}
function serializeSupportEvent(row){return{$id:row.id,ticketId:row.ticket_id,actorType:row.actor_type,actorId:row.actor_id||"",eventType:row.event_type,details:row.details||"",createdAt:row.created_at_value};}
async function resolveReportTarget(store,uid,reference){const value=String(reference||"");const split=value.indexOf(":");if(split<1)return null;const type=value.slice(0,split),id=value.slice(split+1);if(!id||id.length>128)return null;let owner=null;if(type==="listing"){owner=await store.first("SELECT owner_id AS owner FROM listings WHERE id = ? LIMIT 1",[id]);}else if(type==="reply"){owner=await store.first("SELECT owner_id AS owner FROM replies WHERE id = ? LIMIT 1",[id]);}else if(type==="post"){owner=await store.first("SELECT owner_id AS owner FROM social_posts WHERE id = ? LIMIT 1",[id]);}else if(type==="comment"){owner=await store.first("SELECT owner_id AS owner FROM social_comments WHERE id = ? LIMIT 1",[id]);}else if(type==="user"){owner=await store.first("SELECT user_id AS owner FROM user_profiles WHERE user_id = ? LIMIT 1",[id]);}else if(type==="message"){const message=await store.first("SELECT sender_id,conversation_id FROM messages WHERE id = ? LIMIT 1",[id]);if(message){const conversation=await store.first("SELECT participant_one_id,participant_two_id FROM conversations WHERE id = ? LIMIT 1",[message.conversation_id]);if(conversation&&(conversation.participant_one_id===uid||conversation.participant_two_id===uid))owner={owner:message.sender_id};}}if(!owner?.owner)return null;return{type,id,ownerId:owner.owner};}
async function createSupportTicket(store,identity,body){const category=String(body.category||""),subject=String(body.subject||"").trim(),details=String(body.details||"").trim(),targetReference=String(body.targetReference||"").trim();if(!["report","complaint","technical","suggestion"].includes(category)||subject.length<2||subject.length>180||details.length<10||details.length>4000||targetReference.length>500)return{status:400,body:{ok:false,error:{code:"invalid_ticket",message:"يرجى إدخال عنوان وتفاصيل صحيحة."}}};const profile=await store.first("SELECT display_name FROM user_profiles WHERE user_id = ? LIMIT 1",[identity.uid]);const now=new Date().toISOString(),id=crypto.randomUUID(),number="SAN-"+Date.now().toString(36).toUpperCase()+"-"+crypto.randomUUID().slice(0,4).toUpperCase(),requesterName=profile?.display_name||identity.name||"عضو سند";let report=null;if(category==="report"){report=await resolveReportTarget(store,identity.uid,targetReference);if(report&&report.ownerId===identity.uid)return{status:400,body:{ok:false,error:{code:"cannot_report_self",message:"لا يمكنك الإبلاغ عن محتوى حسابك."}}};if(report){const duplicate=await store.first("SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status IN ('new','in_progress') LIMIT 1",[identity.uid,report.type,report.id]);if(duplicate)return{status:409,body:{ok:false,error:{code:"duplicate_report",message:"سبق أن أرسلت بلاغاً عن هذا المحتوى وما زال قيد المتابعة."}}};}}const operations=[{sql:"INSERT INTO support_tickets(id,ticket_number,source_report_id,requester_id,requester_name,category,subject,details,target_reference,status,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?,?,'new',?,?)",params:[id,number,report?crypto.randomUUID():null,identity.uid,requesterName,category,subject,details,targetReference,now,now]}];let reportId=null;if(report){reportId=operations[0].params[2];operations.push({sql:"INSERT INTO reports(id,reporter_id,target_type,target_id,target_owner_id,reason,details,status,created_at_value) VALUES(?,?,?,?,?,?,?,'new',?)",params:[reportId,identity.uid,report.type,report.id,report.ownerId,subject,details,now]});}operations.push({sql:"INSERT INTO support_messages(id,ticket_id,sender_type,sender_id,body,created_at_value) VALUES(?,?,'user',?,?,?)",params:[crypto.randomUUID(),id,identity.uid,details,now]},{sql:"INSERT INTO support_events(id,ticket_id,actor_type,actor_id,event_type,details,created_at_value) VALUES(?,?,'user',?,'created',?,?)",params:[crypto.randomUUID(),id,identity.uid,"تم إنشاء الطلب.",now]});await store.batch(operations);const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);return{status:201,body:{ok:true,ticket:serializeSupportTicket(ticket)}};}
async function listMySupportTickets(store,uid){const rows=await store.all("SELECT * FROM support_tickets WHERE requester_id = ? ORDER BY updated_at_value DESC LIMIT 100",[uid]);return rows.map(serializeSupportTicket);}
async function getMySupportTicket(store,uid,id){const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);if(!ticket)return{status:404,body:{ok:false,error:{code:"ticket_not_found",message:"لم نعثر على التذكرة المطلوبة."}}};if(ticket.requester_id!==uid)return{status:403,body:{ok:false,error:{code:"not_ticket_owner",message:"لا تملك صلاحية الوصول إلى هذه التذكرة."}}};const [messages,events]=await Promise.all([store.all("SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at_value ASC LIMIT 200",[id]),store.all("SELECT * FROM support_events WHERE ticket_id = ? ORDER BY created_at_value ASC LIMIT 200",[id])]);return{status:200,body:{ok:true,ticket:serializeSupportTicket(ticket),messages:messages.map(serializeSupportMessage),events:events.map(serializeSupportEvent)}};}
async function replyToMySupportTicket(store,uid,id,body){const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);if(!ticket)return{status:404,body:{ok:false,error:{code:"ticket_not_found",message:"لم نعثر على التذكرة المطلوبة."}}};if(ticket.requester_id!==uid)return{status:403,body:{ok:false,error:{code:"not_ticket_owner",message:"لا تملك صلاحية الوصول إلى هذه التذكرة."}}};if(ticket.status==="closed")return{status:409,body:{ok:false,error:{code:"ticket_closed",message:"هذه التذكرة مغلقة ولا يمكن الرد عليها."}}};const clean=String(body.body||"").trim();if(clean.length<1||clean.length>4000)return{status:400,body:{ok:false,error:{code:"invalid_ticket_reply",message:"يجب أن يكون الرد بين حرف واحد و4000 حرف."}}};const now=new Date().toISOString(),messageId=crypto.randomUUID(),nextStatus=ticket.status==="resolved"||ticket.status==="waiting_user"?"in_progress":ticket.status;await store.batch([{sql:"INSERT INTO support_messages(id,ticket_id,sender_type,sender_id,body,created_at_value) VALUES(?,?,'user',?,?,?)",params:[messageId,id,uid,clean,now]},{sql:"INSERT INTO support_events(id,ticket_id,actor_type,actor_id,event_type,details,created_at_value) VALUES(?,?,'user',?,'user_reply',?,?)",params:[crypto.randomUUID(),id,uid,"أضاف صاحب الطلب رداً.",now]},{sql:"UPDATE support_tickets SET status=?,updated_at=?,updated_at_value=? WHERE id=? AND requester_id=?",params:[nextStatus,now,now,id,uid]}]);const [message,saved]=await Promise.all([store.first("SELECT * FROM support_messages WHERE id = ? LIMIT 1",[messageId]),store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id])]);return{status:201,body:{ok:true,message:serializeSupportMessage(message),ticket:serializeSupportTicket(saved)}};}


function bytesToHex(bytes){return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");}
function hexToBytes(value){if(!/^(?:[0-9a-f]{2})+$/i.test(value))return null;return new Uint8Array(value.match(/.{2}/g).map(x=>parseInt(x,16)));}
function base64UrlEncode(value){return btoa(String.fromCharCode(...new TextEncoder().encode(value))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function base64UrlBytes(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");}
function base64UrlDecode(value){try{const padded=value.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-value.length%4)%4);return atob(padded);}catch{return"";}}
function adminConfigReady(env){return typeof env.ADMIN_PASSWORD_HASH==="string"&&env.ADMIN_PASSWORD_HASH.includes(":")&&typeof env.ADMIN_SESSION_SECRET==="string"&&env.ADMIN_SESSION_SECRET.length>=32;}
async function verifyAdminPassword(password,env){const configured=String(env.ADMIN_PASSWORD_HASH||"");const split=configured.indexOf(":");if(split<16)return false;const salt=configured.slice(0,split),expected=hexToBytes(configured.slice(split+1));if(!expected||expected.length!==32)return false;const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const derived=new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:210000,hash:"SHA-256"},material,256));let diff=0;for(let i=0;i<expected.length;i++)diff|=expected[i]^derived[i];return diff===0;}
async function signAdminSession(env){const now=Math.floor(Date.now()/1000),payload=base64UrlEncode(JSON.stringify({sub:"admin",iat:now,exp:now+8*60*60})),header=base64UrlEncode(JSON.stringify({alg:"HS256",typ:"JWT"})),content=header+"."+payload,key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.ADMIN_SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign"]);const signature=await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(content));return content+"."+base64UrlBytes(signature);}
async function verifyAdminSession(token,env){if(!env.ADMIN_SESSION_SECRET||!token)return false;const parts=token.split(".");if(parts.length!==3)return false;const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(env.ADMIN_SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);const sigText=base64UrlDecode(parts[2]);const sig=Uint8Array.from(sigText,c=>c.charCodeAt(0));const valid=await crypto.subtle.verify("HMAC",key,sig,new TextEncoder().encode(parts[0]+"."+parts[1]));if(!valid)return false;try{const payload=JSON.parse(base64UrlDecode(parts[1]));return payload.sub==="admin"&&Number(payload.exp)>Math.floor(Date.now()/1000);}catch{return false;}}
async function requireAdmin(body,env){if(!adminConfigReady(env))return false;return verifyAdminSession(String(body.adminToken||""),env);}
async function adminLogin(body,env){if(!adminConfigReady(env))return{status:503,body:{ok:false,error:{code:"admin_not_configured",message:"بوابة الإدارة لم تُفعّل بعد. يرجى إكمال إعدادات الحماية."}}};const password=String(body.password||"");if(password.length<8||password.length>256||!(await verifyAdminPassword(password,env)))return{status:401,body:{ok:false,error:{code:"invalid_admin_credentials",message:"بيانات الدخول غير صحيحة."}}};return{status:200,body:{ok:true,token:await signAdminSession(env)}};}
async function adminListTickets(store){const rows=await store.all("SELECT * FROM support_tickets ORDER BY updated_at_value DESC LIMIT 500");return{status:200,body:{ok:true,tickets:rows.map(serializeSupportTicket)}};}
async function adminGetTicket(store,id){const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);if(!ticket)return{status:404,body:{ok:false,error:{code:"ticket_not_found",message:"لم نعثر على التذكرة المطلوبة."}}};const [messages,events]=await Promise.all([store.all("SELECT * FROM support_messages WHERE ticket_id = ? ORDER BY created_at_value ASC LIMIT 500",[id]),store.all("SELECT * FROM support_events WHERE ticket_id = ? ORDER BY created_at_value ASC LIMIT 500",[id])]);return{status:200,body:{ok:true,ticket:serializeSupportTicket(ticket),messages:messages.map(serializeSupportMessage),events:events.map(serializeSupportEvent)}};}
async function adminUpdateTicketStatus(store,id,status){if(!["new","in_progress","waiting_user","resolved","closed"].includes(status))return{status:400,body:{ok:false,error:{code:"invalid_status",message:"حالة التذكرة غير صحيحة."}}};const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);if(!ticket)return{status:404,body:{ok:false,error:{code:"ticket_not_found",message:"لم نعثر على التذكرة المطلوبة."}}};const now=new Date().toISOString();await store.batch([{sql:"UPDATE support_tickets SET status=?,updated_at=?,updated_at_value=? WHERE id=?",[status,now,now,id]},{sql:"INSERT INTO support_events(id,ticket_id,actor_type,actor_id,event_type,details,created_at_value) VALUES(?,?,'admin','admin','status_updated',?,?)",params:[crypto.randomUUID(),id,"تم تغيير الحالة إلى: "+status,now]},{sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,'admin','support_update','تحديث على طلب الدعم',?,?,?,0,?)",params:[crypto.randomUUID(),ticket.requester_id,"تم تحديث حالة طلبك إلى: "+status,"support_ticket",id,now]}]);return{status:200,body:{ok:true,ticket:serializeSupportTicket(await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]))}};}
async function adminReplyTicket(store,id,body){const ticket=await store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id]);if(!ticket)return{status:404,body:{ok:false,error:{code:"ticket_not_found",message:"لم نعثر على التذكرة المطلوبة."}}};const clean=String(body.body||"").trim();if(clean.length<1||clean.length>4000)return{status:400,body:{ok:false,error:{code:"invalid_ticket_reply",message:"يجب أن يكون الرد بين حرف واحد و4000 حرف."}}};const now=new Date().toISOString(),messageId=crypto.randomUUID();await store.batch([{sql:"INSERT INTO support_messages(id,ticket_id,sender_type,sender_id,body,created_at_value) VALUES(?,?,'admin','admin',?,?)",params:[messageId,id,clean,now]},{sql:"INSERT INTO support_events(id,ticket_id,actor_type,actor_id,event_type,details,created_at_value) VALUES(?,?,'admin','admin','admin_reply',?,?)",params:[crypto.randomUUID(),id,"أرسل فريق الدعم رداً.",now]},{sql:"UPDATE support_tickets SET status='waiting_user',updated_at=?,updated_at_value=? WHERE id=? AND status<>'closed'",params:[now,now,id]},{sql:"INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,'admin','support_reply','رد جديد من فريق سند',?,?,?,0,?)",params:[crypto.randomUUID(),ticket.requester_id,clean.slice(0,160),"support_ticket",id,now]}]);const [message,saved]=await Promise.all([store.first("SELECT * FROM support_messages WHERE id = ? LIMIT 1",[messageId]),store.first("SELECT * FROM support_tickets WHERE id = ? LIMIT 1",[id])]);return{status:201,body:{ok:true,message:serializeSupportMessage(message),ticket:serializeSupportTicket(saved)}};}
async function adminListUsers(store){const rows=await store.all("SELECT id,user_id,username,display_name,city,bio,created_at FROM user_profiles ORDER BY created_at DESC LIMIT 500");return{status:200,body:{ok:true,members:rows.map(row=>({$id:row.id,userId:row.user_id,username:row.username||"",displayName:row.display_name||"عضو سند",city:row.city||"",bio:row.bio||"",$createdAt:row.created_at}))}};}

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

    if(request.method==="GET"&&path.startsWith("/api/v1/profiles/")&&path.endsWith("/rating")){const id=path.slice("/api/v1/profiles/".length,-7);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","الملف الشخصي غير موجود.",404,cors);}const limited=rateLimitResponse(await enforceIpRateLimit(store,request,"profile-rating",120,60_000),cors);if(limited)return limited;const result=await getMemberRating(store,decoded);return jsonResponse({ok:true,rating:result},200,cors);}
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


    if (request.method === "GET" && path.startsWith("/api/v1/listings/") && path.endsWith("/replies")) {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"list-replies",120,60_000),cors);if(ipLimited)return ipLimited;
      const listingId=path.slice("/api/v1/listings/".length,-8);let decoded;try{decoded=decodeURIComponent(listingId);}catch{return errorResponse("not_found","السؤال غير موجود.",404,cors);}const viewer=await getOptionalViewer(request,env);if(!viewer.ok)return errorResponse("unauthenticated","انتهت جلسة الدخول. يرجى تسجيل الدخول مجدداً.",401,cors);const result=await listReplies(store,decoded,viewer.uid);return jsonResponse(result.body,result.status,cors);
    }
    if (request.method === "POST" && path.startsWith("/api/v1/listings/") && path.endsWith("/replies")) {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"create-reply",30,60_000),cors);if(ipLimited)return ipLimited;
      const listingId=path.slice("/api/v1/listings/".length,-8);let decoded;try{decoded=decodeURIComponent(listingId);}catch{return errorResponse("not_found","السؤال غير موجود.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"create-reply",20,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const result=await createReply(store,auth.identity,decoded,parsed.value);return jsonResponse(result.body,result.status,cors);
    }
    if (request.method === "GET" && path === "/api/v1/interactions") {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"interaction-summary",120,60_000),cors);if(ipLimited)return ipLimited;
      const viewer=await getOptionalViewer(request,env);if(!viewer.ok)return errorResponse("unauthenticated","انتهت جلسة الدخول. يرجى تسجيل الدخول مجدداً.",401,cors);const result=await interactionSummaries(store,url,viewer.uid);return jsonResponse(result.body,result.status,cors);
    }
    if (request.method === "POST" && path === "/api/v1/interactions") {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"toggle-interaction",60,60_000),cors);if(ipLimited)return ipLimited;
      const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"toggle-interaction",60,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const result=await toggleInteraction(store,auth.identity,parsed.value);return jsonResponse(result.body,result.status,cors);
    }
    if (request.method === "GET" && path === "/api/v1/question-follows") {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"question-follow-summary",120,60_000),cors);if(ipLimited)return ipLimited;
      const viewer=await getOptionalViewer(request,env);if(!viewer.ok)return errorResponse("unauthenticated","انتهت جلسة الدخول. يرجى تسجيل الدخول مجدداً.",401,cors);const result=await questionFollowSummaries(store,url,viewer.uid);return jsonResponse(result.body,result.status,cors);
    }
    if (request.method === "POST" && path.startsWith("/api/v1/question-follows/")) {
      const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"toggle-question-follow",30,60_000),cors);if(ipLimited)return ipLimited;
      const listingId=path.slice("/api/v1/question-follows/".length);let decoded;try{decoded=decodeURIComponent(listingId);}catch{return errorResponse("not_found","السؤال غير موجود.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"toggle-question-follow",30,60_000),cors);if(limited)return limited;const result=await toggleQuestionFollow(store,auth.identity,decoded);return jsonResponse(result.body,result.status,cors);
    }


    if(request.method==="POST"&&path==="/api/v1/conversations"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"start-conversation",20,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const listingId=String(parsed.value.listingId||"");const listing=await store.first("SELECT id,owner_id,title,kind,post_type FROM listings WHERE id = ? LIMIT 1",[listingId]);if(!listing)return errorResponse("not_found","المساهمة غير موجودة.",404,cors);if(listing.post_type==="question")return errorResponse("private_messaging_not_available_for_questions","المراسلة الخاصة مخصصة لطلبات الخدمات وعروضها.",400,cors);const result=await ensureConversation(store,auth.identity.uid,listing.owner_id,listing.id,listing.title);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path==="/api/v1/direct-conversations"){const ipLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"start-direct-conversation",30,60_000),cors);if(ipLimited)return ipLimited;const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const userLimited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"start-direct-conversation",20,60_000),cors);if(userLimited)return userLimited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const targetId=String(parsed.value.targetUserId||"");const target=await store.first("SELECT user_id,display_name FROM user_profiles WHERE user_id = ? LIMIT 1",[targetId]);if(!target)return errorResponse("not_found","الحساب المطلوب غير موجود.",404,cors);const result=await ensureConversation(store,auth.identity.uid,targetId,"direct","محادثة مباشرة");return jsonResponse(result.body,result.status,cors);}
    if(request.method==="GET"&&path==="/api/v1/conversations"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"list-conversations",60,60_000),cors);if(limited)return limited;return jsonResponse({ok:true,conversations:await listConversations(store,auth.identity.uid)},200,cors);}
    if(request.method==="GET"&&path.startsWith("/api/v1/conversations/")&&path.endsWith("/messages")){const id=path.slice("/api/v1/conversations/".length,-8);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","المحادثة غير موجودة.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"list-messages",120,60_000),cors);if(limited)return limited;const result=await listConversationMessages(store,auth.identity.uid,decoded);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path.startsWith("/api/v1/conversations/")&&path.endsWith("/messages")){const id=path.slice("/api/v1/conversations/".length,-8);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","المحادثة غير موجودة.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"send-message",60,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const result=await sendConversationMessage(store,auth.identity,decoded,parsed.value);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path.startsWith("/api/v1/messages/")&&path.endsWith("/delivered")){const id=path.slice("/api/v1/messages/".length,-10);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","الرسالة غير موجودة.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"mark-message-delivered",120,60_000),cors);if(limited)return limited;const result=await markMessageDelivered(store,auth.identity.uid,decoded);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="PUT"&&path==="/api/v1/me/presence"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"presence-heartbeat",120,60_000),cors);if(limited)return limited;return jsonResponse(await heartbeatPresence(store,auth.identity.uid),200,cors);}
    if(request.method==="GET"&&path==="/api/v1/presence"){const limited=rateLimitResponse(await enforceIpRateLimit(store,request,"presence-lookup",120,60_000),cors);if(limited)return limited;const result=await getPresence(store,url);return jsonResponse(result.body,result.status,cors);}


    if(request.method==="GET"&&path==="/api/v1/notifications"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"list-notifications",60,60_000),cors);if(limited)return limited;return jsonResponse({ok:true,...await listNotifications(store,auth.identity.uid)},200,cors);}
    if(request.method==="PATCH"&&path.startsWith("/api/v1/notifications/")&&path.endsWith("/read")){const id=path.slice("/api/v1/notifications/".length,-5);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","الإشعار غير موجود.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"mark-notification-read",120,60_000),cors);if(limited)return limited;const result=await markNotificationRead(store,auth.identity.uid,decoded);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path==="/api/v1/notifications/read-all"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"mark-all-notifications-read",20,60_000),cors);if(limited)return limited;const result=await markAllNotificationsRead(store,auth.identity.uid);return jsonResponse(result.body,result.status,cors);}


    if(request.method==="POST"&&path==="/api/v1/collaborations"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"start-collaboration",20,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const listingId=String(parsed.value.listingId||"");if(!listingId||listingId.length>128)return errorResponse("invalid_listing_id","المساهمة غير محددة.",400,cors);const result=await createCollaboration(store,auth.identity.uid,listingId);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="GET"&&path==="/api/v1/collaborations"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"list-collaborations",60,60_000),cors);if(limited)return limited;return jsonResponse({ok:true,collaborations:await listCollaborations(store,auth.identity.uid)},200,cors);}
    if(request.method==="PATCH"&&path.startsWith("/api/v1/collaborations/")&&path.endsWith("/status")){const id=path.slice("/api/v1/collaborations/".length,-7);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","التعاون غير موجود.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"update-collaboration",30,60_000),cors);if(limited)return limited;const result=await updateCollaboration(store,auth.identity.uid,decoded,parsed.value.status);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path.startsWith("/api/v1/collaborations/")&&path.endsWith("/reviews")){const id=path.slice("/api/v1/collaborations/".length,-8);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("not_found","التعاون غير موجود.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"submit-review",10,60_000),cors);if(limited)return limited;const result=await submitReview(store,auth.identity.uid,decoded,parsed.value);return jsonResponse(result.body,result.status,cors);}


    if(request.method==="GET"&&path==="/api/v1/me/blocks"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);return jsonResponse({ok:true,blocks:await listMyBlocks(store,auth.identity.uid)},200,cors);}
    if((request.method==="POST"||request.method==="DELETE")&&path.startsWith("/api/v1/blocks/")){const id=path.slice("/api/v1/blocks/".length);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("invalid_block_target","الحساب غير صالح.",400,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"manage-blocks",60,60_000),cors);if(limited)return limited;const result=request.method==="POST"?await blockMember(store,auth.identity.uid,decoded):await unblockMember(store,auth.identity.uid,decoded);return jsonResponse(result.body,result.status,cors);}


    if(request.method==="POST"&&path==="/api/v1/support/tickets"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const limited=rateLimitResponse(await enforceUserRateLimit(store,auth.identity.uid,"create-support-ticket",10,60_000),cors);if(limited)return limited;const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const result=await createSupportTicket(store,auth.identity,parsed.value);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="GET"&&path==="/api/v1/support/tickets"){const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);return jsonResponse({ok:true,tickets:await listMySupportTickets(store,auth.identity.uid)},200,cors);}
    if(request.method==="GET"&&path.startsWith("/api/v1/support/tickets/")){const id=path.slice("/api/v1/support/tickets/".length);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("ticket_not_found","لم نعثر على التذكرة المطلوبة.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const result=await getMySupportTicket(store,auth.identity.uid,decoded);return jsonResponse(result.body,result.status,cors);}
    if(request.method==="POST"&&path.startsWith("/api/v1/support/tickets/")&&path.endsWith("/messages")){const id=path.slice("/api/v1/support/tickets/".length,-8);let decoded;try{decoded=decodeURIComponent(id);}catch{return errorResponse("ticket_not_found","لم نعثر على التذكرة المطلوبة.",404,cors);}const auth=await authenticate(request,env);if(!auth.ok)return errorResponse(auth.unavailable?"auth_provider_unavailable":"unauthenticated",auth.unavailable?"خدمة تسجيل الدخول غير متاحة مؤقتاً.":"يرجى تسجيل الدخول أولاً.",auth.unavailable?503:401,cors);const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const result=await replyToMySupportTicket(store,auth.identity.uid,decoded,parsed.value);return jsonResponse(result.body,result.status,cors);}


    if(request.method==="POST"&&path.startsWith("/api/v1/admin/")){const parsed=await readListingJson(request);if(!parsed.ok)return errorResponse(parsed.tooLarge?"request_too_large":"invalid_json",parsed.tooLarge?"حجم الطلب أكبر من المسموح.":"صيغة البيانات غير صالحة.",parsed.tooLarge?413:400,cors);const body=parsed.value;if(path==="/api/v1/admin/login"){const limited=rateLimitResponse(await enforceIpRateLimit(store,request,"admin-login",10,60_000),cors);if(limited)return limited;const result=await adminLogin(body,env);return jsonResponse(result.body,result.status,cors);}if(!(await requireAdmin(body,env)))return errorResponse(adminConfigReady(env)?"admin_session_invalid":"admin_not_configured",adminConfigReady(env)?"انتهت جلسة الإدارة. سجّل الدخول مجدداً.":"بوابة الإدارة لم تُفعّل بعد. يرجى إكمال إعدادات الحماية.",adminConfigReady(env)?401:503,cors);const adminLimited=rateLimitResponse(await enforceIpRateLimit(store,request,"admin-actions",180,60_000),cors);if(adminLimited)return adminLimited;if(path==="/api/v1/admin/tickets/list")return jsonResponse((await adminListTickets(store)).body,200,cors);if(path==="/api/v1/admin/tickets/get"){const result=await adminGetTicket(store,String(body.ticketId||""));return jsonResponse(result.body,result.status,cors);}if(path==="/api/v1/admin/tickets/status"){const result=await adminUpdateTicketStatus(store,String(body.ticketId||""),String(body.status||""));return jsonResponse(result.body,result.status,cors);}if(path==="/api/v1/admin/tickets/reply"){const result=await adminReplyTicket(store,String(body.ticketId||""),body);return jsonResponse(result.body,result.status,cors);}if(path==="/api/v1/admin/users")return jsonResponse((await adminListUsers(store)).body,200,cors);return errorResponse("not_found","المسار الإداري غير موجود.",404,cors);}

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
