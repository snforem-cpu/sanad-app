"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import { kernelCreate, kernelCurrentUser, kernelDelete, kernelList, kernelRead, kernelUpdate } from "@/lib/sanad-kernel-client";


export type ReportTarget="listing"|"reply"|"post"|"comment"|"user"|"message";
export type CollaborationStatus="proposed"|"in_progress"|"completed"|"cancelled";
export type Notice={id:string;type:string;title:string;body:string;targetType:string;targetId:string;read:boolean;createdAt:string};

async function userId(){return (await kernelCurrentUser()).$id;}
function numericId(value:string){const id=Number(value);return Number.isSafeInteger(id)&&id>0?id:0;}
type BlockRow={ $id:string; blockerId:string; blockedId:string; recipientId:number; createdAt:string };
type CollaborationRow={ $id:string; listingId:string; listingTitle:string; listingType:string; requesterId:string; ownerId:string; requesterKernelId:number; ownerKernelId:number; recipientId:number; updatedBy:string; requesterCompleted:boolean; ownerCompleted:boolean; status:CollaborationStatus; startedAt:string; updatedAt:string; completedAt?:string; };
type ReviewRow={ $id:string; collaborationId:string; reviewerId:string; reviewedUserId:string; recipientId:number; rating:number; comment:string; createdAt:string };
type NotificationRow={ $id:string; recipientId:number; type:string; title:string; body:string; targetType:string; targetId:string; read:boolean; createdAt:string };

export async function reportContent(input:{targetType:ReportTarget;targetId:string;targetOwnerId?:string;reason:string;details?:string}){
 const reporterId=await userId();
 if(!input.targetId||!input.reason.trim())throw new Error("يرجى تحديد سبب البلاغ.");
 if(input.targetOwnerId===reporterId)throw new Error("لا يمكنك الإبلاغ عن محتوى حسابك.");
 const labels:Record<ReportTarget,string>={listing:"طلب أو عرض",reply:"رد",post:"منشور",comment:"تعليق",user:"حساب",message:"رسالة"};
 const details=[input.reason.trim(),(input.details||"").trim()].filter(Boolean).join("\n\n");
 const existing=await kernelList<any>("reports");
 if(existing.some(row=>row.reporterId===reporterId&&row.targetType===input.targetType&&row.targetId===input.targetId&&["new","in_progress"].includes(String(row.status))))throw new Error("سبق أن أرسلت بلاغاً عن هذا المحتوى وما زال قيد المتابعة.");
 const id=await kernelCreate("reports",{reporterId,recipientId:numericId(input.targetOwnerId||"0"),targetType:input.targetType,targetId:input.targetId,targetOwnerId:input.targetOwnerId||"",reason:input.reason.trim().slice(0,300),details:(input.details||"").trim().slice(0,250),status:"new",createdAt:new Date().toISOString()});
 return kernelRead("reports",id);
}

export async function blockMember(blockedId:string){
 const blockerId=await userId(), blocked=numericId(blockedId);
 if(!blocked||blockedId===blockerId)throw new Error("لا يمكنك حظر هذا الحساب.");
 const rows=await kernelList<BlockRow>("blocks");
 if(rows.some(row=>row.blockerId===blockerId&&Number(row.blockedId)===blocked))return;
 await kernelCreate("blocks",{blockerId,blockedId:String(blocked),recipientId:blocked,createdAt:new Date().toISOString()});
}
export async function unblockMember(blockedId:string){
 const blockerId=await userId(),blocked=numericId(blockedId);
 const rows=await kernelList<BlockRow>("blocks");
 const row=rows.find(item=>item.blockerId===blockerId&&Number(item.blockedId)===blocked);
 if(row)await kernelDelete("blocks",row.$id);
}
export async function listMyBlockedMembers(){
 const blockerId=await userId();
 return (await kernelList<BlockRow>("blocks")).filter(row=>row.blockerId===blockerId).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt));
}
export async function getBlockedMemberIds():Promise<string[]>{
 const uid=await userId();
 const rows=await kernelList<BlockRow>("blocks");
 return [...new Set(rows.flatMap(row=>row.blockerId===uid?[row.blockedId]:Number(row.blockedId)===Number(uid)?[row.blockerId]:[]))];
}

