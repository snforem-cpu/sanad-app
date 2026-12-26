"use client";
import { Account, ID, Permission, Query, Role, Storage, TablesDB } from "appwrite";
import type { Models } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { createMemberNotification } from "@/lib/community";
import { uploadPostImage, uploadProfileImageToB2, deletePostImage } from "@/lib/media-storage";
import { kernelCreate, kernelDelete, kernelList, kernelRead, kernelUpdate } from "@/lib/sanad-kernel-client";
const db=new TablesDB(appwriteClient); const storage=new Storage(appwriteClient);
const DATABASE_ID="sanad"; const POSTS="social_posts"; const FOLLOWS="social_follows"; const REACTIONS="social_reactions"; const COMMENTS="social_comments"; const BUCKET="sanad-social-media";
async function blockedBetween(firstId:string,secondId:string){
 const [a,b]=await Promise.all([
  db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[firstId]),Query.equal("blockedId",[secondId]),Query.limit(1)]}),
  db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[secondId]),Query.equal("blockedId",[firstId]),Query.limit(1)]}),
 ]);
 return a.rows.length>0||b.rows.length>0;
}
export type SocialPost=Models.Row & {$id:string;ownerId:string;ownerName:string;ownerType:string;body:string;mediaId:string;mediaType:string;mediaKeys?:string;createdAt:string;ownerCity?:string;sharedPostId?:string;sharedOriginal?:SocialPost|null;likes?:number};
async function hydrateSharedPosts(rows:SocialPost[]):Promise<SocialPost[]>{
 const sharedIds=[...new Set(rows.map(post=>post.sharedPostId).filter((id):id is string=>Boolean(id)))];
 if(!sharedIds.length)return rows;
 const all=await kernelList<SocialPost>("posts");
 const originals=new Map(all.filter(post=>sharedIds.includes(post.$id)).map(post=>[post.$id,post]));
 return rows.map(post=>post.sharedPostId?{...post,sharedOriginal:originals.get(post.sharedPostId)||null}:post);
}
export async function currentSocialUser(){return appwriteAccount.get();}
export async function listSocialPosts():Promise<SocialPost[]>{
 const all=await kernelList<SocialPost>("posts");
 all.sort((a,b)=>Date.parse(b.createdAt||"")-Date.parse(a.createdAt||""));
 let blockedIds:string[]=[];
 try{const user=await appwriteAccount.get();const [outgoing,incoming]=await Promise.all([
  db.listRows<Models.Row & {blockedId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[user.$id]),Query.limit(500)]}),
  db.listRows<Models.Row & {blockerId:string}>({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockedId",[user.$id]),Query.limit(500)]}),
 ]);blockedIds=[...outgoing.rows.map(x=>x.blockedId),...incoming.rows.map(x=>x.blockerId)];}catch{/* visitors have no personal block list */}
 return hydrateSharedPosts(all.filter(post=>!blockedIds.includes(post.ownerId)));
}
export async function createSocialPost(body:string,files:File[]=[]){
 const user=await appwriteAccount.get();
 if(files.length>5)throw new Error("يمكنك إضافة 5 صور كحد أقصى في المنشور الواحد.");
 const totalSize=files.reduce((sum,file)=>sum+file.size,0);
 if(totalSize>35*1024*1024)throw new Error("إجمالي حجم الصور في المنشور يجب ألا يتجاوز 35 ميغابايت.");
 for(const file of files){if(!file.type.startsWith("image/"))throw new Error("يمكن رفع الصور فقط دون مقاطع فيديو.");if(file.size>15*1024*1024)throw new Error("يجب ألا يتجاوز حجم الصورة الواحدة 15 ميغابايت.");}
 const uploadedKeys:string[]=[];
 try{
  for(const file of files)uploadedKeys.push(await uploadPostImage(file));
  const id=await kernelCreate("posts",{ownerId:user.$id,ownerName:user.name||"عضو سند",ownerType:"member",body:body.trim(),mediaId:"",mediaType:files.length?"image":"",mediaKeys:JSON.stringify(uploadedKeys),sharedPostId:"",createdAt:new Date().toISOString()});
  return await kernelRead<SocialPost>("posts",id);
 }catch(error){
  await Promise.all(uploadedKeys.map(key=>deletePostImage(key).catch(()=>undefined)));
  throw error;
 }
}
export async function shareSocialPost(postId:string,caption=""){
 const user=await appwriteAccount.get();
 const selected=await kernelRead<SocialPost>("posts",postId);
 const sourceId=selected.sharedPostId||selected.$id;
 const original=selected.sharedPostId?await kernelRead<SocialPost>("posts",sourceId):selected;
 if(original.ownerId!==user.$id&&await blockedBetween(user.$id,original.ownerId))throw new Error("لا يمكنك مشاركة هذا المنشور بسبب الحظر بين الحسابين.");
 const existing=(await kernelList<SocialPost>("posts")).find(post=>post.ownerId===user.$id&&post.sharedPostId===sourceId);
 if(existing)return existing;
 const id=await kernelCreate("posts",{ownerId:user.$id,ownerName:user.name||"عضو سند",ownerType:"member",body:caption.trim(),mediaId:"",mediaType:"",mediaKeys:"[]",sharedPostId:sourceId,createdAt:new Date().toISOString()});
 await createMemberNotification({recipientId:original.ownerId,type:"social_share",title:"تمت مشاركة منشورك",body:(user.name||"أحد أعضاء سند")+" شارك منشورك على مساحته الشخصية.",targetType:"social_post",targetId:sourceId});
 return kernelRead<SocialPost>("posts",id);
}
export async function setPinnedSocialPost(postId:string){
 const user=await appwriteAccount.get();
 const post=await db.getRow<SocialPost>({databaseId:DATABASE_ID,tableId:POSTS,rowId:postId});
 if(post.ownerId!==user.$id)throw new Error("لا يمكنك تثبيت منشور لا تملكه.");
 const profile=await getMemberProfile(user.$id);
 if(!profile)throw new Error("تعذر العثور على ملفك الشخصي. أكمل إنشاء ملفك أولاً ثم حاول مجدداً.");
 return db.updateRow<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,rowId:profile.$id,data:{pinnedPostId:postId}});
}

