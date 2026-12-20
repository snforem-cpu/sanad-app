"use client";
import {useEffect,useState} from "react";
import {ArrowRight,ShieldCheck,Unlock} from "lucide-react";
import AuthPanel from "@/components/auth-panel";
import ProfileIdentity from "@/components/profile-identity";
import {listMyBlockedMembers,unblockMember} from "@/lib/community";
type Blocked={ $id:string;blockedId:string;createdAt:string };
export default function BlockedPage(){
 const [rows,setRows]=useState<Blocked[]>([]),[busy,setBusy]=useState(""),[error,setError]=useState(""),[loading,setLoading]=useState(true);
 async function load(){setLoading(true);try{setRows(await listMyBlockedMembers());}catch{setError("سجّل الدخول لإدارة الحسابات المحظورة.");}finally{setLoading(false);}}
 useEffect(()=>{void load();},[]);
 async function remove(id:string){setBusy(id);setError("");try{await unblockMember(id);await load();}catch(e){setError(e instanceof Error?e.message:"تعذر إلغاء الحظر.");}finally{setBusy("");}}
 return <main dir="rtl" className="min-h-screen bg-[#f7faf8]"><header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 px-4 py-3"><div className="mx-auto flex max-w-2xl items-center gap-3"><a href="../profile/" className="rounded-xl bg-emerald-50 p-2 text-sanad-700"><ArrowRight size={18}/></a><div className="flex-1"><b className="font-black">الحسابات المحظورة</b><p className="text-[11px] text-slate-500">إدارة من لا ترغب بالتواصل معهم</p></div><AuthPanel/></div></header>
 <div className="mx-auto max-w-2xl space-y-3 px-3 py-5">{error&&<p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{error}</p>}{loading?<p className="py-12 text-center text-sm text-slate-500">جارٍ التحميل...</p>:rows.map(row=><article key={row.$id} className="flex items-center gap-3 rounded-2xl border border-slate-100 bg-white p-4"><ProfileIdentity userId={row.blockedId} name="عضو محظور" size={40} className="min-w-0 flex-1 text-sm font-bold"/><button disabled={busy===row.blockedId} onClick={()=>void remove(row.blockedId)} className="flex items-center gap-1 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-sanad-700"><Unlock size={14}/>{busy===row.blockedId?"...":"إلغاء الحظر"}</button></article>)}{!rows.length&&!loading&&<div className="rounded-2xl border border-slate-100 bg-white p-8 text-center"><ShieldCheck className="mx-auto text-emerald-600" size={30}/><p className="mt-3 font-bold">لا توجد حسابات محظورة</p><p className="mt-1 text-xs text-slate-500">ستظهر هنا الحسابات التي تختار حظرها.</p></div>}</div></main>;
}
