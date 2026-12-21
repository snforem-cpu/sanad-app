import Link from "next/link";
import { ArrowRight, ShieldCheck } from "lucide-react";

export type PolicySection = { title: string; paragraphs?: string[]; bullets?: string[] };

export default function PolicyPage({ title, intro, updated, sections }: { title: string; intro: string; updated: string; sections: PolicySection[] }) {
  return <main dir="rtl" className="min-h-screen bg-[#f7faf8] text-slate-800">
    <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center gap-3">
        <Link href="/sanad-app/settings/" aria-label="العودة إلى الإعدادات" className="rounded-xl bg-emerald-50 p-2 text-emerald-800"><ArrowRight size={19}/></Link>
        <div className="min-w-0 flex-1"><b className="block font-black">سند</b><span className="text-xs text-slate-500">معاً، الحياة أسهل</span></div>
        <ShieldCheck className="text-emerald-700" size={22}/>
      </div>
    </header>
    <div className="mx-auto max-w-3xl px-3 py-6 sm:px-5 sm:py-9">
      <div className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-8">
        <p className="text-xs font-bold text-emerald-700">معلومات وسياسات سند</p>
        <h1 className="mt-2 text-2xl font-black text-slate-900 sm:text-3xl">{title}</h1>
        <p className="mt-3 text-sm leading-8 text-slate-600">{intro}</p>
        <p className="mt-3 text-[11px] text-slate-400">آخر تحديث: {updated}</p>
      </div>
      <div className="mt-4 space-y-3">
        {sections.map((section,index)=><section key={section.title} className="rounded-2xl border border-slate-100 bg-white p-5 sm:p-6">
          <h2 className="text-base font-black text-slate-900">{index+1}. {section.title}</h2>
          {section.paragraphs?.map((paragraph,i)=><p key={i} className="mt-3 text-sm leading-8 text-slate-700">{paragraph}</p>)}
          {section.bullets&&<ul className="mt-3 list-disc space-y-2 pr-5 text-sm leading-7 text-slate-700">{section.bullets.map((item,i)=><li key={i}>{item}</li>)}</ul>}
        </section>)}
      </div>
      <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold">
        <Link href="/sanad-app/privacy/" className="rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">سياسة الخصوصية</Link>
        <Link href="/sanad-app/terms/" className="rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">الشروط والأحكام</Link>
        <Link href="/sanad-app/advertising/" className="rounded-xl bg-emerald-50 px-4 py-3 text-emerald-800">سياسة الإعلانات</Link>
      </div>
      <p className="mt-6 text-center text-[11px] leading-6 text-slate-400">هذه معلومات تشغيلية عامة، ولا تُعد بديلاً عن المراجعة القانونية المتخصصة قبل الإطلاق التجاري.</p>
    </div>
  </main>;
}