export async function updateSocialPost(postId:string,body:string){
 const user=await appwriteAccount.get();
 const post=await kernelRead<SocialPost>("posts",postId);
 if(post.ownerId!==user.$id)throw new Error("لا يمكنك تعديل منشور لا تملكه.");
 const cleanBody=body.trim();
 if(!cleanBody&&!post.mediaId&&!(post.mediaKeys&&post.mediaKeys!=="[]"))throw new Error("أضف نصاً أو وسائط قبل حفظ المنشور.");
 const { $id: _recordId, ...record } = post;
 await kernelUpdate("posts",postId,{...record,body:cleanBody});
 return kernelRead<SocialPost>("posts",postId);
}
export async function deleteSocialPost(postId:string){
 const user=await appwriteAccount.get();
 const post=await kernelRead<SocialPost>("posts",postId);
 if(post.ownerId!==user.$id)throw new Error("لا يمكنك حذف منشور لا تملكه.");
 await kernelDelete("posts",postId);
 let keys:string[]=[];try{const parsed=post.mediaKeys?JSON.parse(post.mediaKeys):[];if(Array.isArray(parsed))keys=parsed.filter((key):key is string=>typeof key==="string");}catch{}
 await Promise.all(keys.map(key=>deletePostImage(key).catch(()=>undefined)));
 if(post.mediaId)try{await storage.deleteFile({bucketId:BUCKET,fileId:post.mediaId});}catch{}
}
export function socialMediaUrl(fileId:string){return storage.getFileView({bucketId:BUCKET,fileId}).toString();}
export async function getSocialCounts(postIds:string[]){
 const batches:string[][]=[];for(let i=0;i<postIds.length;i+=80)batches.push(postIds.slice(i,i+80));
 if(!batches.length)return {};
 if(batches.length===1)return getSocialCountsBatch(batches[0]);
 const results=await Promise.all(batches.map(batch=>getSocialCountsBatch(batch)));
 return Object.assign({},...results);
}
async function getSocialCountsBatch(postIds:string[]){
 const out:Record<string,{likes:number;liked:boolean;comments:number;shares:number;activityAt:string}>={};
 for(const id of postIds)out[id]={likes:0,liked:false,comments:0,shares:0,activityAt:""};
 if(!postIds.length)return out;
 let uid="";try{uid=(await appwriteAccount.get()).$id}catch{}
 const [reactions,comments,displayed]=await Promise.all([
  kernelList<Models.Row & {targetId:string;postId?:string;userId:string;reactionType?:string;createdAt?:string}>("reactions"),
  kernelList<Models.Row & {postId:string;createdAt:string}>("comments"),
  kernelList<SocialPost>("posts"),
 ]);
 const rootById=new Map(displayed.map(post=>[post.$id,post.sharedPostId||post.$id]));
 const rootIds=[...new Set(postIds.map(id=>rootById.get(id)||id))];
 const latest:Record<string,number>={};
 for(const r of reactions){const target=String(r.targetId||r.postId||"");if(out[target]&&(r.reactionType||"like")==="like"){out[target].likes++;if(r.userId===uid)out[target].liked=true;const t=Date.parse(String(r.createdAt||""));if(Number.isFinite(t))latest[target]=Math.max(latest[target]||0,t);}}
 for(const item of comments){if(out[item.postId]){out[item.postId].comments++;const t=Date.parse(item.createdAt||"");if(Number.isFinite(t))latest[item.postId]=Math.max(latest[item.postId]||0,t);}}
 const shareTotals:Record<string,number>={};
 for(const shared of displayed)if(shared.sharedPostId&&rootIds.includes(shared.sharedPostId)){shareTotals[shared.sharedPostId]=(shareTotals[shared.sharedPostId]||0)+1;const t=Date.parse(shared.createdAt||"");if(Number.isFinite(t)){for(const id of postIds)if((rootById.get(id)||id)===shared.sharedPostId)latest[id]=Math.max(latest[id]||0,t);}}
 for(const id of postIds){out[id].shares=shareTotals[rootById.get(id)||id]||0;if(latest[id])out[id].activityAt=new Date(latest[id]).toISOString();}
 return out;
}
export async function toggleSocialLike(postId:string){
 const user=await appwriteAccount.get();
 const post=await kernelRead<SocialPost>("posts",postId);
 if(post.ownerId!==user.$id&&await blockedBetween(user.$id,post.ownerId))throw new Error("لا يمكنك التفاعل بسبب الحظر بين الحسابين.");
 const reactions=await kernelList<Models.Row & {targetId:string;userId:string;reactionType?:string}>("reactions");
 const found=reactions.find(row=>row.targetId===postId&&row.userId===user.$id&&(row.reactionType||"like")==="like");
 if(found){await kernelDelete("reactions",found.$id);return;}
 await kernelCreate("reactions",{targetId:postId,postId,userId:user.$id,reactionType:"like",createdAt:new Date().toISOString()});
 await createMemberNotification({recipientId:post.ownerId,type:"social_like",title:"إعجاب جديد بمنشورك",body:(user.name||"أحد أعضاء سند")+" أعجب بمنشورك.",targetType:"social_post",targetId:postId});
}
export async function toggleSocialFollow(ownerId:string){const user=await appwriteAccount.get();if(user.$id===ownerId)throw new Error("لا يمكنك متابعة مساحتك الشخصية.");if(await blockedBetween(user.$id,ownerId))throw new Error("لا يمكنك متابعة هذا الحساب بسبب الحظر.");const found=await db.listRows<Models.Row & {ownerId:string;followerId:string}>({databaseId:DATABASE_ID,tableId:FOLLOWS,queries:[Query.equal("ownerId",[ownerId]),Query.equal("followerId",[user.$id]),Query.limit(1)]});if(found.rows[0])await db.deleteRow({databaseId:DATABASE_ID,tableId:FOLLOWS,rowId:found.rows[0].$id});else {await db.createRow({databaseId:DATABASE_ID,tableId:FOLLOWS,rowId:ID.unique(),data:{ownerId,followerId:user.$id,createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any()),Permission.delete(Role.user(user.$id))]});await createMemberNotification({recipientId:ownerId,type:"profile_follow",title:"متابع جديد",body:(user.name||"أحد أعضاء سند")+" بدأ بمتابعتك.",targetType:"profile",targetId:user.$id});}}
export async function getSocialFollowState(ownerId:string){const [followers,following]=await Promise.all([db.listRows<Models.Row & {ownerId:string;followerId:string}>({databaseId:DATABASE_ID,tableId:FOLLOWS,queries:[Query.equal("ownerId",[ownerId]),Query.limit(500)]}),db.listRows<Models.Row & {ownerId:string;followerId:string}>({databaseId:DATABASE_ID,tableId:FOLLOWS,queries:[Query.equal("followerId",[ownerId]),Query.limit(500)]})]);let uid="";try{uid=(await appwriteAccount.get()).$id}catch{}return {followers:followers.total,following:following.total,isFollowing:followers.rows.some(x=>x.followerId===uid)};}
export async function listSocialFollowMembers(ownerId:string,kind:"followers"|"following"){
 const result=await db.listRows<Models.Row & {ownerId:string;followerId:string}>({databaseId:DATABASE_ID,tableId:FOLLOWS,queries:[Query.equal(kind==="followers"?"ownerId":"followerId",[ownerId]),Query.orderDesc("$createdAt"),Query.limit(500)]});
 const userIds=[...new Set(result.rows.map(row=>kind==="followers"?row.followerId:row.ownerId).filter(Boolean))];
 if(!userIds.length)return [];
 const profiles=await db.listRows<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,queries:[Query.equal("userId",userIds),Query.limit(500)]});
 const byUser=new Map(profiles.rows.map(profile=>[profile.userId,profile]));
 return userIds.map(userId=>({userId,profile:byUser.get(userId)||null}));
}
export async function listSocialComments(postId:string){
 const rows=await kernelList<Models.Row & {postId:string;ownerId:string;ownerName:string;body:string;createdAt:string}>("comments");
 return rows.filter(row=>row.postId===postId).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt));
}
export async function addSocialComment(postId:string,body:string){
 const user=await appwriteAccount.get();
 const post=await kernelRead<SocialPost>("posts",postId);
 if(post.ownerId!==user.$id&&await blockedBetween(user.$id,post.ownerId))throw new Error("لا يمكنك التعليق بسبب الحظر بين الحسابين.");
 const clean=body.trim();if(clean.length<2||clean.length>2000)throw new Error("يجب أن يكون التعليق بين حرفين و2000 حرف.");
 const id=await kernelCreate("comments",{postId,ownerId:user.$id,ownerName:user.name||"عضو سند",ownerType:"member",body:clean,createdAt:new Date().toISOString()});
 await createMemberNotification({recipientId:post.ownerId,type:"social_comment",title:"تعليق جديد على منشورك",body:(user.name||"أحد أعضاء سند")+" علّق على منشورك: "+clean.slice(0,100),targetType:"social_post",targetId:postId});
 return kernelRead<Models.Row & {postId:string;ownerId:string;ownerName:string;body:string;createdAt:string}>("comments",id);
}
export type MemberProfile = Models.Row & { $id:string; userId:string; username:string; displayName:string; bio:string; city:string; interests:string; website:string; avatarId:string; coverId:string; phone:string; email:string; pinnedPostId?:string; kernelUserId?:string; };
const PROFILES = "user_profiles";
export async function getMemberProfile(userId:string):Promise<MemberProfile|null>{try{return await db.getRow<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,rowId:userId});}catch{return null;}}
export async function getMemberProfileByUsername(username:string):Promise<MemberProfile|null>{
 const normalized=normalizeUsername(username);
 try{
  const current=await db.listRows<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,queries:[Query.equal("username",[normalized]),Query.limit(1)]});
  if(current.rows[0])return current.rows[0];
  const aliases=await db.listRows<Models.Row & {username:string;userId:string}>({databaseId:DATABASE_ID,tableId:"username_aliases",queries:[Query.equal("username",[normalized]),Query.limit(1)]});
  return aliases.rows[0]?.userId?await getMemberProfile(aliases.rows[0].userId):null;
 }catch{return null;}
}
export async function checkMemberUsernameAvailability(username:string,currentUserId:string):Promise<boolean>{
 const normalized=normalizeUsername(username);if(!validateUsername(normalized))return false;
 const [current,aliases]=await Promise.all([
  db.listRows<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,queries:[Query.equal("username",[normalized]),Query.limit(100)]}),
  db.listRows<Models.Row & {username:string;userId:string}>({databaseId:DATABASE_ID,tableId:"username_aliases",queries:[Query.equal("username",[normalized]),Query.limit(100)]})
 ]);
 return !current.rows.some(row=>row.userId!==currentUserId)&&!aliases.rows.some(row=>row.userId!==currentUserId);
}
export function normalizeUsername(value:string){return value.trim().replace(/^@+/,"").toLowerCase();}
export function validateUsername(value:string){return /^[a-z][a-z0-9_]{2,23}$/.test(value);}
export async function saveMemberProfile(input:{username?:string;displayName:string;bio:string;city:string;interests:string;website:string;phone?:string;email?:string;kernelUserId?:string}){
 const user=await appwriteAccount.get();const existing=await getMemberProfile(user.$id);
 const username=normalizeUsername(input.username||existing?.username||("member_"+user.$id.slice(0,8)));
 if(!validateUsername(username))throw new Error("اسم المستخدم يجب أن يبدأ بحرف إنجليزي، ويحتوي على 3 إلى 24 حرفاً أو رقماً أو شرطة سفلية فقط.");
 // Query all matching rows (not only the first) so legacy duplicates are never silently accepted.
 const [matches,aliasMatches]=await Promise.all([
  db.listRows<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,queries:[Query.equal("username",[username]),Query.limit(100)]}),
  db.listRows<Models.Row & {username:string;userId:string}>({databaseId:DATABASE_ID,tableId:"username_aliases",queries:[Query.equal("username",[username]),Query.limit(100)]})
 ]);
 if(matches.rows.some(row=>row.userId!==user.$id)||aliasMatches.rows.some(row=>row.userId!==user.$id))throw new Error("اسم المستخدم @"+username+" محجوز حالياً أو استُخدم سابقاً بواسطة حساب آخر. اختر اسماً مختلفاً.");
 const data={userId:user.$id,username,displayName:input.displayName.trim().slice(0,70)||user.name||"عضو سند",bio:input.bio.trim().slice(0,500),city:input.city.trim().slice(0,80),interests:input.interests.trim().slice(0,300),website:input.website.trim().slice(0,180),phone:(input.phone||"").trim().slice(0,30),email:(input.email||"").trim().slice(0,254),kernelUserId:(input.kernelUserId||existing?.kernelUserId||"").trim()};
 try{
  // Reserve the previous handle permanently before releasing it on the profile row.
  if(existing?.username&&existing.username!==username){
   const previous=normalizeUsername(existing.username);
   const previousAlias=await db.listRows<Models.Row & {userId:string}>({databaseId:DATABASE_ID,tableId:"username_aliases",queries:[Query.equal("username",[previous]),Query.limit(1)]});
   if(previousAlias.rows[0]&&previousAlias.rows[0].userId!==user.$id)throw new Error("تعذر حفظ اسم المستخدم القديم لأنه مرتبط بحساب آخر. تواصل مع الدعم.");
   if(!previousAlias.rows[0])await db.createRow({databaseId:DATABASE_ID,tableId:"username_aliases",rowId:ID.unique(),data:{username:previous,userId:user.$id,createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any()),Permission.update(Role.user(user.$id)),Permission.delete(Role.user(user.$id))]});
  }
  if(existing)return await db.updateRow<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,rowId:user.$id,data});
  return await db.createRow<MemberProfile>({databaseId:DATABASE_ID,tableId:PROFILES,rowId:user.$id,data:{...data,avatarId:"",coverId:""},permissions:[Permission.read(Role.any()),Permission.update(Role.user(user.$id)),Permission.delete(Role.user(user.$id))]});
 }catch(error){
  const e=error as {code?:number;message?:string};
  if(e.code===409||/unique|duplicate|already exists/i.test(e.message||""))throw new Error("اسم المستخدم @"+username+" حُجز للتو بواسطة حساب آخر. اختر اسماً مختلفاً.");
  throw error;
 }
}
export async function uploadProfileImage(kind:"avatar"|"cover",file:File){
 const user=await appwriteAccount.get();if(!file.type.startsWith("image/"))throw new Error("يرجى اختيار صورة صالحة.");if(file.size>8*1024*1024)throw new Error("حجم الصورة يجب ألا يتجاوز 8 ميغابايت.");
 const existing=await getMemberProfile(user.$id);const oldId=kind==="avatar"?existing?.avatarId:existing?.coverId;
 const uploadedKey=await uploadProfileImageToB2(kind,file);
 const data={userId:user.$id,username:existing?.username||("member_"+user.$id.slice(0,8)),displayName:existing?.displayName||user.name||"عضو سند",bio:existing?.bio||"",city:existing?.city||"",interests:existing?.interests||"",website:existing?.website||"",avatarId:kind==="avatar"?uploadedKey:(existing?.avatarId||""),coverId:kind==="cover"?uploadedKey:(existing?.coverId||"")};
 try {
  if(existing)await db.updateRow({databaseId:DATABASE_ID,tableId:PROFILES,rowId:user.$id,data});else await db.createRow({databaseId:DATABASE_ID,tableId:PROFILES,rowId:user.$id,data,permissions:[Permission.read(Role.any()),Permission.update(Role.user(user.$id)),Permission.delete(Role.user(user.$id))]});
 } catch(error) {
  await deletePostImage(uploadedKey).catch(()=>undefined);
  throw error;
 }
 // Delete only a previous B2 object after the new key is safely saved. Legacy Appwrite files stay untouched.
 if(oldId && (oldId.startsWith(user.$id+"/avatar/") || oldId.startsWith(user.$id+"/cover/"))) await deletePostImage(oldId).catch(()=>undefined);
 return uploadedKey;
}
export async function listMemberPosts(userId:string){
 const rows=await kernelList<SocialPost>("posts");
 return hydrateSharedPosts(rows.filter(post=>post.ownerId===userId).sort((a,b)=>Date.parse(b.createdAt||"")-Date.parse(a.createdAt||"")));
}
export async function listMemberListings(userId:string){const r=await db.listRows<Models.Row & {ownerId:string;title:string;description:string;postType:string;city:string;createdAt:string}>({databaseId:DATABASE_ID,tableId:"listings",queries:[Query.equal("ownerId",[userId]),Query.orderDesc("$createdAt"),Query.limit(100)]});return r.rows;}
export async function listMemberReplies(userId:string){const r=await db.listRows<Models.Row & {ownerId:string;listingId:string;body:string;createdAt:string}>({databaseId:DATABASE_ID,tableId:"replies",queries:[Query.equal("ownerId",[userId]),Query.orderDesc("$createdAt"),Query.limit(100)]});return r.rows;}

