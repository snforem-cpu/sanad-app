"use client";
import {useEffect,useRef,useState} from "react";
import {sanadApi} from "@/lib/sanad-runtime";
import {subscribeToIncomingMessages,type DirectMessage} from "@/lib/messaging";

type Props={onOpenInbox:(conversationId:string|null)=>void};
export default function MessagingNotifications({onOpenInbox}:Props){
 const [permission,setPermission]=useState<NotificationPermission|"unsupported">("default");
 const [notice,setNotice]=useState<DirectMessage|null>(null);
 const [questionNotice,setQuestionNotice]=useState<{listingId:string}|null>(null);
 const unsubscribe=useRef<(()=>void)|null>(null);
 const handledMessageIds=useRef(new Set<string>());
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 useEffect(()=>{
  if(typeof window==="undefined"||!("Notification" in window))setPermission("unsupported");else setPermission(Notification.permission);
  let active=true;
  const showIncoming=(message:DirectMessage)=>{
   if(!message.id||handledMessageIds.current.has(message.id))return;
   handledMessageIds.current.add(message.id);
   if(handledMessageIds.current.size>300){const oldest=handledMessageIds.current.values().next().value;if(oldest)handledMessageIds.current.delete(oldest);}
   window.dispatchEvent(new CustomEvent("sanad-message-received",{detail:message}));
   setNotice(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setNotice(null),7000);
   if("Notification" in window&&Notification.permission==="granted")new Notification("رسالة جديدة في سند",{body:message.body.slice(0,120),tag:"sanad-"+message.conversationId});
  };
  const connect=async()=>{
   if(!active||unsubscribe.current)return;
   try{
    const session=await sanadApi.session() as {identity?:{$id?:string}};
    const userId=session.identity?.$id;if(!userId||!active)return;
    unsubscribe.current=subscribeToIncomingMessages(userId,showIncoming);
   }catch{/* signed-out users reconnect after auth */}
  };
  const disconnect=()=>{unsubscribe.current?.();unsubscribe.current=null;};
  const onAuth=()=>{disconnect();void connect();};
  const onQuestion=(event:Event)=>{const detail=(event as CustomEvent<{listingId?:string}>).detail;if(detail?.listingId)setQuestionNotice({listingId:detail.listingId});};
  window.addEventListener("sanad-auth-changed",onAuth);
  window.addEventListener("sanad-question-updated",onQuestion);
  void connect();
  return()=>{active=false;window.removeEventListener("sanad-auth-changed",onAuth);window.removeEventListener("sanad-question-updated",onQuestion);disconnect();if(timer.current)clearTimeout(timer.current);};
 },[]);
 async function enableNotifications(){if(!("Notification" in window)){setPermission("unsupported");return;}setPermission(await Notification.requestPermission());}
 return <>
  <button type="button" onClick={enableNotifications} disabled={permission==="unsupported"} title="إظهار تنبيه عند وصول رسالة جديدة أثناء فتح الموقع" className="min-h-10 rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-bold text-slate-600 disabled:opacity-50 sm:px-3 sm:text-xs"><span className="sm:hidden">{permission==="granted"?"تنبيهات ✓":"تنبيهات"}</span><span className="hidden sm:inline">{permission==="granted"?"التنبيهات مفعّلة":permission==="denied"?"اسمح بالتنبيهات من المتصفح":permission==="unsupported"?"التنبيهات غير مدعومة":"تفعيل التنبيهات"}</span></button>
  {questionNotice&&<div dir="rtl" role="status" className="fixed bottom-4 right-4 z-[121] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-sky-100 bg-white p-4 shadow-2xl"><b className="text-sm text-slate-900">تحديث جديد على سؤال تتابعه</b><p className="mt-1 text-xs leading-6 text-slate-600">أُضيفت إجابة جديدة. افتح السؤال للاطلاع عليها.</p><div className="mt-3 flex gap-2"><button type="button" onClick={()=>{window.dispatchEvent(new CustomEvent("sanad-open-question",{detail:{listingId:questionNotice.listingId}}));setQuestionNotice(null);}} className="flex-1 rounded-xl bg-sanad-600 py-2.5 text-xs font-bold text-white">عرض السؤال</button><button type="button" onClick={()=>setQuestionNotice(null)} className="rounded-xl bg-slate-100 px-3 py-2.5 text-xs text-slate-500">إغلاق</button></div></div>}
  {notice&&<div dir="rtl" role="status" className="fixed bottom-4 left-4 z-[120] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-emerald-100 bg-white p-4 shadow-2xl"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><b className="text-sm text-slate-900">وصلتك رسالة جديدة</b><p className="mt-1 line-clamp-2 break-words text-xs leading-6 text-slate-600">{notice.body}</p></div><button type="button" onClick={()=>setNotice(null)} className="text-xs text-slate-400">إغلاق</button></div><button type="button" onClick={()=>{onOpenInbox(notice.conversationId);setNotice(null);}} className="mt-3 w-full rounded-xl bg-sanad-600 py-2.5 text-xs font-bold text-white">عرض المحادثة</button></div>}
 </>;
}
