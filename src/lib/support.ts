"use client";
import { kernelCreate, kernelCurrentUser, kernelList, kernelRead, kernelUpdate } from "@/lib/sanad-kernel-client";
export type SupportStatus = "new" | "in_progress" | "waiting_user" | "resolved" | "closed";
export type SupportTicket = {
  $id: string; ticketNumber: string; requesterId: string; requesterName?: string;
  category: "report" | "complaint" | "technical" | "suggestion"; subject: string;
  details: string; targetReference?: string; status: SupportStatus; createdAt: string; updatedAt: string;
};
export type SupportMessage = { $id: string; ticketId: string; senderType: "user" | "admin"; senderId?: string; body: string; createdAt: string };
export type SupportEvent = { $id: string; ticketId: string; actorType: "user" | "admin" | "system"; eventType: string; details?: string; createdAt: string };
type TicketRow = SupportTicket & { recipientId: number };
type MessageRow = SupportMessage & { recipientId: number };
export async function supportAction<T = unknown>(payload: Record<string, unknown>): Promise<T> {
 const action=String(payload.action||"");
 const user=await kernelCurrentUser();
 const uid=user.$id, now=()=>new Date().toISOString();
 if(action==="support-create"){
  const category=String(payload.category||"technical");
  const subject=String(payload.subject||"").trim().slice(0,180);
  const details=String(payload.details||"").trim().slice(0,4000);
  if(!subject||details.length<10)throw new Error("يرجى إدخال عنوان وتفاصيل صحيحة.");
  if(!["report","complaint","technical","suggestion"].includes(category))throw new Error("نوع الطلب غير صحيح.");
  const created=now();
  const id=await kernelCreate("support_tickets",{requesterId:uid,requesterName:user.name||"عضو سند",recipientId:user.user_id,category,subject,details,targetReference:String(payload.targetReference||"").slice(0,500),status:"new",createdAt:created,updatedAt:created,ticketNumber:""});
  const ticketNumber="SND-"+id.padStart(8,"0");
  await kernelUpdate("support_tickets",id,{requesterId:uid,requesterName:user.name||"عضو سند",recipientId:user.user_id,category,subject,details,targetReference:String(payload.targetReference||"").slice(0,500),status:"new",createdAt:created,updatedAt:created,ticketNumber});
  const ticket=await kernelRead<TicketRow>("support_tickets",id);
  await kernelCreate("support_messages",{ticketId:id,senderType:"user",senderId:uid,recipientId:user.user_id,body:details,createdAt:created});
  return {ok:true,ticket} as T;
 }
 if(action==="support-my-list"){
  const tickets=await kernelList<TicketRow>("support_tickets");
  return {ok:true,tickets:tickets.filter(t=>t.requesterId===uid).sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt))} as T;
 }
 if(action==="support-my-get"){
  const id=String(payload.ticketId||"");
  const ticket=await kernelRead<TicketRow>("support_tickets",id);
  if(ticket.requesterId!==uid)throw new Error("لا تملك صلاحية الوصول إلى هذه التذكرة.");
  const messages=await kernelList<MessageRow>("support_messages");
  return {ok:true,ticket,messages:messages.filter(m=>m.ticketId===id).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))} as T;
 }
 if(action==="support-user-reply"){
  const id=String(payload.ticketId||""),body=String(payload.body||"").trim().slice(0,4000);
  if(!body)throw new Error("اكتب ردك أولاً.");
  const ticket=await kernelRead<TicketRow>("support_tickets",id);
  if(ticket.requesterId!==uid)throw new Error("لا تملك صلاحية الوصول إلى هذه التذكرة.");
  if(ticket.status==="closed")throw new Error("هذه التذكرة مغلقة.");
  const created=now();
  const messageId=await kernelCreate("support_messages",{ticketId:id,senderType:"user",senderId:uid,recipientId:user.user_id,body,createdAt:created});
  const {$id,...old}=ticket;
  await kernelUpdate("support_tickets",id,{...old,updatedAt:created});
  return {ok:true,message:await kernelRead<MessageRow>("support_messages",messageId),ticket:await kernelRead<TicketRow>("support_tickets",id)} as T;
 }
 if(action.startsWith("admin-"))throw new Error("عمليات الإدارة لم تُنقل بعد إلى صلاحيات النواة؛ لم نعد نستخدم خدمة Appwrite لها.");
 throw new Error("عملية دعم غير معروفة.");
}
