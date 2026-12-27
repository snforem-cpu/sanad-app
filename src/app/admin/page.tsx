"use client";
import Link from "next/link";
import { ShieldCheck, LockKeyhole } from "lucide-react";

export default function AdminPage(){
 return <main dir="rtl" className="grid min-h-screen place-items-center bg-[#f3f8f5] px-4 py-10">
  <section className="w-full max-w-xl rounded-3xl border border-emerald-100 bg-white p-7 text-center shadow-xl sm:p-9">
   <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><ShieldCheck size={30}/></div>
   <h1 className="mt-5 text-2xl font-black text-slate-900">إدارة سند</h1>
   <p className="mt-3 text-sm leading-7 text-slate-600">أصبحت تذاكر الدعم والبلاغات تُحفظ في نواة سند. يجري تجهيز صلاحية المشرف والتحقق الإداري داخل النواة قبل إتاحة قراءة بيانات الأعضاء أو الرد على البلاغات.</p>
   <div className="mt-5 flex items-start gap-3 rounded-2xl border border-amber-100 bg-amber-50 p-4 text-right">
    <LockKeyhole size={20} className="mt-0.5 shrink-0 text-amber-700"/>
    <p className="text-xs leading-6 text-amber-900">الوصول الإداري مغلق حالياً لحماية بيانات المستخدمين. لن تُقبل كلمة مرور إدارية من الواجهة قبل وجود تحقق وصلاحيات موثوقة من جهة الخادم.</p>
   </div>
   <Link href="/support/" className="mt-6 inline-flex rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-800">العودة إلى مركز الدعم</Link>
  </section>
 </main>;
}
