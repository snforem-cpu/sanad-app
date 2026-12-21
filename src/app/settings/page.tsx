import Link from "next/link";
import { ArrowRight, UserRound, ShieldCheck, Ban, FileText, Megaphone, ChevronLeft, LifeBuoy } from "lucide-react";

const groups = [
  { title: "حسابك", items: [
    { href: "/profile/", title: "الملف الشخصي", description: "تعديل صورتك ومعلوماتك واهتماماتك", icon: UserRound },
  ]},
  { title: "الخصوصية والأمان", items: [
    { href: "/blocked/", title: "الحسابات المحظورة", description: "عرض الحسابات التي حظرتها وإلغاء الحظر", icon: Ban },
    { href: "/privacy/", title: "سياسة الخصوصية", description: "تعرف على البيانات وكيفية استخدامها وحمايتها", icon: ShieldCheck },
  ]},
  { title: "المساعدة والتواصل", items: [\n    { href: "/support/", title: "مركز المساعدة والدعم", description: "إرسال بلاغ أو شكوى أو طلب مساعدة ومتابعة الردود", icon: LifeBuoy },\n  ]},\n  { title: "المعلومات والسياسات", items: [
    { href: "/terms/", title: "الشروط والأحكام", description: "قواعد استخدام مجتمع سند ومسؤوليات الأعضاء", icon: FileText },
    { href: "/advertising/", title: "الإعلانات الممولة", description: "كيف تعمل الإعلانات وقواعد المعلنين", icon: Megaphone },
  ]},
];

export default function SettingsPage() {
  return <main dir="rtl" className="min-h-screen bg-[#f7faf8] text-slate-800">
    <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 px-4 py-3 backdrop-blur">
      <div className="mx-auto flex max-w-2xl items-center gap-3">
        <Link href="/" aria-label="العودة للرئيسية" className="rounded-xl bg-emerald-50 p-2 text-emerald-800"><ArrowRight size={19}/></Link>
        <div><h1 className="font-black">الإعدادات</h1><p className="text-xs text-slate-500">إدارة حسابك وخصوصيتك في سند</p></div>
      </div>
    </header>
    <div className="mx-auto max-w-2xl space-y-6 px-3 py-6">
      <div className="rounded-3xl bg-gradient-to-l from-emerald-800 to-emerald-600 p-5 text-white shadow-sm">
        <p className="text-xs font-bold text-emerald-100">مساحتك في سند</p>
        <h2 className="mt-2 text-xl font-black">كل ما تحتاجه، في مكان واحد</h2>
        <p className="mt-2 text-sm leading-7 text-emerald-50">إعدادات بسيطة وواضحة تساعدك على إدارة حسابك والتعرّف على حقوقك.</p>
      </div>
      {groups.map(group=><section key={group.title}>
        <h2 className="mb-2 px-1 text-sm font-black text-slate-700">{group.title}</h2>
        <div className="overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm">
          {group.items.map((item,index)=>{const Icon=item.icon;return <Link key={item.href} href={item.href} className={"flex items-center gap-3 p-4 transition hover:bg-emerald-50/60 "+(index?"border-t border-slate-100":"")}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><Icon size={21}/></span>
            <span className="min-w-0 flex-1"><b className="block text-sm font-bold text-slate-800">{item.title}</b><span className="mt-1 block text-xs leading-6 text-slate-500">{item.description}</span></span>
            <ChevronLeft size={18} className="shrink-0 text-slate-400"/>
          </Link>})}
        </div>
      </section>)}
      <p className="px-2 text-center text-[11px] leading-6 text-slate-400">سند — معاً، الحياة أسهل.</p>
    </div>
  </main>;
}
