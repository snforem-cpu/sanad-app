"use client";
import { Functions } from "appwrite";
import { appwriteClient } from "@/lib/appwrite";

const MEDIA_API_BASE = process.env.NEXT_PUBLIC_SANAD_MEDIA_API_BASE || "https://sanad-api.snforem.workers.dev";
const MEDIA_TOKEN_KEY = "sanad.media.session";
const legacyFunctions = new Functions(appwriteClient);
const LEGACY_FUNCTION_ID = "sanad-media-storage";

type WorkerResult = { ok?: boolean; token?: string; intentId?: string; uploadUrl?: string; headers?: Record<string,string>; url?: string; post?: { $id: string; mediaKeys: string }; avatarId?: string; coverId?: string; deleted?: boolean; error?: { message?: string } };
function mediaToken(){return typeof window==="undefined"?"":window.localStorage.getItem(MEDIA_TOKEN_KEY)||"";}
function storeMediaToken(token:string){if(typeof window!=="undefined")window.localStorage.setItem(MEDIA_TOKEN_KEY,token);}
function clearMediaToken(){if(typeof window!=="undefined")window.localStorage.removeItem(MEDIA_TOKEN_KEY);}
async function workerRequest<T extends WorkerResult>(path:string,options:{method?:string;body?:unknown;auth?:boolean}={}):Promise<T>{
 const headers:Record<string,string>={Accept:"application/json"};
 const token=options.auth===false?"":mediaToken();
 if(token)headers.Authorization="Bearer "+token;
 if(options.body!==undefined)headers["Content-Type"]="application/json";
 const response=await fetch(MEDIA_API_BASE+path,{method:options.method||"GET",headers,body:options.body===undefined?undefined:JSON.stringify(options.body),mode:"cors",cache:"no-store",credentials:"omit"});
 const text=await response.text();let result:WorkerResult={};
 try{result=text?JSON.parse(text):{};}catch{throw new Error("استجابة خدمة الوسائط غير صالحة.");}
 if(!response.ok)throw new Error(result.error?.message||"تعذر الاتصال بخدمة وسائط سند ("+response.status+").");
 return result as T;
}

/** Establish the companion media session after the primary SANAD kernel login. */
export async function ensureMediaSession(email:string,password:string,displayName:string):Promise<void>{
 const normalized=email.trim().toLowerCase();
 let response=await fetch(MEDIA_API_BASE+"/api/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({email:normalized,password}),mode:"cors",credentials:"omit"});
 let result:WorkerResult={};try{result=await response.json();}catch{throw new Error("تعذر قراءة استجابة ربط خدمة الصور.");}
 if(response.status===401){
  response=await fetch(MEDIA_API_BASE+"/api/v1/auth/register",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({email:normalized,password,displayName:displayName.trim().slice(0,70)||"عضو سند"}),mode:"cors",credentials:"omit"});
  try{result=await response.json();}catch{throw new Error("تعذر قراءة استجابة إنشاء حساب الوسائط.");}
  if(response.status===409){
   response=await fetch(MEDIA_API_BASE+"/api/v1/auth/login",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({email:normalized,password}),mode:"cors",credentials:"omit"});
   try{result=await response.json();}catch{throw new Error("تعذر قراءة استجابة تسجيل دخول الوسائط.");}
  }
 }
 if(!response.ok||!result.token)throw new Error(result.error?.message||"تعذر ربط حسابك بخدمة الصور.");
 storeMediaToken(result.token);
}
export async function logoutMediaSession():Promise<void>{
 const token=mediaToken();
 try{if(token)await workerRequest("/api/v1/auth/logout",{method:"POST",body:{}});}finally{clearMediaToken();}
}

async function uploadIntent(file:File,purpose:"post"|"avatar"|"cover"):Promise<string>{
 if(!mediaToken())throw new Error("أعد تسجيل الدخول لربط حسابك بمخزن الصور.");
 const intent=await workerRequest<WorkerResult>("/api/v1/media/upload-intents",{method:"POST",body:{purpose,contentType:file.type,sizeBytes:file.size}});
 if(!intent.intentId||!intent.uploadUrl)throw new Error("لم يتم استلام بيانات رفع الصورة.");
 const headers:Record<string,string>={...(intent.headers||{}),Authorization:"Bearer "+mediaToken()};
 const uploaded=await fetch(intent.uploadUrl,{method:"PUT",headers,body:file,mode:"cors",credentials:"omit"});
 const text=await uploaded.text();let result:WorkerResult={};try{result=text?JSON.parse(text):{};}catch{}
 if(!uploaded.ok||!result.ok)throw new Error(result.error?.message||"تعذر رفع الصورة إلى مخزن سند.");
 return intent.intentId;
}

