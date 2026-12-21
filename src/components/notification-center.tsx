"use client";
import {Bell} from "lucide-react";
type Props={onOpenInbox:(conversationId:string|null)=>void};
export default function NotificationCenter(_:Props){return <a href="./notifications/" aria-label="كل الإشعارات" title="كل الإشعارات" className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-emerald-200 hover:bg-emerald-50"><Bell size={18}/></a>;}
