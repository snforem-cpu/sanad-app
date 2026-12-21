"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Models } from "appwrite";
import { ID } from "appwrite";
import { LogOut } from "lucide-react";
import { appwriteAccount } from "@/lib/appwrite";
import { getMemberProfile, saveMemberProfile } from "@/lib/social";

export default function AuthPanel() {
  const [user, setUser] = useState<Models.User<Models.Preferences> | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const openAuth = () => setOpen(true);
    window.addEventListener("sanad-open-auth", openAuth);
    return () => window.removeEventListener("sanad-open-auth", openAuth);
  }, []);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [open]);

  useEffect(() => {
    let mounted = true;
    appwriteAccount.get()
      .then((currentUser) => {
        if (mounted) setUser(currentUser);
      })
      .catch(() => {
        if (mounted) setUser(null);
      });
    return () => { mounted = false; };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      if (mode === "signup") {
        await appwriteAccount.create({
          userId: ID.unique(),
          email: email.trim(),
          password,
          name: displayName.trim() || "عضو سند",
        });
      }
      await appwriteAccount.createEmailPasswordSession({ email: email.trim(), password });
      const currentUser = await appwriteAccount.get();
      setUser(currentUser);
      void getMemberProfile(currentUser.$id).then(existing => existing || saveMemberProfile({displayName:currentUser.name||"عضو سند",bio:"",city:"",interests:"",website:""})).catch(() => {});
      window.dispatchEvent(new Event("sanad-auth-changed"));
      setMessage(mode === "signup" ? "تم إنشاء حسابك وتسجيل الدخول بنجاح." : "تم تسجيل الدخول بنجاح.");
      setPassword("");
      setOpen(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر إكمال العملية. تحقق من البيانات وحاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true);
    try {
      await appwriteAccount.deleteSession({ sessionId: "current" });
      setUser(null);
      window.dispatchEvent(new Event("sanad-auth-changed"));
      setMessage("تم تسجيل الخروج.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر تسجيل الخروج.");
    } finally {
      setBusy(false);
    }
  }

  if (user) {
    return <div className="flex items-center gap-2">
      <button type="button" onClick={signOut} disabled={busy} title="تسجيل الخروج" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 sm:px-3 sm:text-xs"><LogOut size={15}/><span>{busy ? "جارٍ الخروج..." : "تسجيل الخروج"}</span></button>
    </div>;
  }

  return <>
    <button type="button" onClick={() => setOpen(true)} className="min-h-10 rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-[11px] font-bold text-sanad-700 sm:px-3 sm:text-xs">
      <span className="sm:hidden">دخول</span><span className="hidden sm:inline">دخول / حساب جديد</span>
    </button>
    {open && typeof document !== "undefined" && createPortal(<div onClick={(event) => { if (event.target === event.currentTarget) { setOpen(false); setMessage(""); } }} className="fixed inset-0 z-[9999] flex min-h-[100dvh] items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/70 p-3 sm:p-4">
      <form onSubmit={submit} className="max-h-[calc(100dvh-1.5rem)] w-full max-w-md shrink-0 overflow-y-auto overscroll-contain rounded-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl sm:max-h-[min(90vh,760px)] sm:p-6">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div><h2 className="text-xl font-black">مرحباً بك في سند</h2><p className="mt-1 text-xs text-slate-500">حساب واحد للتعاون مع المجتمع</p></div>
          <button type="button" onClick={() => { setOpen(false); setMessage(""); }} className="shrink-0 rounded-xl bg-slate-100 px-3 py-2 text-sm">إغلاق</button>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setMode("signup")} className={`rounded-xl p-2 text-sm font-bold ${mode === "signup" ? "bg-emerald-50 text-sanad-700" : "bg-slate-50 text-slate-500"}`}>حساب جديد</button>
          <button type="button" onClick={() => setMode("signin")} className={`rounded-xl p-2 text-sm font-bold ${mode === "signin" ? "bg-emerald-50 text-sanad-700" : "bg-slate-50 text-slate-500"}`}>تسجيل الدخول</button>
        </div>
        {mode === "signup" && <label className="mb-3 block text-sm font-bold">الاسم المعروض<input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={70} placeholder="كيف نُناديك؟" className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /></label>}
        <label className="mb-3 block text-sm font-bold">البريد الإلكتروني<input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /></label>
        <label className="block text-sm font-bold">كلمة المرور<input type="password" required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal" /><span className="mt-1 block text-[11px] font-normal text-slate-400">ثمانية أحرف على الأقل.</span></label>
        {message && <p role="status" className="mt-3 rounded-xl bg-slate-50 p-3 text-xs leading-6 text-slate-600">{message}</p>}
        <button disabled={busy} className="mt-5 w-full rounded-xl bg-sanad-600 py-3 font-bold text-white disabled:opacity-50">{busy ? "جارٍ التنفيذ..." : mode === "signup" ? "إنشاء الحساب" : "تسجيل الدخول"}</button>
      </form>
    </div>, document.body)}
  </>;
}
