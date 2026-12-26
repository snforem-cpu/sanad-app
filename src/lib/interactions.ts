import type { Models } from "appwrite";
import { Query, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { createMemberNotification } from "@/lib/community";
import { kernelCreate, kernelDelete, kernelList, kernelRead } from "@/lib/sanad-kernel-client";

const db = new TablesDB(appwriteClient);
const DATABASE_ID = "sanad";
async function blockedBetween(firstId:string,secondId:string){
  const [a,b]=await Promise.all([
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[firstId]),Query.equal("blockedId",[secondId]),Query.limit(1)]}),
    db.listRows({databaseId:DATABASE_ID,tableId:"user_blocks",queries:[Query.equal("blockerId",[secondId]),Query.equal("blockedId",[firstId]),Query.limit(1)]}),
  ]);
  return a.rows.length>0||b.rows.length>0;
}

export type InteractionTarget = "listing" | "reply";
export type ReactionType = "like" | "endorse";
export type InteractionSummary = {
  likeCount: number;
  endorseCount: number;
  liked: boolean;
  endorsed: boolean;
};
export type FollowSummary = { followerCount: number; following: boolean };

type InteractionRow = Models.Row & {
  $id: string; targetType: InteractionTarget; targetId: string;
  userId: string; reactionType: ReactionType | "question_follow";
};
type FollowerRow = Models.Row & {
  $id: string; listingId: string; userId: string;
};

export async function getInteractionSummaries(targetType:InteractionTarget,targetIds:string[]):Promise<Record<string,InteractionSummary>>{
 const summaries:Record<string,InteractionSummary>={};
 for(const id of targetIds)summaries[id]={likeCount:0,endorseCount:0,liked:false,endorsed:false};
 if(!targetIds.length)return summaries;
 let currentUserId="";try{currentUserId=(await appwriteAccount.get()).$id}catch{}
 const rows=await kernelList<InteractionRow & {createdAt?:string}>("reactions");
 for(const row of rows){
  const summary=summaries[row.targetId];
  if(!summary||row.targetType!==targetType)continue;
  if(row.reactionType==="like"){summary.likeCount++;if(row.userId===currentUserId)summary.liked=true;}
  else if(row.reactionType==="endorse"){summary.endorseCount++;if(row.userId===currentUserId)summary.endorsed=true;}
 }
 return summaries;
}

export async function toggleReaction(targetType:InteractionTarget,targetId:string,reactionType:ReactionType):Promise<void>{
 const user=await appwriteAccount.get();
 const parent=targetType==="listing"
  ?await kernelRead<Models.Row & {ownerId:string;listingId?:string}>("listings",targetId)
  :await kernelRead<Models.Row & {ownerId:string;listingId?:string}>("answers",targetId);
 const ownerId=String(parent.ownerId||"");
 if(ownerId&&ownerId!==user.$id&&await blockedBetween(user.$id,ownerId))throw new Error("لا يمكنك التفاعل بسبب الحظر بين الحسابين.");
 const rows=await kernelList<InteractionRow>("reactions");
 const existing=rows.find(row=>row.targetType===targetType&&row.targetId===targetId&&row.userId===user.$id&&row.reactionType===reactionType);
 if(existing){await kernelDelete("reactions",existing.$id);return;}
 await kernelCreate("reactions",{targetType,targetId,userId:user.$id,reactionType,createdAt:new Date().toISOString()});
 if(reactionType==="like"&&ownerId)await createMemberNotification({recipientId:ownerId,type:targetType==="listing"?"listing_like":"reply_like",title:"إعجاب جديد",body:(user.name||"أحد أعضاء سند")+" أعجب بـ"+(targetType==="listing"?"سؤالك أو منشورك.":"ردك."),targetType:"listing",targetId:targetType==="listing"?targetId:String(parent.listingId||targetId)});
}

export async function getFollowSummaries(listingIds:string[]):Promise<Record<string,FollowSummary>>{
 const summaries:Record<string,FollowSummary>={};
 for(const id of listingIds)summaries[id]={followerCount:0,following:false};
 if(!listingIds.length)return summaries;
 let currentUserId="";try{currentUserId=(await appwriteAccount.get()).$id}catch{}
 const rows=await kernelList<InteractionRow>("reactions");
 for(const row of rows){
  const summary=summaries[row.targetId];
  if(!summary||row.targetType!=="listing"||row.reactionType!=="question_follow")continue;
  summary.followerCount++;if(row.userId===currentUserId)summary.following=true;
 }
 return summaries;
}

export async function toggleQuestionFollow(listingId:string):Promise<void>{
 const user=await appwriteAccount.get();
 const listing=await kernelRead<Models.Row & {ownerId:string}>("listings",listingId);
 const ownerId=String(listing.ownerId||"");
 if(ownerId&&ownerId!==user.$id&&await blockedBetween(user.$id,ownerId))throw new Error("لا يمكنك متابعة هذا السؤال بسبب الحظر.");
 const rows=await kernelList<InteractionRow>("reactions");
 const existing=rows.find(row=>row.targetType==="listing"&&row.targetId===listingId&&row.userId===user.$id&&row.reactionType==="question_follow");
 if(existing){await kernelDelete("reactions",existing.$id);return;}
 await kernelCreate("reactions",{targetType:"listing",targetId:listingId,userId:user.$id,reactionType:"question_follow",createdAt:new Date().toISOString()});
 if(ownerId)await createMemberNotification({recipientId:ownerId,type:"question_follow",title:"عضو جديد يتابع سؤالك",body:(user.name||"أحد أعضاء سند")+" بدأ بمتابعة سؤالك.",targetType:"listing",targetId:listingId});
}
