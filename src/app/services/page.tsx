"use client";
import { useEffect,useMemo,useState } from "react";
import { sanadConfirm, sanadPrompt, sanadToast } from "@/lib/feedback";
import { ArrowRight,BriefcaseBusiness,MapPin,MessageCircle,Search,Star,CheckCircle2,Trash2,Flag,Plus,X } from "lucide-react";
import AuthPanel from "@/components/auth-panel";
import AccountProfileButton from "@/components/account-profile-button";
import ProfileIdentity from "@/components/profile-identity";
import { SUDAN_CITIES } from "@/components/city-picker";
import CityPicker from "@/components/city-picker";
import MessagingCenter from "@/components/messaging-center";
import { listListings,updateListingStatus,deleteListing,createListing } from "@/lib/listings";
import { currentSocialUser } from "@/lib/social";
import { recordContentView } from "@/lib/content-views";
import { recordFeedEvent } from "@/lib/feed";
import { startConversation } from "@/lib/messaging";
import { getMemberRating,reportContent } from "@/lib/community";
import type { Listing } from "@/lib/matching";

export default function ServicesPage(){
 const [items,setItems]=useState<Listing[]>([]);
 const [uid,setUid]=useState("");
 const [loading,setLoading]=useState(true);
 const [error,setError]=useState("");
 const [query,setQuery]=useState("");
 const [kind,setKind]=useState<"all"|"request"|"offer">("all");
 const [city,setCity]=useState("all");
 const [status,setStatus]=useState<"all"|"open"|"completed">("all");
 const [active,setActive]=useState<Listing|null>(null);
 const [busy,setBusy]=useState(false);
 const [chatOpen,setChatOpen]=useState(false);
 const [conversationId,setConversationId]=useState<string|null>(null);
 const [ratings,setRatings]=useState<Record<string,{average:number;count:number}>>({});
 const [showCreate,setShowCreate]=useState(false);
 const [createForm,setCreateForm]=useState({postType:"request" as "request"|"offer",title:"",description:"",city:"",skills:"",terms:"قابل للنقاش"});
 async function load(){
  setLoading(true);setError("");
  try{
   // The freestanding kernel HTTP loop serves one request at a time. Keep this
   // page bootstrap sequential instead of racing identity and listing requests.
   const user=await currentSocialUser().catch(()=>null);
   const rows=await listListings();
   const services=rows.filter(row=>(row.postType??row.kind)!=="question");
   setItems(services);setUid(user?.$id||"");
   // Ratings are supplementary: do not hold the primary listings page in its
   // loading state while secondary review queries are pending.
   const owners=[...new Set(services.filter(row=>(row.postType??row.kind)==="offer"&&!!row.ownerId).map(row=>row.ownerId as string))];
   void Promise.all(owners.map(async id=>[id,await getMemberRating(id).catch(()=>({average:0,count:0}))] as const))
    .then(ratingRows=>setRatings(Object.fromEntries(ratingRows)))
    .catch(()=>setRatings({}));
  }catch{setError("تعذر تحميل الطلبات والعروض حالياً.");}
  finally{setLoading(false);}
 }
 useEffect(()=>{void load()},[]);
 const filtered=useMemo(()=>items.filter(item=>
  (kind==="all"||(item.postType??item.kind)===kind)&&
  (city==="all"||item.city===city)&&
  (status==="all"||(item.status??"open")===status)&&
  (item.title+" "+item.description+" "+item.city+" "+item.skills.join(" ")).toLocaleLowerCase("ar").includes(query.trim().toLocaleLowerCase("ar"))
 ),[items,kind,city,status,query]);
 const cities=[...new Set([...SUDAN_CITIES,...items.map(x=>x.city).filter(Boolean)])].sort((a,b)=>a.localeCompare(b,"ar"));
 async function contact(){
  if(!active)return;
  if(!uid){window.dispatchEvent(new Event("sanad-open-auth"));return;}
  setBusy(true);try{const c=await startConversation(active.id);setConversationId(c.id);setChatOpen(true)}catch(e){setError(e instanceof Error?e.message:"تعذر بدء المحادثة.")}finally{setBusy(false)}
 }
 async function changeStatus(next:"open"|"completed"){
  if(!active||active.ownerId!==uid)return;
  setBusy(true);try{const updated=await updateListingStatus(active.id,next);setItems(old=>old.map(x=>x.id===updated.id?updated:x));setActive(updated)}catch(e){setError(e instanceof Error?e.message:"تعذر تحديث الحالة.")}finally{setBusy(false)}
 }
 async function remove(){
  if(!active||active.ownerId!==uid||!await sanadConfirm("هل تريد حذف هذا الطلب أو العرض نهائياً؟"))return;
  setBusy(true);try{await deleteListing(active.id);setItems(old=>old.filter(x=>x.id!==active.id));setActive(null)}catch(e){setError(e instanceof Error?e.message:"تعذر الحذف.")}finally{setBusy(false)}
 }

 async function publish(e:React.FormEvent){
  e.preventDefault();
  if(!uid){window.dispatchEvent(new Event("sanad-open-auth"));return;}
  if(!createForm.title.trim()||createForm.description.trim().length<10||!createForm.city.trim()){setError("أكمل العنوان والوصف وحدد المدينة قبل النشر.");return;}
  setBusy(true);setError("");
  try{
   const item=await createListing({kind:createForm.postType,postType:createForm.postType,title:createForm.title,description:createForm.description,category:"خدمات ومساعدة",skills:createForm.skills.split(/[،,]/).map(x=>x.trim()).filter(Boolean),city:createForm.city,remote:false,availability:"مرن",terms:createForm.terms});
   setItems(old=>[item,...old]);setActive(item);setShowCreate(false);setCreateForm({postType:"request",title:"",description:"",city:"",skills:"",terms:"قابل للنقاش"});
  }catch(e){setError(e instanceof Error?e.message:"تعذر نشر المساهمة.");}
  finally{setBusy(false);}
 }
 async function report(){
  if(!active)return;
  if(!uid){window.dispatchEvent(new Event("sanad-open-auth"));return;}
  const reason=await sanadPrompt("ما سبب الإبلاغ عن هذه المساهمة؟");if(!reason?.trim())return;
  try{await reportContent({targetType:"listing",targetId:active.id,targetOwnerId:active.ownerId,reason});sanadToast("تم استلام بلاغك بسرية.")}catch(e){setError(e instanceof Error?e.message:"تعذر إرسال البلاغ.")}
 }
 return <main dir="rtl" className="min-h-screen bg-[#f7faf8] pb-24">
  <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 backdrop-blur"><div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:py-3"><a href="../" aria-label="العودة للرئيسية" className="rounded-xl bg-emerald-50 p-2 text-sanad-700"><ArrowRight size={19}/></a><div className="min-w-0 flex-1"><h1 className="font-black">الطلبات والعروض</h1><p className="text-[11px] text-slate-500">طلبات المساعدة وعروض الخدمات والمهارات</p></div><a href="../search/" aria-label="البحث في سند" title="البحث في سند" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-emerald-100 text-sanad-700"><Search size={18}/></a><AuthPanel/><AccountProfileButton/></div></header>
  <section className="mx-auto max-w-3xl space-y-3 px-3 py-5">
   <div className="rounded-2xl bg-emerald-50 p-4"><div className="flex items-center gap-2 text-sanad-700"><BriefcaseBusiness size={19}/><b>مساحة الطلبات والعروض</b></div><p className="mt-2 text-sm leading-6 text-slate-600">مساحة تجمع احتياجات المجتمع بمهارات أفراده؛ اطلب المساعدة أو شارك خبرتك لتصل إلى من يحتاجها.</p><button type="button" onClick={()=>{if(!uid){window.dispatchEvent(new Event("sanad-open-auth"));return;}setShowCreate(true)}} className="mt-3 inline-flex items-center gap-2 rounded-xl bg-sanad-600 px-4 py-2.5 text-xs font-bold text-white"><Plus size={15}/> أضف طلباً أو عرضاً</button></div>
   <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3"><Search size={18} className="text-slate-400"/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث عن طلب أو خدمة أو مهارة..." className="w-full bg-transparent text-sm outline-none"/></div>
   <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
    <select aria-label="نوع المساهمة" value={kind} onChange={e=>setKind(e.target.value as typeof kind)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"><option value="all">كل الطلبات والعروض</option><option value="request">طلبات مساعدة</option><option value="offer">عروض خدمات ومهارات</option></select>
    <select aria-label="المدينة" value={city} onChange={e=>setCity(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs"><option value="all">كل المدن</option>{cities.map(value=><option key={value} value={value}>{value}</option>)}</select>
    <select aria-label="حالة المساهمة" value={status} onChange={e=>setStatus(e.target.value as typeof status)} className="col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs sm:col-span-1"><option value="all">كل الحالات</option><option value="open">المفتوحة فقط</option><option value="completed">المكتملة</option></select>
   </div>
   {error&&<p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
   {loading?<p className="py-16 text-center text-sm text-slate-500">جارٍ تحميل الطلبات والعروض...</p>:filtered.length?filtered.map(item=><article id={"listing-"+item.id} key={item.id} className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2"><span className={`rounded-full px-3 py-1 text-[11px] font-bold ${(item.postType??item.kind)==="request"?"bg-amber-50 text-amber-800":"bg-emerald-50 text-sanad-700"}`}>{(item.postType??item.kind)==="request"?"يطلب مساعدة":"يعرض خدمة أو مهارة"}</span><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${item.status==="completed"?"bg-slate-100 text-slate-600":"bg-emerald-50 text-emerald-700"}`}>{item.status==="completed"?"مكتمل":"مفتوح"}</span></div>
    <div className="mt-3 flex items-center justify-between gap-2"><ProfileIdentity userId={item.ownerId} name={item.ownerName||"عضو سند"} size={32} className="text-xs font-semibold"/><time className="text-[10px] text-slate-400">{new Date(item.createdAt).toLocaleDateString("ar")}</time></div>
    {(item.postType??item.kind)==="offer"&&!!item.ownerId&&ratings[item.ownerId]?.count>0&&<p className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[11px] font-bold text-amber-700"><Star size={13} fill="currentColor"/> {ratings[item.ownerId].average} ({ratings[item.ownerId].count} تقييم للخدمة)</p>}
    <h2 className="mt-3 text-lg font-black">{item.title}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{item.description}</p>
    {!!item.skills.length&&<div className="mt-3 flex flex-wrap gap-2">{item.skills.map(skill=><span key={skill} className="rounded-lg bg-slate-50 px-2 py-1 text-[11px] text-slate-600">{skill}</span>)}</div>}
    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs text-slate-500"><span><MapPin size={13} className="ml-1 inline"/>{item.city||"لم تحدد المدينة"}{item.remote?" · عن بُعد":""}</span><button type="button" onClick={()=>{setActive(item);if(item.ownerId){void recordContentView({targetType:"listing",targetId:item.id,ownerId:item.ownerId,source:"listing_detail"});void recordFeedEvent({eventType:"open",targetType:"listing",targetId:item.id,ownerId:item.ownerId,city:item.city,topics:[item.title,item.description,item.category].filter(Boolean)});}}} className="rounded-lg bg-emerald-50 px-3 py-2 font-bold text-sanad-700">التفاصيل ←</button></div>
   </article>):<div className="rounded-2xl bg-white p-8 text-center"><CheckCircle2 size={28} className="mx-auto text-emerald-600"/><b className="mt-2 block">لا توجد نتائج مطابقة</b><p className="mt-1 text-sm text-slate-500">جرّب تغيير البحث أو الفلاتر.</p></div>}
  </section>
  {active&&<div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-4"><section className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"><div className="flex items-center justify-between"><b className="text-lg font-black">تفاصيل المساهمة</b><button type="button" onClick={()=>setActive(null)} className="rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold">إغلاق</button></div><div className="mt-4"><ProfileIdentity userId={active.ownerId} name={active.ownerName||"عضو سند"} size={38} className="text-sm font-bold"/></div><h2 className="mt-4 text-xl font-black">{active.title}</h2><p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{active.description}</p><p className="mt-3 text-xs text-slate-500"><MapPin size={14} className="ml-1 inline"/>{active.city||"لم تحدد المدينة"}</p>{active.ownerId===uid?<div className="mt-5 grid gap-2 sm:grid-cols-2"><button type="button" disabled={busy} onClick={()=>void changeStatus(active.status==="completed"?"open":"completed")} className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-bold text-sanad-700">{active.status==="completed"?"إعادة فتح المساهمة":"تحديدها كمكتملة"}</button><button type="button" disabled={busy} onClick={()=>void remove()} className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-bold text-rose-700"><Trash2 size={15} className="ml-1 inline"/> حذف نهائياً</button></div>:<button type="button" disabled={busy||active.status==="completed"} onClick={()=>void contact()} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-sanad-600 py-3 text-sm font-bold text-white disabled:opacity-50"><MessageCircle size={17}/>{active.status==="completed"?"هذه المساهمة مكتملة":"تواصل مع صاحب المساهمة"}</button>}<button type="button" onClick={()=>void report()} className="mt-3 w-full rounded-xl border border-amber-200 py-2.5 text-xs font-bold text-amber-700"><Flag size={14} className="ml-1 inline"/> الإبلاغ عن المساهمة</button></section></div>}
  <nav aria-label="التنقل السريع" className="mobile-bottom-nav fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 px-3 pt-2 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur md:hidden"><a href="../" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600"><ArrowRight size={19}/>الرئيسية</a><a href="../community/" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600"><MessageCircle size={19}/>المجتمع</a><a href="../collaborations/" className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-slate-600"><BriefcaseBusiness size={19}/>تعاوناتي</a><span className="flex min-h-12 flex-col items-center justify-center gap-1 text-[11px] font-bold text-sanad-700"><BriefcaseBusiness size={19}/>الطلبات والعروض</span></nav>
  
  {showCreate&&<div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-4"><form onSubmit={publish} className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl"><div className="mb-4 flex items-center justify-between"><div><h2 className="text-lg font-black">إضافة طلب أو عرض</h2><p className="mt-1 text-xs text-slate-500">شارك ما تحتاجه أو الخدمة التي تستطيع تقديمها.</p></div><button type="button" onClick={()=>setShowCreate(false)} className="rounded-lg bg-slate-100 p-2"><X size={17}/></button></div><div className="grid grid-cols-2 gap-2"><button type="button" onClick={()=>setCreateForm(x=>({...x,postType:"request"}))} className={`rounded-xl border p-3 text-sm font-bold ${createForm.postType==="request"?"border-sanad-600 bg-emerald-50 text-sanad-700":"border-slate-200"}`}>أحتاج مساعدة</button><button type="button" onClick={()=>setCreateForm(x=>({...x,postType:"offer"}))} className={`rounded-xl border p-3 text-sm font-bold ${createForm.postType==="offer"?"border-sanad-600 bg-emerald-50 text-sanad-700":"border-slate-200"}`}>أعرض خدمة أو مهارة</button></div><label className="mt-4 block text-sm font-bold">العنوان<input required minLength={5} maxLength={100} value={createForm.title} onChange={e=>setCreateForm(x=>({...x,title:e.target.value}))} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="اكتب عنواناً واضحاً"/></label><label className="mt-3 block text-sm font-bold">التفاصيل<textarea required minLength={10} rows={4} value={createForm.description} onChange={e=>setCreateForm(x=>({...x,description:e.target.value}))} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="اشرح التفاصيل التي تساعد المجتمع على فهم مساهمتك"/></label><div className="mt-3"><CityPicker label="المدينة" value={createForm.city} onChange={value=>setCreateForm(x=>({...x,city:value}))}/></div><label className="mt-3 block text-sm font-bold">المهارات أو الكلمات المفتاحية <span className="font-normal text-slate-400">(اختياري)</span><input value={createForm.skills} onChange={e=>setCreateForm(x=>({...x,skills:e.target.value}))} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="افصل بينها بفاصلة"/></label><label className="mt-3 block text-sm font-bold">طريقة التعاون<select value={createForm.terms} onChange={e=>setCreateForm(x=>({...x,terms:e.target.value}))} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm"><option>قابل للنقاش</option><option>تطوع</option><option>مدفوع</option></select></label><button disabled={busy} className="mt-5 w-full rounded-xl bg-sanad-600 py-3 font-bold text-white disabled:opacity-50">{busy?"جارٍ النشر...":"نشر المساهمة"}</button></form></div>}
  <MessagingCenter open={chatOpen} onClose={()=>setChatOpen(false)} initialConversationId={conversationId}/>
 </main>;
}
