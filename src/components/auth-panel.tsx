"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";

export default function AuthPanel() {
  const supabase = getSupabaseBrowserClient();
  const [user, setUser] = useState<User | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getUser().then(({ data }) => {
      if (mounted) setUser(data.user);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (mounted) setUser(session?.user ?? null);
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [supabase]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() || "عضو سند" } },
        });
        if (error) throw error;
        setMessage(data.session
          ? "تم إنشاء الحساب وتسجيل الدخول."
          : "تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيد التسجيل.");
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        setMessage("تم تسجيل الدخول بنجاح.");
      }
      setPassword("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر إكمال العملية. حاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setBusy(true);
    const { error } = await supabase.auth.signOut();
    setMessage(error ? error.message : "تم تسجيل الخروج.");
    setBusy(false);
  }

  if (!supabase) {
    return <span className="hidden text-xs text-slate-400 sm:inline">الحسابات ستُفعّل بعد ربط قاعدة البيانات</span>;
  }

  if (user) {
    return <div className="flex items-center gap-2">
      <span className="hidden max-w-36 truncate text-xs text-slate-500 sm:inline">{user.email}</span>
      <button type="button" onClick={signOut} disabled={busy} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-50">
        {busy ? "..." : "خروج"}
      </button>
    </div>;
  }

  return <>
    <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-bold text-sanad-700">
      دخول / حساب جديد
    </button>
    {open && <div className="fixed inset-0 z-[60] flex items-end justify-center bg-slate-950/40 p-0 sm:items-center sm:p-4">
      <form onSubmit={submit} className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl sm:rounded-3xl">
        <div className="mb-5 flex items-center justify-between">
          <div><h2 className="text-xl font-black">مرحباً بك في سند</h2><p className="mt-1 text-xs text-slate-500">حساب واحد للتعاون مع المجتمع</p></div>
          <button type="button" onClick={() => { setOpen(false); setMessage(""); }} className="rounded-xl bg-slate-100 px-3 py-2 text-sm">إغلاق</button>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode("signup")} className={`rounded-xl p-2 text-sm font-bold ${mode === "signup" ? "bg-emerald-50 text-sanad-700" : "bg-slate-50 text-slate-500"}`}>حساب جديد</button>
          <button type="button" onClick={() => setMode("signin")} className={`rounded-xl p-2 text-sm font-bold ${mode === "signin" ? "bg-emerald-50 text-sanad-700" : "bg-slate-50 text-slate-500"}`}>تسجيل الدخول</button>
        </div>
        {mode === "signup" && <label className="mb-3 block text-sm font-bold">الاسم المعروض<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={70} placeholder="كيف نُناديك؟" className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /></label>}
        <label className="mb-3 block text-sm font-bold">البريد الإلكتروني<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /></label>
        <label className="block text-sm font-bold">كلمة المرور<input type="password" required minLength={6} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /><span className="mt-1 block text-[11px] font-normal text-slate-400">ستة أحرف على الأقل.</span></label>
        {message && <p role="status" className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">{message}</p>}
        <button disabled={busy} className="mt-5 w-full rounded-xl bg-sanad-600 py-3 font-bold text-white disabled:opacity-50">{busy ? "جارٍ التنفيذ..." : mode === "signup" ? "إنشاء الحساب" : "تسجيل الدخول"}</button>
      </form>
    </div>}
  </>;
}