export async function createPostMedia(files:File[]):Promise<{keys:string[];shadowPostId:string}>{
 if(!files.length)return{keys:[],shadowPostId:""};
 const intents:string[]=[];
 for(const file of files)intents.push(await uploadIntent(file,"post"));
 const result=await workerRequest<WorkerResult>("/api/v1/social/posts",{method:"POST",body:{body:"",mediaIntentIds:intents}});
 if(!result.post?.$id)throw new Error("تعذر ربط الصور بالمنشور.");
 let keys:string[]=[];try{const parsed=JSON.parse(result.post.mediaKeys||"[]");if(Array.isArray(parsed))keys=parsed.filter((key):key is string=>typeof key==="string");}catch{}
 if(keys.length!==files.length)throw new Error("لم تُربط جميع الصور بالمنشور.");
 return{keys,shadowPostId:result.post.$id};
}
export async function deleteMediaShadowPost(id:string):Promise<void>{
 if(!id)return;
 await workerRequest("/api/v1/social/posts/"+encodeURIComponent(id),{method:"DELETE"});
}
export async function uploadProfileImageToB2(kind:"avatar"|"cover",file:File):Promise<string>{
 const intentId=await uploadIntent(file,kind);
 const result=await workerRequest<WorkerResult>("/api/v1/me/media/"+kind,{method:"POST",body:{intentId}});
 const key=kind==="avatar"?result.avatarId:result.coverId;
 if(!key)throw new Error("لم يتم ربط الصورة بالملف الشخصي.");
 return key;
}

const profileImageCache=new Map<string,{url:string;expiresAt:number}>();
const profileImagePending=new Map<string,Promise<string>>();
async function workerViewUrl(key:string):Promise<string>{
 const result=await workerRequest<WorkerResult>("/api/v1/media/view?key="+encodeURIComponent(key),{auth:false});
 if(!result.url)throw new Error("تعذر إنشاء رابط عرض الصورة.");
 return result.url;
}
async function legacyInvoke(payload:Record<string,unknown>){
 const execution=await legacyFunctions.createExecution({functionId:LEGACY_FUNCTION_ID,body:JSON.stringify(payload),async:false});
 if(execution.responseStatusCode<200||execution.responseStatusCode>=300)throw new Error("تعذر عرض ملف وسائط قديم.");
 let result:WorkerResult;try{result=JSON.parse(execution.responseBody||"{}");}catch{throw new Error("استجابة خدمة الوسائط القديمة غير صالحة.");}
 if(!result.ok)throw new Error(result.error?.message||"تعذر عرض ملف وسائط قديم.");
 return result;
}
export async function getProfileImageUrl(kind:"avatar"|"cover",key:string,userId:string):Promise<string>{
 const cacheKey=userId+":"+kind+":"+key,cached=profileImageCache.get(cacheKey);
 if(cached&&cached.expiresAt>Date.now()+60_000)return cached.url;
 const pending=profileImagePending.get(cacheKey);if(pending)return pending;
 const request=workerViewUrl(key).catch(async()=>{const result=await legacyInvoke({action:"create-profile-view",kind,key,userId});if(!result.url)throw new Error("تعذر إنشاء رابط عرض صورة الملف الشخصي.");return result.url;}).then(url=>{profileImageCache.set(cacheKey,{url,expiresAt:Date.now()+50*60_000});return url;}).finally(()=>profileImagePending.delete(cacheKey));
 profileImagePending.set(cacheKey,request);return request;
}
export async function getPublicPostImageUrl(postId:string,key:string):Promise<string>{
 try{return await workerViewUrl(key);}catch{const result=await legacyInvoke({action:"create-view",postId,key});if(!result.url)throw new Error("تعذر إنشاء رابط عرض الصورة.");return result.url;}
}
export async function deletePostImage(key:string):Promise<void>{
 await legacyInvoke({action:"delete",key});
}
