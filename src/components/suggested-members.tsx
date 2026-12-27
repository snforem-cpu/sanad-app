"use client";
import { useEffect,useMemo,useState } from "react";
import { ArrowLeft, MapPin, Sparkles, UserRound, UserPlus } from "lucide-react";
import { kernelCurrentUser, kernelList, type KernelRecord } from "@/lib/sanad-kernel-client";
import { getProfileImageUrl } from "@/lib/media-storage";
import { getMemberProfile, toggleSocialFollow, type MemberProfile } from "@/lib/social";

const normalize=(s:string)=>s.trim().toLocaleLowerCase("ar").replace(/[ًٌٍَُِّْـ]/g,"");
const tokens=(s:string)=>normalize(s).split(/[،,;|\s]+/).filter(x=>x.length>1);
type FollowRow=KernelRecord & {ownerId:string;userId:string;reactionType:string};
type FeedRow=KernelRecord & {userId:string;topics:string;eventType:string};
type BlockRow=KernelRecord & {blockerId:string;blockedId:string};
type Suggestion={profile:MemberProfile;score:number;reason:string;avatarUrl:string};

export default function SuggestedMembers({compact=false}:{compact?:boolean}){
 const [rows,setRows]=useState<Suggestion[]>([]);
 const [busy,setBusy]=useState<string|null>(null);
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 useEffect(()=>{let alive=true;async function load(){
  setLoading(true);setError("");
  try{
   const user=await kernelCurrentUser();
   const me=await getMemberProfile(user.$id);
   const [profiles,reactions,events,blocks]=await Promise.all([
    kernelList<MemberProfile>("profiles"),
    kernelList<FollowRow>("reactions"),
    kernelList<FeedRow>("feed_events"),
    kernelList<BlockRow>("blocks"),
   ]);
   if(!alive)return;
   const follows=reactions.filter(x=>x.reactionType==="social_follow");
   const followed=new Set(follows.filter(x=>x.userId===user.$id).map(x=>x.ownerId));
   const blocked=new Set(blocks.flatMap(x=>x.blockerId===user.$id?[x.blockedId]:x.blockedId===user.$id?[x.blockerId]:[]));
   const mutualSources=[...followed];
   const followedByFollowed=new Set(follows.filter(x=>mutualSources.includes(x.userId)).map(x=>x.ownerId));
   const myInterests=[...new Set([...tokens(me?.interests||""),...events.filter(x=>x.userId===user.$id).flatMap(x=>tokens(x.topics||""))])];
   const myCity=normalize(me?.city||"");
   const suggestions=profiles.filter(p=>p.userId&&p.userId!==user.$id&&!followed.has(p.userId)&&!blocked.has(p.userId)&&p.username)
    .map(profile=>{
     const interests=tokens(profile.interests||"");
     const shared=interests.filter(x=>myInterests.some(y=>x===y||x.includes(y)||y.includes(x)));
     const sameCity=!!myCity&&normalize(profile.city||"")===myCity;
     const network=followedByFollowed.has(profile.userId);
     const score=shared.length*5+(sameCity?4:0)+(network?3:0)+(profile.bio?1:0);
     const reason=shared.length?"اهتمامات مشتركة":sameCity?"من مدينتك":network?"ضمن شبكة متابعاتك":"قد يناسب اهتماماتك";
     return {profile,score,reason,avatarUrl:""};
    }).sort((a,b)=>b.score-a.score||(a.profile.displayName||a.profile.username).localeCompare(b.profile.displayName||b.profile.username,"ar")).slice(0,compact?4:40);
   const hydrated=await Promise.all(suggestions.map(async item=>{
    if(!item.profile.avatarId||!item.profile.avatarId.includes("/avatar/"))return item;
    try{return {...item,avatarUrl:await getProfileImageUrl("avatar",item.profile.avatarId,item.profile.userId)};}catch{return item;}
   }));
   if(alive)setRows(hydrated);
  }catch{if(alive)setError("تعذر تحميل الاقتراحات حالياً. حاول تحديث الصفحة.");}
  finally{if(alive)setLoading(false);}
 }void load();return()=>{alive=false}},[compact]);
 async function follow(id:string){if(busy)return;setBusy(id);try{await toggleSocialFollow(id);setRows(old=>old.filter(x=>x.profile.userId!==id));}catch{setError("تعذرت متابعة هذا الحساب. حاول مرة أخرى.");}finally{setBusy(null)}}
 const visible=useMemo(()=>rows,[rows]);
 return <section className={compact?"rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm":"space-y-4"}>
  <div className="flex items-center justify-between gap-3">
   <div className="flex items-center gap-2"><span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-sanad-700"><Sparkles size={18}/></span><div><h2 className="font-black text-slate-900">قد يهمك</h2><p className="text-[11px] text-slate-500">حسابات ومجتمعات نقترحها لك</p></div></div>
   {compact&&<a href="./suggestions/" className="inline-flex items-center gap-1 text-xs font-bold text-sanad-700">عرض الكل <ArrowLeft size={14}/></a>}
  </div>
  {loading?<p className="py-5 text-center text-sm text-slate-400">نبحث عن حسابات مناسبة لك...</p>:error?<p role="status" className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">{error}</p>:visible.length===0?<div className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">لا توجد اقتراحات جديدة الآن. سنعرض لك حسابات أخرى مع انضمام أعضاء جدد.</div>:
   <div className={compact?"mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2":"grid grid-cols-1 gap-3 sm:grid-cols-2"}>
    {visible.map(({profile,reason,avatarUrl})=><article key={profile.userId} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
     <a href={`${compact?"./":"../"}profile/?username=${encodeURIComponent(profile.username)}`} className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full bg-emerald-100 text-sanad-700">
      {avatarUrl?<img src={avatarUrl} alt="" className="h-full w-full object-cover"/>:<UserRound size={22}/>}
     </a>
     <div className="min-w-0 flex-1">
      <a href={`${compact?"./":"../"}profile/?username=${encodeURIComponent(profile.username)}`} className="block truncate text-sm font-black text-slate-800 hover:text-sanad-700">{profile.displayName||profile.username}</a>
      <p className="truncate text-[11px] text-slate-500">@{profile.username}</p>
      <p className="mt-1 flex items-center gap-1 truncate text-[10px] font-semibold text-emerald-700">{profile.city?<><MapPin size={11}/>{profile.city} · </>:null}{reason}</p>
     </div>
     <button type="button" disabled={busy===profile.userId} onClick={()=>void follow(profile.userId)} aria-label={`متابعة ${profile.displayName||profile.username}`} className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-2 text-[11px] font-bold text-white disabled:opacity-50"><UserPlus size={14}/>{busy===profile.userId?"...":"متابعة"}</button>
    </article>)}
   </div>}
  {!compact&&<p className="text-center text-[11px] text-slate-400">تتغير الاقتراحات حسب الاهتمامات والمدينة وشبكة المتابعة، ويمكنك متابعة أي حساب أو تجاهل اقتراحه.</p>}
 </section>;
}