export type SearchMember = Pick<MemberProfile, "$id" | "userId" | "username" | "displayName" | "bio" | "city" | "avatarId">;
export async function searchMemberProfiles(term: string): Promise<SearchMember[]> {
  const query = normalizeUsername(term.replace(/^.*[?&]username=/i, "").replace(/.*\/profile\//i, "").replace(/[?#].*$/, ""));
  const needle = term.trim().toLocaleLowerCase("ar");
  if (!needle) return [];

  // Profile links and explicit @handles are exact lookups. Resolve them through
  // the existing unique username index instead of scanning every profile row.
  const exactProfileLink = /[?&]username=/i.test(term)
    || /^@[a-z][a-z0-9_]{2,23}$/i.test(term.trim())
    || /\/profile\/[a-z][a-z0-9_]{2,23}(?:[?#]|$)/i.test(term.trim());
  if (exactProfileLink && validateUsername(query)) {
    const exact = await getMemberProfileByUsername(query);
    if (exact) return [{
      $id: exact.$id, userId: exact.userId, username: exact.username,
      displayName: exact.displayName, bio: exact.bio, city: exact.city, avatarId: exact.avatarId,
    }];
    return [];
  }

  const rows: MemberProfile[] = [];
  let offset = 0;
  const pageSize = 100;
  while (true) {
    const page = await db.listRows<MemberProfile>({
      databaseId: DATABASE_ID, tableId: PROFILES,
      queries: [Query.orderDesc("$createdAt"), Query.limit(pageSize), Query.offset(offset)],
    });
    rows.push(...page.rows);
    if (page.rows.length < pageSize) break;
    offset += page.rows.length;
  }
  const aliasRows = await db.listRows<Models.Row & { username: string; userId: string }>({
    databaseId: DATABASE_ID, tableId: "username_aliases",
    queries: [Query.limit(500)],
  }).catch(() => ({ rows: [] as Array<Models.Row & { username: string; userId: string }> }));
  const byId = new Map(rows.map(profile => [profile.userId, profile]));
  const aliasMatched = new Set<string>();
  for (const alias of aliasRows.rows) {
    if (alias.username?.toLowerCase().includes(query) && alias.userId) {
      aliasMatched.add(alias.userId);
      if (!byId.has(alias.userId)) {
        const profile = await getMemberProfile(alias.userId);
        if (profile) byId.set(alias.userId, profile);
      }
    }
  }
  const normalizedNeedle = needle.replace(/^@/, "");
  return [...byId.values()].filter(profile => {
    const username = (profile.username || "").toLowerCase();
    const name = (profile.displayName || "").toLocaleLowerCase("ar");
    const bio = (profile.bio || "").toLocaleLowerCase("ar");
    return aliasMatched.has(profile.userId) || username.includes(normalizedNeedle) || name.includes(needle) || bio.includes(needle);
  }).slice(0, 60).map(profile => ({
    $id: profile.$id, userId: profile.userId, username: profile.username,
    displayName: profile.displayName, bio: profile.bio, city: profile.city, avatarId: profile.avatarId,
  }));
}
