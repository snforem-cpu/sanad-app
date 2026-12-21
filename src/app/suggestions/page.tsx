"use client";
import { ArrowRight, Sparkles } from "lucide-react";
import AuthPanel from "@/components/auth-panel";
import SuggestedMembers from "@/components/suggested-members";
export default function SuggestionsPage(){
 return <main dir="rtl" className="min-h-screen bg-[#f7faf8]">
  <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 px-4 py-3"><div className="mx-auto flex max-w-4xl items-center gap-3"><a href="../" aria-label="العودة للرئيسية" className="rounded-xl bg-emerald-50 p-2 text-sanad-700"><ArrowRight size={18}/></a><div className="flex-1"><b className="font-black">قد يهمك</b><p className="text-[11px] text-slate-500">حسابات ومجتمعات نقترحها لك</p></div><AuthPanel/></div></header>
  <div className="mx-auto max-w-4xl space-y-4 px-3 py-5 sm:px-5"><div className="rounded-2xl bg-gradient-to-l from-emerald-700 to-emerald-600 p-5 text-white"><div className="flex items-center gap-2"><Sparkles size={20}/><h1 className="text-xl font-black">قد يهمك</h1></div><p className="mt-2 text-sm leading-7 text-emerald-50">اكتشف أعضاء سند الذين قد يشاركونك الاهتمامات أو المدينة أو شبكة العلاقات.</p></div><SuggestedMembers/></div>
 </main>;
}
