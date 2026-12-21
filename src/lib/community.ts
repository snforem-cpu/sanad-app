"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { Functions, ID, Permission, Query, Role, TablesDB } from "appwrite";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { supportAction } from "@/lib/support";

const db=new TablesDB(appwriteClient), functions=new Functions(appwriteClient), databaseId="sanad";
export type ReportTarget="listing"|"reply"|"post"|"comment"|"user"|"message";
export type CollaborationStatus="proposed"|"in_progress"|"completed"|"cancelled";
export type Notice={id:string;type:string;title:string;body:string;targetType:string;targetId:string;read:boolean;createdAt:string};

async function userId(){return (await appwriteAccount.get()).$id;}

export async function reportContent(input:{targetType:ReportTarget;targetId:string;targetOwnerId?:string;reason:string;details?:string}){
 const reporterId=await userId();
 if(!input.targetId||!input.reason.trim())throw new Error("يرجى تحديد سبب البلاغ.");
 if(input.targetOwnerId===reporterId)throw new Error("لا يمكنك الإبلاغ عن محتوى حسابك.");
 const labels:Record<ReportTarget,string>={listing:"طلب أو عرض",reply:"رد",post:"منشور",comment:"تعليق",user:"حساب",message:"رسالة"};
 const details=[input.reason.trim(),(input.details||"").trim()].filter(Boolean).join("\n\n");
 const result=await supportAction<{ticket:unknown}>({
  action:"support-create",category:"report",
  subject:"بلاغ عن "+labels[input.targetType],
  details:"سبب البلاغ: "+details,
  targetReference:input.targetType+":"+input.targetId,
 });
 return result.ticket;
}

export async function blockMember(blockedId:string){
 const blockerId=await userId();
 if(!blockedId||blockedId===blockerId)throw new Error("لا يمكنك حظر هذا الحساب.");
 const found=await db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[blockerId]),Query.equal("blockedId",[blockedId]),Query.limit(1)]});
 if(found.rows[0])return;
 await db.createRow({databaseId,tableId:"user_blocks",rowId:ID.unique(),data:{blockerId,blockedId,createdAt:new Date().toISOString()},permissions:[Permission.read(Role.user(blockerId)),Permission.delete(Role.user(blockerId))]});
}
export async function unblockMember(blockedId:string){
 const blockerId=await userId();
 const found=await db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[blockerId]),Query.equal("blockedId",[blockedId]),Query.limit(1)]});
 if(found.rows[0])await db.deleteRow({databaseId,tableId:"user_blocks",rowId:found.rows[0].$id});
}
export async function listMyBlockedMembers(){
 const blockerId=await userId();
 const result=await db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[blockerId]),Query.orderDesc("$createdAt"),Query.limit(100)]});
 return result.rows as unknown as Array<{ $id:string;blockedId:string;createdAt:string }>;
}
export async function getBlockedMemberIds():Promise<string[]>{
 const uid=await userId();
 const [outgoing,incoming]=await Promise.all([
  db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[uid]),Query.limit(500)]}),
  db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockedId",[uid]),Query.limit(500)]}),
 ]);
 return [...new Set([...outgoing.rows.map((x:any)=>x.blockedId),...incoming.rows.map((x:any)=>x.blockerId)])];
}

