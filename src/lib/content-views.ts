"use client";

import { kernelCreate, kernelCurrentUser, kernelList } from "@/lib/sanad-kernel-client";

const VIEW_WINDOW_MS = 30 * 60 * 1000;
type ViewEvent = { $id:string; userId:string; eventType:string; targetType:string; targetId:string; ownerId:string; recipientId:number; city:string; topics:string; createdAt:string };

async function digestId(value:string):Promise<string>{
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,"0")).join("").slice(0,32);
}

export async function recordContentView(input:{
 targetType:"social_post"|"listing";targetId:string;ownerId:string;
 source?:"home_feed"|"community_feed"|"profile"|"listing_detail"|"search"|"other";
}):Promise<void>{
 if(!input.targetId||!input.ownerId)return;
 try{
  const user=await kernelCurrentUser();
  if(user.$id===input.ownerId||typeof crypto==="undefined"||!crypto.subtle)return;
  const now=Date.now(),viewerKey=await digestId(input.targetType+":"+input.targetId+":"+user.$id);
  const bucket=Math.floor(now/VIEW_WINDOW_MS);
  const rows=await kernelList<ViewEvent>("feed_events");
  if(rows.some(row=>row.userId===viewerKey&&row.targetType===input.targetType&&row.targetId===input.targetId&&row.city.startsWith("bucket:"+bucket+";")))return;
  const recipientId=Number(input.ownerId);
  if(!Number.isSafeInteger(recipientId)||recipientId<=0)return;
  await kernelCreate("feed_events",{
   userId:viewerKey,eventType:"view",targetType:input.targetType,targetId:input.targetId,
   ownerId:input.ownerId,recipientId,city:"bucket:"+bucket+";source:"+(input.source||"other"),
   topics:"",createdAt:new Date(now).toISOString(),
  });
 }catch{
  // Analytics are best-effort and never block content rendering.
 }
}

export async function listOwnedContentViews(ownerId:string):Promise<ViewEvent[]>{
 const rows=await kernelList<ViewEvent>("feed_events");
 return rows.filter(row=>row.ownerId===ownerId&&row.eventType==="view").sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
}
