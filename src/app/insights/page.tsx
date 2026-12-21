"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BarChart3, Users, UserRoundPlus, FileText, MessageCircle, Heart, Share2, MessageSquareText, HelpCircle, TrendingUp, RefreshCw, Eye, Sparkles, ThumbsUp, Award } from "lucide-react";
import AuthPanel from "@/components/auth-panel";
import { getMemberInsights, type MemberInsights } from "@/lib/insights";

type Range = "7" | "30" | "90" | "all";
const ranges: { value: Range; label: string; days: number }[] = [
  { value: "7", label: "7 أيام", days: 7 },
  { value: "30", label: "30 يوماً", days: 30 },
  { value: "90", label: "90 يوماً", days: 90 },
  { value: "all", label: "كل الوقت", days: 0 },
];
const number = (value: number) => new Intl.NumberFormat("ar").format(value);
const dateLabel = (value: Date) => value.toLocaleDateString("ar", { day: "numeric", month: "short" });

function Metric({ icon: Icon, label, value, hint, tone = "emerald" }: { icon: typeof Users; label: string; value: number; hint?: string; tone?: "emerald" | "blue" | "violet" | "rose" | "amber" }) {
  const tones = {
    emerald: "bg-emerald-50 text-emerald-700",
    blue: "bg-sky-50 text-sky-700",
    violet: "bg-violet-50 text-violet-700",
    rose: "bg-rose-50 text-rose-700",
    amber: "bg-amber-50 text-amber-700",
  };
  return <div className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-2"><span className={"grid h-10 w-10 place-items-center rounded-xl " + tones[tone]}><Icon size={19}/></span><span className="text-2xl font-black tabular-nums text-slate-900">{number(value)}</span></div>
    <p className="mt-3 text-sm font-bold text-slate-700">{label}</p>
    {hint && <p className="mt-1 text-[11px] leading-5 text-slate-400">{hint}</p>}
  </div>;
}