export async function startCollaboration(listingId:string){
 const uid=await userId();
 const listing=await db.getRow({databaseId,tableId:"listings",rowId:listingId}) as any;
 if(!listing.ownerId||listing.ownerId===uid)throw new Error("لا يمكنك بدء تعاون مع نفسك.");
 if(listing.postType==="question")throw new Error("إدارة التعاون متاحة للطلبات والعروض فقط.");
 const [outgoingBlock,incomingBlock]=await Promise.all([
  db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[uid]),Query.equal("blockedId",[listing.ownerId]),Query.limit(1)]}),
  db.listRows({databaseId,tableId:"user_blocks",queries:[Query.equal("blockerId",[listing.ownerId]),Query.equal("blockedId",[uid]),Query.limit(1)]}),
 ]);
 if(outgoingBlock.rows.length||incomingBlock.rows.length)throw new Error("لا يمكن بدء التعاون بسبب الحظر بين الحسابين.");
 const existing=await db.listRows({databaseId,tableId:"collaborations",queries:[Query.equal("listingId",[listingId]),Query.equal("requesterId",[uid]),Query.equal("status",["proposed","in_progress"]),Query.limit(1)]});
 if(existing.rows[0])return existing.rows[0];
 const now=new Date().toISOString();
 return db.createRow({databaseId,tableId:"collaborations",rowId:ID.unique(),data:{listingId,listingTitle:listing.title,listingType:listing.postType||listing.kind,requesterId:uid,ownerId:listing.ownerId,updatedBy:uid,requesterCompleted:false,ownerCompleted:false,status:"proposed",startedAt:now,updatedAt:now},permissions:[Permission.read(Role.user(uid)),Permission.update(Role.user(uid)),Permission.read(Role.user(listing.ownerId)),Permission.update(Role.user(listing.ownerId))]});
}
export async function updateCollaborationStatus(collaborationId:string,status:CollaborationStatus){
 const uid=await userId();
 const row=await db.getRow({databaseId,tableId:"collaborations",rowId:collaborationId}) as any;
 if(row.requesterId!==uid&&row.ownerId!==uid)throw new Error("هذه الخطوة متاحة لطرفي التعاون فقط.");
 if(row.status==="completed"||row.status==="cancelled")throw new Error("تم إغلاق هذا التعاون ولا يمكن تغيير حالته.");
 if(status==="in_progress"&&row.status==="proposed"&&uid!==row.ownerId)throw new Error("قبول بدء التعاون متاح لصاحب العرض أو الطلب فقط.");
 const now=new Date().toISOString();
 if(status==="completed"){
  if(row.status!=="in_progress")throw new Error("ابدأ التعاون أولاً قبل تأكيد إكماله.");
  const requesterCompleted=Boolean(row.requesterCompleted)||uid===row.requesterId;
  const ownerCompleted=Boolean(row.ownerCompleted)||uid===row.ownerId;
  const bothConfirmed=requesterCompleted&&ownerCompleted;
  return db.updateRow({databaseId,tableId:"collaborations",rowId:collaborationId,data:{requesterCompleted,ownerCompleted,status:bothConfirmed?"completed":"in_progress",updatedAt:now,updatedBy:uid,...(bothConfirmed?{completedAt:now}:{})}});
 }
 return db.updateRow({databaseId,tableId:"collaborations",rowId:collaborationId,data:{status,updatedAt:now,updatedBy:uid}});

}
export async function listMyCollaborations(){
 const uid=await userId();
 const [a,b]=await Promise.all([
  db.listRows({databaseId,tableId:"collaborations",queries:[Query.equal("requesterId",[uid]),Query.orderDesc("updatedAt"),Query.limit(100)]}),
  db.listRows({databaseId,tableId:"collaborations",queries:[Query.equal("ownerId",[uid]),Query.orderDesc("updatedAt"),Query.limit(100)]}),
 ]);
 const rows=new Map<string,any>();for(const x of [...a.rows,...b.rows])rows.set(x.$id,x);
 const ids=[...rows.keys()];
 if(!ids.length)return [];
 const reviewRows=await db.listRows({databaseId,tableId:"reviews",queries:[Query.equal("collaborationId",ids),Query.equal("reviewerId",[uid]),Query.limit(100)]});
 const reviewedIds=new Set(reviewRows.rows.map((row:any)=>row.collaborationId));
 return Promise.all([...rows.values()].map(async row=>{
  let listingType=row.listingType||"";
  if(!listingType&&row.listingId){try{const listing=await db.getRow({databaseId,tableId:"listings",rowId:row.listingId}) as any;listingType=listing.postType||listing.kind||"";}catch{}}
  return {...row,listingType,reviewedByMe:reviewedIds.has(row.$id)};
 }));
}
export async function submitCollaborationReview(input:{collaborationId:string;reviewedUserId:string;rating:number;comment:string}){
 const uid=await userId();
 if(!Number.isInteger(input.rating)||input.rating<1||input.rating>5)throw new Error("التقييم يجب أن يكون من نجمة إلى خمس نجوم.");
 const collaboration=await db.getRow({databaseId,tableId:"collaborations",rowId:input.collaborationId}) as any;
 if(collaboration.status!=="completed")throw new Error("يمكن تقييم التعاون بعد إكماله فقط.");
 const listing=await db.getRow({databaseId,tableId:"listings",rowId:collaboration.listingId}) as any;
 if((listing.postType||listing.kind)!=="offer")throw new Error("التقييم متاح للخدمات والمهارات المعروضة فقط.");
 if(uid!==collaboration.requesterId||input.reviewedUserId!==collaboration.ownerId)throw new Error("التقييم مخصص لصاحب الخدمة من الشخص الذي استفاد منها.");
 const duplicate=await db.listRows({databaseId,tableId:"reviews",queries:[Query.equal("collaborationId",[input.collaborationId]),Query.equal("reviewerId",[uid]),Query.limit(1)]});
 if(duplicate.rows.length)throw new Error("لقد قيّمت هذا التعاون بالفعل.");
 return db.createRow({databaseId,tableId:"reviews",rowId:ID.unique(),data:{collaborationId:input.collaborationId,reviewerId:uid,reviewedUserId:input.reviewedUserId,rating:input.rating,comment:input.comment.trim().slice(0,1000),createdAt:new Date().toISOString()},permissions:[Permission.read(Role.any()),Permission.delete(Role.user(uid))]});
}
export async function getMemberRating(memberId:string){
 const result=await db.listRows({databaseId,tableId:"reviews",queries:[Query.equal("reviewedUserId",[memberId]),Query.limit(500)]});
 const ratings=result.rows.map((x:any)=>Number(x.rating)).filter((x:number)=>x>=1&&x<=5);
 return {count:ratings.length,average:ratings.length?Math.round(ratings.reduce((a:number,b:number)=>a+b,0)/ratings.length*10)/10:0};
}


