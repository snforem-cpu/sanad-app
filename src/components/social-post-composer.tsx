"use client";
import {useEffect,useState} from "react";
import {Camera,Send,X} from "lucide-react";
import {createSocialPost,currentSocialUser} from "@/lib/social";
import ProfileIdentity from "@/components/profile-identity";

export default function SocialPostComposer({className=""}:{className?:string}){
 const [user,setUser]=useState<{ $id:string; name:string }|null>(null);
 const [body,setBody]=useState("");
 const [files,setFiles]=useState<File[]>([]);
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 useEffect(()=>{let active=true;const sync=()=>void currentSocialUser().then(u=>{if(active)setUser({$id:u.$id,name:u.name||"عضو سند"});}).catch(()=>{if(active)setUser(null)});sync();window.addEventListener("sanad-auth-changed",sync);return()=>{active=false;window.removeEventListener("sanad-auth-changed",sync)};},[]);
 async function publish(e:React.FormEvent){e.preventDefault();if(!body.trim()&&!files.length)return;if(!user){window.dispatchEvent(new Event("sanad-open-auth"));return;}setBusy(true);setError("");try{await createSocialPost(body,files);setBody("");setFiles([]);window.dispatchEvent(new Event("sanad-social-post-created"));}catch(e){setError(e instanceof Error?e.message:"تعذر نشر المنشور.");}finally{setBusy(false);}}
 if(!user)return <section className={`rounded-2xl border border-slate-100 bg-white p-4 shadow-sm ${className}`}><button type="button" onClick={()=>window.dispatchEvent(new Event("sanad-open-auth"))} className="w-full rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-sanad-700">سجّل الدخول لكتابة منشور</button></section>;
 return <form onSubmit={publish} className={`rounded-2xl border border-slate-100 bg-white p-4 shadow-sm ${className}`}>
 <div className="mb-3 flex items-center gap-2"><ProfileIdentity userId={user.$id} name={user.name} size={40} className="text-sm font-bold"/><span className="text-xs text-slate-400">مشاركة عامة مع مجتمع سند</span></div>
 <textarea value={body} onChange={e=>setBody(e.target.value)} maxLength={3000} rows={3} placeholder="بماذا تفكر؟ شارك فكرة أو تجربة أو صورة مع الجميع..." className="w-full resize-y rounded-xl bg-slate-50 p-3 text-sm leading-7 outline-none focus:ring-2 focus:ring-emerald-200"/>
 {files.length>0&&<div className="mt-2 flex flex-wrap gap-2">{files.map((file,index)=><span key={file.name+file.size+index} className="flex items-center gap-2 rounded-xl bg-emerald-50 px-2 py-1 text-xs"><span className="max-w-40 truncate">{file.name}</span><button type="button" onClick={()=>setFiles(current=>current.filter((_,i)=>i!==index))} aria-label="إزالة الصورة"><X size={14}/></button></span>)}</div>}
 <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><label className="flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-bold text-sanad-700"><Camera size={17}/> إضافة صور<input type="file" accept="image/*" multiple className="hidden" onChange={e=>{const selected=Array.from(e.target.files||[]);setFiles(current=>[...current,...selected].slice(0,5));e.currentTarget.value="";}}/></label><button disabled={busy||(!body.trim()&&!files.length)} className="flex items-center gap-2 rounded-xl bg-sanad-600 px-5 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy?"جارٍ النشر...":"نشر للجميع"}<Send size={15}/></button></div>
 {error&&<p role="alert" className="mt-3 rounded-xl bg-rose-50 p-2 text-xs text-rose-700">{error}</p>}
 </form>;
}
