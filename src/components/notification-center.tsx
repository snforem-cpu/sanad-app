"use client";
import {useCallback,useEffect,useState} from "react";
import {Bell} from "lucide-react";
import {appwriteAccount,appwriteClient} from "@/lib/appwrite";
import {listMyNotifications} from "@/lib/community";
type Props={onOpenInbox:(conversationId:string|null)=>void};
export default function NotificationCenter(_:Props){
 const [unread,setUnread]=useState(0),[ready,setReady]=useState(false);
 const refresh=useCallback(async()=>{try{await appwriteAccount.get();const items=await listMyNotifications();setUnread(items.filter(item=>!item.read).length);setReady(true);}catch{setUnread(0);setReady(true);}},[]);
 useEffect(()=>{let active=true,stop:(()=>void)|null=null;const load=async()=>{try{const user=await appwriteAccount.get();if(!active)return;const items=await listMyNotifications();if(active)setUnread(items.filter(item=>!item.read).length);stop=appwriteClient.subscribe("databases.sanad.tables.notifications.rows",event=>{const row=event.payload as {recipientId?:string};if(row?.recipientId===user.$id)void refresh();});}catch{if(active)setUnread(0);}finally{if(active)setReady(true);}};void load();const onAuth=()=>{setReady(false);void refresh();};const onFocus=()=>void refresh();window.addEventListener("sanad-auth-changed",onAuth);window.addEventListener("focus",onFocus);const timer=window.setInterval(()=>void refresh(),45000);return()=>{active=false;stop?.();window.removeEventListener("sanad-auth-changed",onAuth);window.removeEventListener("focus",onFocus);window.clearInterval(timer);};},[refresh]);
 return <a href="./notifications/" aria-label={unread>0?"الإشعارات، "+unread+" غير مقروء":"كل الإشعارات"} title={unread>0?unread+" إشعار غير مقروء":"كل الإشعارات"} className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-200 hover:bg-emerald-50"><Bell size={18}/>{ready&&unread>0&&<span aria-live="polite" className="absolute -right-1.5 -top-1.5 grid min-h-[19px] min-w-[19px] place-items-center rounded-full border-2 border-white bg-rose-600 px-1 text-[10px] font-black leading-none text-white shadow-sm">{unread>99?"99+":unread}</span>}</a>;
}
