"use client";
import {useCallback,useEffect,useState} from "react";
import {Bell} from "lucide-react";
import {kernelCurrentUser} from "@/lib/sanad-kernel-client";
import {listMyNotifications} from "@/lib/community";
type Props={onOpenInbox:(conversationId:string|null)=>void};
export default function NotificationCenter(_:Props){
 const [unread,setUnread]=useState(0),[ready,setReady]=useState(false);
 const refresh=useCallback(async()=>{try{await kernelCurrentUser();const items=await listMyNotifications();setUnread(items.filter(item=>!item.read).length);setReady(true);}catch{setUnread(0);setReady(true);}},[]);
 useEffect(()=>{let active=true;const load=()=>{if(active)void refresh();};load();const timer=window.setInterval(load,15000);const onAuth=()=>{setReady(false);load();};const onFocus=()=>load();window.addEventListener("sanad-auth-changed",onAuth);window.addEventListener("sanad-notification-created",onAuth);window.addEventListener("focus",onFocus);return()=>{active=false;window.removeEventListener("sanad-auth-changed",onAuth);window.removeEventListener("sanad-notification-created",onAuth);window.removeEventListener("focus",onFocus);window.clearInterval(timer);};},[refresh]);
 return <a href="./notifications/" aria-label={unread>0?"الإشعارات، "+unread+" غير مقروء":"كل الإشعارات"} title={unread>0?unread+" إشعار غير مقروء":"كل الإشعارات"} className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-200 hover:bg-emerald-50"><Bell size={18}/>{ready&&unread>0&&<span aria-live="polite" className="absolute -right-1.5 -top-1.5 grid min-h-[19px] min-w-[19px] place-items-center rounded-full border-2 border-white bg-rose-600 px-1 text-[10px] font-black leading-none text-white shadow-sm">{unread>99?"99+":unread}</span>}</a>;
}
