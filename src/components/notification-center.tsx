"use client";
import { useEffect, useState } from "react";
import { Bell, CheckCheck, X, Heart, MessageCircle, UserPlus, Share2, HelpCircle, BriefcaseBusiness } from "lucide-react";
import { appwriteAccount, appwriteClient } from "@/lib/appwrite";
import { listMyNotifications, markAllNotificationsRead, markNotificationRead, type Notice } from "@/lib/community";
type Props={onOpenInbox:(conversationId:string|null)=>void};
const noticeMeta:Record<string,{label:string;icon:typeof Bell}> = {
 profile_follow:{label:"متابعة جديدة",icon:UserPlus},
 social_like:{label:"إعجاب بمنشورك",icon:Heart},
 social_comment:{label:"تعليق جديد",icon:MessageCircle},
 social_share:{label:"مشاركة منشورك",icon:Share2},
 listing_like:{label:"إعجاب بطلبك أو سؤالك",icon:Heart},
 reply_like:{label:"إعجاب بإجابتك",icon:Heart},
 question_follow:{label:"متابعة سؤالك",icon:HelpCircle},
 question_answer:{label:"إجابة جديدة",icon:MessageCircle},
 question_update:{label:"تحديث سؤال",icon:HelpCircle},
 message:{label:"رسالة جديدة",icon:MessageCircle},
 collaboration:{label:"تحديث تعاون",icon:BriefcaseBusiness},
};
export default function NotificationCenter({onOpenInbox}:Props){
 const [items,setItems]=useState<Notice[]>([]),[open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const unread=items.filter(x=>!x.read).length;
 async function refresh(){try{setItems(await listMyNotifications());setError("");}catch{setError("تعذر تحميل الإشعارات. تحقق من تسجيل الدخول ثم أعد المحاولة.");}}
 useEffect(()=>{let active=true;let stop:(()=>void)|null=null;const connect=async()=>{try{const user=await appwriteAccount.get();if(!active)return;stop=appwriteClient.subscribe("databases.sanad.tables.notifications.rows",event=>{const row=event.payload as {recipientId?:string};if(row?.recipientId===user.$id)void refresh();});void refresh();}catch{if(active)setItems([]);}};void connect();const auth=()=>{stop?.();stop=null;void connect();};window.addEventListener("sanad-auth-changed",auth);return()=>{active=false;stop?.();window.removeEventListener("sanad-auth-changed",auth);};},[]);
 function openDestination(item:Notice){
  setOpen(false);
  if(item.targetType==="conversation"||item.type==="message"){onOpenInbox(item.targetId);return;}
  if(item.targetType==="support_ticket"){window.location.href="./support/?ticket="+encodeURIComponent(item.targetId);return;}
  if(item.targetType==="listing"){window.dispatchEvent(new CustomEvent("sanad-open-question",{detail:{listingId:item.targetId}}));return;}
  if(item.targetType==="social_post"){window.dispatchEvent(new CustomEvent("sanad-open-social-post",{detail:{postId:item.targetId}}));return;}
  if(item.targetType==="collaboration"){window.location.href="./collaborations/";return;}
  if(item.targetType==="profile"){window.location.href="./profile/?id="+encodeURIComponent(item.targetId);return;}
  if(item.targetType==="reply"){window.location.href="./";return;}
 }
 async function readNotice(item:Notice){
  // Opening the destination must never depend on whether the read-status update succeeds.
  setItems(old=>old.map(x=>x.id===item.id?{...x,read:true}:x));
  openDestination(item);
  try{await markNotificationRead(item.id);}catch{setItems(old=>old.map(x=>x.id===item.id?{...x,read:false}:x));}
 }
 async function readAll(){setBusy(true);try{await markAllNotificationsRead();setItems(old=>old.map(x=>({...x,read:true})));}catch{setError("تعذر تحديث حالة الإشعارات.");}finally{setBusy(false);}}
 return <>
 <button type="button" onClick={()=>{setOpen(true);void refresh();}} aria-label="مركز الإشعارات" aria-expanded={open} className="relative grid h-10 w-10 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50"><Bell size={18}/>{unread>0&&<span className="absolute -left-1 -top-1 grid min-h-5 min-w-5 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-black text-white">{unread>99?"99+":unread}</span>}</button>
 {open&&<div className="fixed inset-0 z-[130] flex justify-end bg-slate-950/35" onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}}><section dir="rtl" aria-label="قائمة الإشعارات" className="flex h-full min-h-0 w-full max-w-md flex-col overflow-hidden bg-white shadow-2xl"><header className="flex items-center gap-3 border-b border-slate-100 p-4"><div className="flex-1"><h2 className="font-black">مركز الإشعارات</h2><p className="mt-1 text-xs text-slate-500">{unread} إشعارات غير مقروءة · {items.length} إجمالاً</p></div>{unread>0&&<button type="button" disabled={busy} onClick={()=>void readAll()} className="flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-sanad-700"><CheckCheck size={14}/>قراءة الكل</button>}<button type="button" aria-label="إغلاق الإشعارات" onClick={()=>setOpen(false)} className="rounded-lg bg-slate-100 p-2"><X size={17}/></button></header>
 {error&&<p role="alert" className="m-3 rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{error}</p>}
 <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{items.map(item=>{const meta=noticeMeta[item.type]||{label:"إشعار جديد",icon:Bell};const Icon=meta.icon;return <button type="button" key={item.id} onClick={()=>void readNotice(item)} aria-label={"فتح الإشعار: "+(item.title||meta.label)} className={"relative flex min-h-[112px] w-full shrink-0 cursor-pointer items-start gap-3 border-b border-slate-100 p-4 text-right transition hover:bg-emerald-50 focus:bg-emerald-50 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500 "+(item.read?"bg-white":"bg-emerald-50/60")}><span className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white text-sanad-700 shadow-sm"><Icon size={18}/></span><span className="min-w-0 flex-1"><b className="block text-sm leading-6 text-slate-900">{item.title?.trim()||meta.label}</b><span className="mt-1 block whitespace-normal break-words text-xs leading-6 text-slate-700">{item.body?.trim()||("حدث "+meta.label+" في حسابك. افتح الإشعار لعرض التفاصيل.")}</span><time className="mt-2 block text-[10px] text-slate-400">{item.createdAt?new Date(item.createdAt).toLocaleString("ar"):"وصل حديثاً"}</time><span className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-1.5 text-[11px] font-extrabold text-emerald-800">عرض المحتوى المرتبط ←</span></span>{!item.read&&<i aria-label="غير مقروء" className="mt-2 h-2 w-2 shrink-0 rounded-full bg-emerald-600"/>}</button>})}{!items.length&&!error&&<div className="p-10 text-center"><Bell className="mx-auto text-slate-300" size={30}/><p className="mt-3 text-sm font-bold text-slate-600">لا توجد إشعارات بعد</p><p className="mt-1 text-xs text-slate-400">ستظهر هنا المتابعات والإعجابات والتعليقات والمشاركات والرسائل وتحديثات الأسئلة.</p></div>}</div>
 </section></div>}
 </>;
}