export default function InsightsPage() {
  const [data, setData] = useState<MemberInsights | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [range, setRange] = useState<Range>("30");

  async function load(isRefresh = false) {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setError("");
    try { setData(await getMemberInsights()); }
    catch (e) {
      setData(null);
      const message = e instanceof Error ? e.message : "";
      setError(/user|session|auth|unauthorized/i.test(message) ? "سجّل الدخول أولاً لعرض رؤى حسابك وإحصاءاته." : "تعذر تحميل الإحصائيات حالياً. تحقق من الاتصال ثم حاول مرة أخرى.");
    } finally { setLoading(false); setRefreshing(false); }
  }

  useEffect(() => { void load(); }, []);

  const selected = ranges.find(x => x.value === range) || ranges[1];
  const activity = useMemo(() => {
    if (!data) return [];
    const today = new Date();
    const buckets = range === "all"
      ? Array.from({ length: 12 }, (_, index) => {
          const start = new Date(today.getFullYear(), today.getMonth() - 11 + index, 1);
          return { start, end: new Date(today.getFullYear(), today.getMonth() - 10 + index, 1), label: start.toLocaleDateString("ar", { month: "short" }) };
        })
      : range === "90"
        ? Array.from({ length: 13 }, (_, index) => {
            const start = new Date(today);
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - (13 - index) * 7);
            const end = new Date(start);
            end.setDate(end.getDate() + 7);
            return { start, end, label: dateLabel(start) };
          })
        : Array.from({ length: selected.days }, (_, index) => {
            const start = new Date(today);
            start.setHours(0, 0, 0, 0);
            start.setDate(start.getDate() - (selected.days - index - 1));
            const end = new Date(start);
            end.setDate(end.getDate() + 1);
            return { start, end, label: selected.days > 7 && index % 5 !== 0 ? "" : dateLabel(start) };
          });
    return buckets.map(bucket => {
      const events = data.events.filter(event => {
        const time = Date.parse(event.at);
        return time >= bucket.start.getTime() && time < bucket.end.getTime();
      });
      return { date: bucket.start, label: bucket.label, total: events.length, content: events.filter(x => x.kind === "content").length, engagement: events.filter(x => x.kind === "engagement").length, views: events.filter(x => x.kind === "views").length };
    });
  }, [data, range, selected.days]);
  const periodTotals = useMemo(() => {
    if (!data) return { content: 0, engagement: 0, views: 0, total: 0 };
    const cutoff = selected.days ? Date.now() - selected.days * 86400000 : 0;
    const events = data.events.filter(event => !cutoff || Date.parse(event.at) >= cutoff);
    return { content: events.filter(x => x.kind === "content").length, engagement: events.filter(x => x.kind === "engagement").length, views: events.filter(x => x.kind === "views").length, total: events.length };
  }, [data, selected.days]);
  const maxActivity = Math.max(1, ...activity.map(x => x.total));
  const topMax = Math.max(1, ...(data?.topContent || []).map(x => x.engagement));

  return <main dir="rtl" className="min-h-screen bg-[#f5f8f6] pb-10 text-slate-800">
    <header className="sticky top-0 z-20 border-b border-slate-100 bg-white/95 px-3 py-3 backdrop-blur sm:px-5">
      <div className="mx-auto flex max-w-5xl items-center gap-3">
        <a href="../" aria-label="العودة للرئيسية" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50"><ArrowRight size={19}/></a>
        <div className="min-w-0 flex-1"><h1 className="font-black text-slate-900">الرؤى والإحصائيات</h1><p className="text-[11px] text-slate-500">افهم أداء حسابك وتفاعل مجتمع سند مع مساهماتك</p></div>
        <button type="button" onClick={() => void load(true)} disabled={loading || refreshing} aria-label="تحديث الإحصائيات" className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-50"><RefreshCw size={17} className={refreshing ? "animate-spin" : ""}/></button>
        <AuthPanel/>
      </div>
    </header>

    <div className="mx-auto max-w-5xl space-y-5 px-3 py-5 sm:px-5 sm:py-7">
      <section className="overflow-hidden rounded-3xl bg-gradient-to-l from-emerald-950 via-emerald-800 to-emerald-600 p-5 text-white shadow-md sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl"><div className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-bold text-emerald-50"><Sparkles size={13}/> لوحة أداء حسابك</div><h2 className="mt-3 text-2xl font-black sm:text-3xl">مساحتك، وأثرها في مجتمع سند</h2><p className="mt-2 text-sm leading-7 text-emerald-50">تابع نمو جمهورك، واكتشف المحتوى الذي يلقى اهتماماً، وتعرّف على نشاطك وتفاعلات الأعضاء معك.</p></div>
          <div className="hidden h-16 w-16 place-items-center rounded-2xl border border-white/15 bg-white/10 sm:grid"><BarChart3 size={32}/></div>
        </div>
        {data && <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded-2xl border border-white/10 bg-white/10 p-3"><span className="text-xs text-emerald-100">المتابعون</span><b className="mt-1 block text-2xl font-black tabular-nums">{number(data.followers)}</b></div><div className="rounded-2xl border border-white/10 bg-white/10 p-3"><span className="text-xs text-emerald-100">المنشورات</span><b className="mt-1 block text-2xl font-black tabular-nums">{number(data.posts)}</b></div><div className="rounded-2xl border border-white/10 bg-white/10 p-3"><span className="text-xs text-emerald-100">المشاهدات</span><b className="mt-1 block text-2xl font-black tabular-nums">{number(data.viewsTotal)}</b></div><div className="rounded-2xl border border-white/10 bg-white/10 p-3"><span className="text-xs text-emerald-100">الوصول الفريد</span><b className="mt-1 block text-2xl font-black tabular-nums">{number(data.reachTotal)}</b></div></div>}
      </section>

      {error && <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm leading-7 text-amber-900">{error}<button type="button" onClick={() => void load()} className="mr-2 font-black underline">إعادة المحاولة</button></div>}
      {loading ? <div className="rounded-2xl border border-slate-100 bg-white p-12 text-center text-sm text-slate-500 shadow-sm">جارٍ جمع إحصائيات حسابك من سند...</div> : data && <>
        <section>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2"><div><h2 className="text-lg font-black">نظرة عامة</h2><p className="mt-1 text-xs text-slate-500">الأعداد الفعلية المسجلة لحسابك حتى الآن</p></div><span className="text-[10px] text-slate-400">آخر تحديث: {new Date(data.generatedAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" })}</span></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            <Metric icon={Users} label="المتابعون" value={data.followers} hint="الأعضاء الذين يتابعونك" tone="emerald"/>
            <Metric icon={UserRoundPlus} label="تتابع" value={data.following} hint="الحسابات التي تتابعها" tone="blue"/>
            <Metric icon={FileText} label="المنشورات" value={data.posts} hint="منشوراتك بما فيها المشاركات" tone="violet"/>
            <Metric icon={HelpCircle} label="الأسئلة" value={data.questions} hint="الأسئلة التي نشرتها" tone="amber"/>
            <Metric icon={MessageSquareText} label="الطلبات والعروض" value={data.listings} hint="مساهماتك المنشورة" tone="blue"/>
            <Metric icon={MessageCircle} label="الإجابات التي كتبتها" value={data.repliesWritten} hint="مشاركاتك في إجابة أسئلة المجتمع" tone="violet"/>
            <Metric icon={Heart} label="الإعجابات" value={data.likesReceived + data.listingLikes + data.replyLikes} hint="على منشوراتك وأسئلتك وإجاباتك" tone="rose"/>
            <Metric icon={Share2} label="مرات المشاركة" value={data.sharesReceived} hint="عدد مرات مشاركة منشوراتك" tone="emerald"/>
            <Metric icon={Eye} label="مشاهدات المحتوى" value={data.viewsTotal} hint="مشاهدات مسجلة للأعضاء خلال فترات مشاهدة منفصلة" tone="blue"/>
            <Metric icon={Users} label="الوصول الفريد عبر المحتوى" value={data.reachTotal} hint="حسابات فريدة لكل محتوى؛ قد يتكرر الحساب عبر منشورات مختلفة" tone="violet"/>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-black">نشاط الحساب</h2><p className="mt-1 text-xs text-slate-500">حركة النشر والتفاعل المسجلة خلال الفترة</p></div><div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">{ranges.map(item=><button key={item.value} type="button" onClick={() => setRange(item.value)} className={"rounded-lg px-3 py-2 text-[11px] font-bold transition " + (range === item.value ? "bg-white text-emerald-800 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{item.label}</button>)}</div></div>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4"><div className="rounded-xl bg-slate-50 p-3"><span className="text-[11px] text-slate-500">إجمالي النشاط</span><b className="mt-1 block text-xl font-black">{number(periodTotals.total)}</b></div><div className="rounded-xl bg-emerald-50 p-3"><span className="text-[11px] text-emerald-700">نشر ومساهمات</span><b className="mt-1 block text-xl font-black text-emerald-800">{number(periodTotals.content)}</b></div><div className="rounded-xl bg-sky-50 p-3"><span className="text-[11px] text-sky-700">تفاعلات مستلمة</span><b className="mt-1 block text-xl font-black text-sky-800">{number(periodTotals.engagement)}</b></div><div className="rounded-xl bg-violet-50 p-3"><span className="text-[11px] text-violet-700">مشاهدات</span><b className="mt-1 block text-xl font-black text-violet-800">{number(periodTotals.views)}</b></div></div>
          <div className="mt-6 flex h-36 items-end gap-1.5 sm:gap-2">{activity.map((day, index)=><div key={day.date.toISOString()} className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-1"><div title={number(day.total) + " نشاط"} className="flex h-28 w-full items-end justify-center gap-0.5"><div className="w-1/3 max-w-4 rounded-t-sm bg-emerald-500" style={{ height: (day.content / maxActivity * 100) + "%" }}/><div className="w-1/3 max-w-4 rounded-t-sm bg-sky-500" style={{ height: (day.engagement / maxActivity * 100) + "%" }}/><div className="w-1/3 max-w-4 rounded-t-sm bg-violet-500" style={{ height: (day.views / maxActivity * 100) + "%" }}/></div><span className="truncate text-[9px] text-slate-400">{day.label}</span></div>)}</div>
          <div className="mt-3 flex flex-wrap gap-4 text-[11px] text-slate-500"><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-emerald-500"/> النشر والمساهمات</span><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-sky-500"/> التفاعلات المستلمة</span><span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-sm bg-violet-500"/> المشاهدات</span></div>
          {periodTotals.total === 0 && <p className="mt-3 text-center text-xs text-slate-400">لا توجد أنشطة مسجلة خلال هذه الفترة.</p>}
        </section>

        <section>
          <div className="mb-3"><h2 className="text-lg font-black">تفاصيل التفاعل</h2><p className="mt-1 text-xs text-slate-500">كيف يتفاعل أعضاء سند مع ما تنشره</p></div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Metric icon={Heart} label="إعجابات المنشورات" value={data.likesReceived} tone="rose"/>
            <Metric icon={MessageCircle} label="تعليقات المنشورات" value={data.commentsReceived} tone="violet"/>
            <Metric icon={Share2} label="مشاركات المنشورات" value={data.sharesReceived} tone="emerald"/>
            <Metric icon={ThumbsUp} label="إعجابات الأسئلة والطلبات" value={data.listingLikes} tone="blue"/>
            <Metric icon={MessageSquareText} label="إجابات على أسئلتك" value={data.answersReceived} tone="amber"/>
            <Metric icon={Users} label="مهتمون بأسئلتك" value={data.questionFollowers} tone="emerald"/>
            <Metric icon={Heart} label="إعجابات إجاباتك" value={data.replyLikes} tone="rose"/>
            <Metric icon={Award} label="تأييد إجاباتك" value={data.replyEndorsements} tone="violet"/>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex items-center gap-2"><TrendingUp className="text-emerald-700" size={20}/><div><h2 className="font-black">المحتوى الأكثر تفاعلاً</h2><p className="text-xs text-slate-500">أفضل خمسة عناصر وفق التفاعلات المسجلة</p></div></div>
          {data.topContent.length ? <div className="space-y-3">{data.topContent.map((item, index)=><div key={item.id} className="rounded-xl border border-slate-100 p-3"><div className="flex items-start gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-emerald-50 text-sm font-black text-emerald-800">{index + 1}</span><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">{item.type}</span><span className="text-[10px] text-slate-400">{item.createdAt ? new Date(item.createdAt).toLocaleDateString("ar") : ""}</span></div><p className="mt-2 line-clamp-2 text-sm font-bold leading-6 text-slate-800">{item.title}</p><div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-500"><span><Heart size={12} className="ml-1 inline"/> {number(item.likes)}</span><span><MessageCircle size={12} className="ml-1 inline"/> {number(item.comments + item.replies)}</span><span><Share2 size={12} className="ml-1 inline"/> {number(item.shares)}</span><span><Eye size={12} className="ml-1 inline"/> {number(item.views)} مشاهدة</span><span><Users size={12} className="ml-1 inline"/> {number(item.reach)} وصول فريد</span><b className="mr-auto text-emerald-700">{number(item.engagement)} تفاعل</b></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-emerald-500" style={{ width: (item.engagement / topMax * 100) + "%" }}/></div></div></div></div>)}</div> : <p className="rounded-xl bg-slate-50 p-6 text-center text-sm text-slate-500">ستظهر هنا منشوراتك وأسئلتك عندما تنشر محتوى.</p>}
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm"><div className="mb-3 flex items-center gap-2"><Users size={19} className="text-emerald-700"/><div><h2 className="font-black">تفصيل مصادر الوصول</h2><p className="text-xs text-slate-500">المواضع التي شاهد الأعضاء المحتوى من خلالها</p></div></div>{data.sourceBreakdown.length?<div className="space-y-2">{data.sourceBreakdown.map(item=><div key={item.source} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3"><span className="text-sm font-bold text-slate-700">{item.label}</span><div className="flex gap-4 text-xs text-slate-500"><span>{number(item.views)} مشاهدة</span><b className="text-emerald-700">{number(item.reach)} وصول فريد</b></div></div>)}</div>:<p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">ستظهر مصادر الوصول بعد تسجيل مشاهدات جديدة.</p>}</section>

        <section className="rounded-2xl border border-amber-100 bg-amber-50/70 p-4">
          <div className="flex items-start gap-3"><Eye size={19} className="mt-0.5 shrink-0 text-amber-700"/><div><h2 className="text-sm font-black text-amber-950">حول دقة الإحصائيات</h2><p className="mt-1 text-xs leading-6 text-amber-900">تعرض هذه الصفحة الأرقام المسجلة فعلياً في سند للإعجابات والتعليقات والمشاركات والمتابعات والإجابات. تُسجّل المشاهدة للحساب المسجل بعد ظهور ربع بطاقة المحتوى على الأقل لمدة ثانية، وتُحتسب مرة واحدة للحساب نفسه خلال كل نافذة 30 دقيقة لكل محتوى. الوصول الفريد يحسب الحساب مرة واحدة لكل منشور أو مساهمة طوال الفترة المسجلة. لا نحتسب مشاهدات صاحب المحتوى نفسه أو الزوار غير المسجلين، ولا نعرض هوية من شاهده. مصادر الوصول تقديرية وفق موضع ظهور المحتوى داخل سند. الأرقام تبدأ بالتراكم بعد تفعيل النظام ولا تشمل المشاهدات السابقة؛ وقد يظهر الحساب نفسه في وصول عدة منشورات مختلفة.</p></div></div>
        </section>
      </>}
    </div>
  </main>;
}