export async function createMemberNotification(input:{recipientId:string;type:string;title:string;body:string;targetType:string;targetId:string}){
 const actorId=await userId();
 if(!input.recipientId||input.recipientId===actorId)return;
 try{
  const execution=await functions.createExecution({functionId:"6b26a094002b222b2ef7",body:JSON.stringify({action:"create-notification",...input}),async:false});
  const result=JSON.parse(execution.responseBody||"{}");
  if(execution.responseStatusCode<200||execution.responseStatusCode>=300||!result.ok)throw new Error(result.error||"notification-failed");
 }catch(error){console.error("SANAD notification could not be saved",error);}
}

export async function listMyNotifications():Promise<Notice[]>{
 const uid=await userId();
 const result=await db.listRows({databaseId,tableId:"notifications",queries:[Query.equal("recipientId",[uid]),Query.orderDesc("createdAt"),Query.limit(100)]});
 return result.rows.map((x:any)=>({id:x.$id,type:x.type,title:x.title,body:x.body,targetType:x.targetType||"",targetId:x.targetId||"",read:Boolean(x.read),createdAt:x.createdAt}));
}
export async function markNotificationRead(id:string){
 const uid=await userId(),row=await db.getRow({databaseId,tableId:"notifications",rowId:id}) as any;
 if(row.recipientId!==uid)throw new Error("غير مصرح.");
 await db.updateRow({databaseId,tableId:"notifications",rowId:id,data:{read:true}});
}
export async function markAllNotificationsRead(){
 const uid=await userId(),rows=await db.listRows({databaseId,tableId:"notifications",queries:[Query.equal("recipientId",[uid]),Query.equal("read",[false]),Query.limit(100)]});
 await Promise.all(rows.rows.map((x:any)=>db.updateRow({databaseId,tableId:"notifications",rowId:x.$id,data:{read:true}})));
}