export async function startCollaboration(listingId:string){
 const uid=await userId(),listing=await kernelRead<any>("listings",listingId);
 const ownerId=String(listing.ownerId||""),ownerKernelId=numericId(ownerId),requesterKernelId=numericId(uid);
 if(!ownerKernelId||ownerId===uid)throw new Error("لا يمكنك بدء تعاون مع نفسك.");
 if(listing.postType==="question")throw new Error("إدارة التعاون متاحة للطلبات والعروض فقط.");
 const blocks=await kernelList<BlockRow>("blocks");
 if(blocks.some(row=>(row.blockerId===uid&&Number(row.blockedId)===ownerKernelId)||(row.blockerId===ownerId&&Number(row.blockedId)===requesterKernelId)))throw new Error("لا يمكن بدء التعاون بسبب الحظر بين الحسابين.");
 const rows=await kernelList<CollaborationRow>("collaborations");
 const existing=rows.find(row=>row.listingId===listingId&&row.requesterId===uid&&["proposed","in_progress"].includes(row.status));
 if(existing)return existing;
 const now=new Date().toISOString();
 const data={listingId,listingTitle:listing.title,listingType:listing.postType||listing.kind,requesterId:uid,ownerId,requesterKernelId,ownerKernelId,recipientId:ownerKernelId,updatedBy:uid,requesterCompleted:false,ownerCompleted:false,status:"proposed",startedAt:now,updatedAt:now};
 const id=await kernelCreate("collaborations",data);
 return kernelRead<CollaborationRow>("collaborations",id);
}
export async function updateCollaborationStatus(collaborationId:string,status:CollaborationStatus){
 const uid=await userId(),row=await kernelRead<CollaborationRow>("collaborations",collaborationId);
 if(row.requesterId!==uid&&row.ownerId!==uid)throw new Error("هذه الخطوة متاحة لطرفي التعاون فقط.");
 if(row.status==="completed"||row.status==="cancelled")throw new Error("تم إغلاق هذا التعاون ولا يمكن تغيير حالته.");
 if(status==="in_progress"&&row.status==="proposed"&&uid!==row.ownerId)throw new Error("قبول بدء التعاون متاح لصاحب العرض أو الطلب فقط.");
 const now=new Date().toISOString();
 let requesterCompleted=Boolean(row.requesterCompleted),ownerCompleted=Boolean(row.ownerCompleted),nextStatus=status,completedAt=row.completedAt;
 if(status==="completed"){
  if(row.status!=="in_progress")throw new Error("ابدأ التعاون أولاً قبل تأكيد إكماله.");
  if(uid===row.requesterId)requesterCompleted=true;
  if(uid===row.ownerId)ownerCompleted=true;
  nextStatus=requesterCompleted&&ownerCompleted?"completed":"in_progress";
  if(nextStatus==="completed")completedAt=now;
 }
 const {$id,...old}=row;
 await kernelUpdate("collaborations",collaborationId,{...old,requesterCompleted,ownerCompleted,status:nextStatus,updatedAt:now,updatedBy:uid,...(completedAt?{completedAt}:{})});
 return kernelRead<CollaborationRow>("collaborations",collaborationId);
}
export async function listMyCollaborations(){
 const uid=await userId();
 const [rows,reviews]=await Promise.all([kernelList<CollaborationRow>("collaborations"),kernelList<ReviewRow>("reviews")]);
 return rows.filter(row=>row.requesterId===uid||row.ownerId===uid).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)).map(row=>({...row,reviewedByMe:reviews.some(review=>review.collaborationId===row.$id&&review.reviewerId===uid)}));
}
export async function submitCollaborationReview(input:{collaborationId:string;reviewedUserId:string;rating:number;comment:string}){
 const uid=await userId(),row=await kernelRead<CollaborationRow>("collaborations",input.collaborationId);
 if(!Number.isInteger(input.rating)||input.rating<1||input.rating>5)throw new Error("التقييم يجب أن يكون من نجمة إلى خمس نجوم.");
 if(row.status!=="completed")throw new Error("يمكن تقييم التعاون بعد إكماله فقط.");
 const listing=await kernelRead<any>("listings",row.listingId);
 if((listing.postType||listing.kind)!=="offer")throw new Error("التقييم متاح للخدمات والمهارات المعروضة فقط.");
 if(uid!==row.requesterId||input.reviewedUserId!==row.ownerId)throw new Error("التقييم مخصص لصاحب الخدمة من الشخص الذي استفاد منها.");
 const reviews=await kernelList<ReviewRow>("reviews");
 if(reviews.some(review=>review.collaborationId===input.collaborationId&&review.reviewerId===uid))throw new Error("لقد قيّمت هذا التعاون بالفعل.");
 const id=await kernelCreate("reviews",{collaborationId:input.collaborationId,reviewerId:uid,reviewedUserId:input.reviewedUserId,recipientId:row.ownerKernelId,rating:input.rating,comment:input.comment.trim().slice(0,1000),createdAt:new Date().toISOString()});
 return kernelRead<ReviewRow>("reviews",id);
}
export async function getMemberRating(memberId:string){
 const result=await kernelList<ReviewRow>("reviews");
 const ratings=result.filter(row=>row.reviewedUserId===memberId).map(row=>Number(row.rating)).filter(value=>value>=1&&value<=5);
 return {count:ratings.length,average:ratings.length?Math.round(ratings.reduce((a,b)=>a+b,0)/ratings.length*10)/10:0};
}

export async function createMemberNotification(input:{recipientId:string;type:string;title:string;body:string;targetType:string;targetId:string}){
 const actorId=await userId(),recipientId=numericId(input.recipientId);
 if(!recipientId||String(recipientId)===actorId)return;
 try{await kernelCreate("notifications",{recipientId,type:input.type,title:input.title,body:input.body,targetType:input.targetType,targetId:input.targetId,read:false,createdAt:new Date().toISOString()});}
 catch(error){console.error("SANAD notification could not be saved",error);}
}
export async function listMyNotifications():Promise<Notice[]>{
 const uid=await userId();
 const rows=await kernelList<NotificationRow>("notifications");
 return rows.filter(row=>Number(row.recipientId)===Number(uid)).sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).map(row=>({id:row.$id,type:row.type,title:row.title,body:row.body,targetType:row.targetType||"",targetId:row.targetId||"",read:Boolean(row.read),createdAt:row.createdAt}));
}
export async function markNotificationRead(id:string){
 const uid=await userId(),row=await kernelRead<NotificationRow>("notifications",id);
 if(Number(row.recipientId)!==Number(uid))throw new Error("غير مصرح.");
 const {$id,...data}=row;
 await kernelUpdate("notifications",id,{...data,read:true});
}
export async function markAllNotificationsRead(){
 const uid=await userId(),rows=await kernelList<NotificationRow>("notifications");
 await Promise.all(rows.filter(row=>Number(row.recipientId)===Number(uid)&&!row.read).map(async row=>{const {$id,...data}=row;await kernelUpdate("notifications",row.$id,{...data,read:true});}));
}
