"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Search, Users, FileText, MessageCircleQuestion, HandHeart, BriefcaseBusiness, LoaderCircle, X } from "lucide-react";
import AuthPanel from "@/components/auth-panel";
import AccountProfileButton from "@/components/account-profile-button";
import ProfileIdentity from "@/components/profile-identity";
import { listSocialPosts, searchMemberProfiles } from "@/lib/social";
import { listListings } from "@/lib/listings";
import { recordContentView } from "@/lib/content-views";

type Filter = "all" | "people" | "posts" | "questions" | "requests" | "offers";
type Result = { type: Exclude<Filter,"all">; id:string; title:string; body:string; href:string; ownerId:string; ownerName:string; createdAt?:string; avatarId?:string; city?:string; status?:string; mediaId?:string };
const filters: {id:Filter;label:string;icon:typeof Search}[] = [
 {id:"all",label:"الكل",icon:Search},{id:"people",label:"الأشخاص",icon:Users},{id:"posts",label:"المنشورات",icon:FileText},
 {id:"questions",label:"الأسئلة",icon:MessageCircleQuestion},{id:"requests",label:"طلبات المساعدة",icon:HandHeart},{id:"offers",label:"عروض الخدمات",icon:BriefcaseBusiness},
];
const clean=(value:string)=>value.toLocaleLowerCase("ar").normalize("NFKC").replace(/[ًٌٍَُِّْـ]/g,"").trim();
function extractUsername(value:string){
 const match=value.match(/(?:[?&]username=)([^&#]+)/i);
 if(match)return decodeURIComponent(match[1]).replace(/^@/,"");
 const handle=value.match(/^@?([a-z][a-z0-9_]{2,23})$/i);
 return handle?handle[1]:"";
}
export default function SearchPage(){
 const [term,setTerm]=useState("");
 const [submitted,setSubmitted]=useState("");
 const [filter,setFilter]=useState<Filter>("all");
 const [results,setResults]=useState<Result[]>([]);
 const [loading,setLoading]=useState(false);
 const [searched,setSearched]=useState(false);
 const [error,setError]=useState("");
 useEffect(()=>{const params=new URLSearchParams(window.location.search);const q=params.get("q")||params.get("username")||"";if(q){setTerm(q);setSubmitted(q);}},[]);
 useEffect(()=>{if(!submitted.trim())return;let active=true;setLoading(true);setError("");
  (async()=>{try{
   const q=submitted.trim(),needle=clean(q),username=extractUsername(q);
   const [people,posts,listings]=await Promise.all([
    searchMemberProfiles(username||q),
    listSocialPosts(),
    listListings(),
   ]);
   const found:Result[]=[];
   for(const p of people){found.push({type:"people",id:p.userId,title:p.displayName||"عضو سند",body:[p.username?"@"+p.username:"",p.bio||"",p.city||""].filter(Boolean).join(" · "),href:"/sanad-app/profile/?username="+encodeURIComponent(p.username||""),ownerId:p.userId,ownerName:p.displayName||"عضو سند",avatarId:p.avatarId,city:p.city});}
   for(const p of posts){const hay=clean([p.body,p.ownerName,p.sharedOriginal?.body||""].join(" "));if(hay.includes(needle)|| (username&&p.ownerId.toLowerCase()===username)){found.push({type:"posts",id:p.$id,title:"منشور من المجتمع",body:p.body||p.sharedOriginal?.body||"منشور مرفق بوسائط",href:"/sanad-app/community/#post-"+p.$id,ownerId:p.ownerId,ownerName:p.ownerName||"عضو سند",createdAt:p.createdAt,mediaId:p.mediaId});}}
   for(const item of listings){const type=(item.postType??item.kind)==="question"?"questions":item.postType==="offer"?"offers":"requests";const hay=clean([item.title,item.description,item.category,...item.skills,item.ownerName||""].join(" "));if(hay.includes(needle)|| (username&&item.ownerId?.toLowerCase()===username)){found.push({type,id:item.id,title:item.title,body:item.description,href:type==="questions"?"/sanad-app/#question-"+item.id:"/sanad-app/services/#listing-"+item.id,ownerId:item.ownerId||"",ownerName:item.ownerName||"عضو سند",createdAt:item.createdAt,city:item.city,status:item.status});}}
   if(active){setResults(found);setSearched(true);}
  }catch{if(active){setError("تعذر تنفيذ البحث حالياً. يرجى المحاولة مرة أخرى.");setResults([]);setSearched(true);}}
  finally{if(active)setLoading(false);}})();
  return()=>{active=false};
 },[submitted]);
 const visible=useMemo(()=>results.filter(x=>filter==="all"||x.type===filter),[results,filter]);
 function submit(e:React.FormEvent){e.preventDefault();const value=term.trim();if(!value)return;setFilter("all");setSubmitted(value);const url=new URL(window.location.href);url.searchParams.set("q",value);window.history.replaceState({}, "",url.toString());}
 const counts=useMemo(()=>Object.fromEntries(filters.map(f=>[f.id,f.id==="all"?results.length:results.filter(r=>r.type===f.id).length])) as Record<Filter,number>,[results]);
 return <main dir="rtl" className="min-h-screen bg-[#f7faf8] pb-24">
  <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 backdrop-blur"><div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:py-3"><a href="../" aria-label="العودة للرئيسية" className="rounded-xl bg-emerald-50 p-2 text-sanad-700"><ArrowRight size={19}/></a><div className="min-w-0 flex-1"><h1 className="font-black">البحث في سند</h1><p className="text-[11px] text-slate-500">اعثر على الأشخاص والمحتوى والخدمات</p></div><AuthPanel/><AccountProfileButton/></div></header>
  <section className="mx-auto max-w-3xl space-y-4 px-3 py-5">
   <form onSubmit={submit} className="flex items-center gap-2 rounded-2xl border border-emerald-100 bg-white p-2 shadow-sm focus-within:ring-2 focus-within:ring-emerald-100"><Search size={20} className="mr-2 shrink-0 text-sanad-600"/><input autoFocus value={term} onChange={e=>setTerm(e.target.value)} placeholder="ابحث عن شخص أو منشور أو سؤال أو خدمة..." className="min-w-0 flex-1 bg-transparent px-2 py-2.5 text-sm outline-none"/>{term&&<button type="button" aria-label="مسح البحث" onClick={()=>{setTerm("");setSubmitted("");setResults([]);setSearched(false)}} className="rounded-lg p-2 text-slate-400"><X size={17}/></button>}<button disabled={!term.trim()||loading} className="rounded-xl bg-sanad-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">بحث</button></form>
   <div className="flex gap-2 overflow-x-auto pb-1">{filters.map(item=>{const Icon=item.icon;return <button key={item.id} type="button" onClick={()=>setFilter(item.id)} className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-bold transition ${filter===item.id?"border-emerald-600 bg-emerald-50 text-sanad-700":"border-slate-200 bg-white text-slate-600"}`}><Icon size={14}/>{item.label}{searched&&<span className="text-[10px] opacity-70">{counts[item.id]}</span>}</button>})}</div>
   {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
   {loading?<div className="flex items-center justify-center gap-2 rounded-2xl bg-white py-16 text-sm text-slate-500"><LoaderCircle className="animate-spin" size={18}/> جارٍ البحث في سند...</div>:!searched?<div className="rounded-2xl border border-dashed border-emerald-200 bg-white px-5 py-12 text-center"><Search size={30} className="mx-auto text-emerald-600"/><b className="mt-3 block">ماذا تبحث عنه؟</b><p className="mt-1 text-sm text-slate-500">اكتب اسماً أو اسم مستخدم أو كلمة من منشور أو سؤال أو طلب أو عرض.</p></div>:visible.length?visible.map(item=><div key={item.type+":"+item.id} role="link" tabIndex={0} onClick={()=>{if(item.type==="posts")void recordContentView({targetType:"social_post",targetId:item.id,ownerId:item.ownerId,source:"search"});else if(item.type!=="people"&&item.ownerId)void recordContentView({targetType:"listing",targetId:item.id,ownerId:item.ownerId,source:"search"});window.location.href=item.href}} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();if(item.type==="posts")void recordContentView({targetType:"social_post",targetId:item.id,ownerId:item.ownerId,source:"search"});else if(item.type!=="people"&&item.ownerId)void recordContentView({targetType:"listing",targetId:item.id,ownerId:item.ownerId,source:"search"});window.location.href=item.href}}} className="block cursor-pointer rounded-2xl border border-slate-100 bg-white p-4 shadow-sm transition hover:border-emerald-200">
    <div className="flex items-start gap-3">{item.type==="people"?<ProfileIdentity userId={item.ownerId} name={item.ownerName} size={42} className="text-sm font-bold"/>:<div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-emerald-50 text-sanad-700">{item.type==="posts"?<FileText size={19}/>:item.type==="questions"?<MessageCircleQuestion size={19}/>:item.type==="requests"?<HandHeart size={19}/>:<BriefcaseBusiness size={19}/>}</div>}<div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><b className="text-sm font-black">{item.title}</b><span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] text-slate-600">{filters.find(f=>f.id===item.type)?.label}</span>{item.status&&<span className="text-[10px] text-emerald-700">{item.status==="completed"?"مكتمل":"مفتوح"}</span>}</div><p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{item.body}</p><p className="mt-2 text-[11px] text-slate-400">{item.type==="people"?(item.body||"ملف شخصي"):`${item.ownerName}${item.city?" · "+item.city:""}${item.createdAt?" · "+new Date(item.createdAt).toLocaleDateString("ar"):""}`}</p></div></div>
   </div>):<div className="rounded-2xl bg-white px-5 py-12 text-center"><Search size={28} className="mx-auto text-slate-300"/><b className="mt-3 block">لا توجد نتائج مطابقة</b><p className="mt-1 text-sm text-slate-500">جرّب كلمات مختلفة أو اختر تصنيفاً آخر.</p></div>}
  </section>
  <nav aria-label="التنقل السريع" className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-3 pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur md:hidden"><a href="../" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600">الرئيسية</a><a href="../community/" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600">المجتمع</a><a href="../services/" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600">الطلبات والعروض</a><span className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-sanad-700"><Search size={18}/>البحث</span></nav>
 </main>;
}
