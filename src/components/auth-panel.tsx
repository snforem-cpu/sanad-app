"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Eye, EyeOff, HeartHandshake, LockKeyhole, LogOut, Mail, ShieldCheck, UserRound, X } from "lucide-react";
import { observeFirebaseUser, registerFirebaseUser, loginFirebaseUser, logoutFirebaseUser, deleteFirebaseUser } from "@/lib/firebase-client";
import type { User as FirebaseUser } from "firebase/auth";
import { getMemberProfile, saveMemberProfile } from "@/lib/social";
import { sanadApi } from "@/lib/sanad-runtime";
import { SanadApiError } from "@/lib/sanad-api";

export default function AuthPanel() {
  const [user, setUser] = useState<{ $id: string; name: string; email: string } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signup");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("");
  const [open, setOpen] = useState(false);
  const [acceptedPolicies, setAcceptedPolicies] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const signupInProgress = useRef(false);

  useEffect(() => {
    const openAuth = () => {
      setMode("signup");
      setMessage("");
      setOpen(true);
    };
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
    let active = true;
    let latestSync = 0;
    const sync = async (firebaseUser: FirebaseUser | null) => {
      const syncId = ++latestSync;
      if (!firebaseUser) {
        if (active && syncId === latestSync) {
          setUser(null);
          window.dispatchEvent(new Event("sanad-auth-changed"));
        }
        return;
      }
      try {
        if (signupInProgress.current) return;
        const session = await sanadApi.session() as { identity?: { $id?: string } };
        if (!session.identity?.$id || session.identity.$id !== firebaseUser.uid) {
          throw new Error("session-mismatch");
        }
        const profileResult = await sanadApi.getMyProfile() as { profile?: unknown };
        if (!profileResult.profile) throw new Error("profile-missing");
        if (active && syncId === latestSync) {
          setUser({ $id: firebaseUser.uid, name: firebaseUser.displayName || "عضو سند", email: firebaseUser.email || "" });
        }
      } catch (error) {
        // Do not expose a SANAD session until the Worker confirms the Firebase identity.
        if (active && syncId === latestSync) setUser(null);
        // If Firebase identity was deleted or invalidated server-side, clear its stale local session too.
        if ((error instanceof SanadApiError && error.status === 401) || (error instanceof Error && error.message === "profile-missing")) {
          try { await logoutFirebaseUser(); } catch { /* Keep the unauthenticated UI state. */ }
        }
      } finally {
        if (active && syncId === latestSync) window.dispatchEvent(new Event("sanad-auth-changed"));
      }
    };
    // onAuthStateChanged emits the initial persisted Firebase state. Do not race it
    // against a separate currentUser read while Firebase is still restoring storage.
    const unsubscribe = observeFirebaseUser(firebaseUser => { void sync(firebaseUser); });
    return () => { active = false; latestSync += 1; unsubscribe(); };
  }, []);

  function changeMode(nextMode: "signin" | "signup") {
    setMode(nextMode);
    setMessage("");
    setAcceptedPolicies(false);
    setShowPassword(false);
  }

  function closeModal() {
    setOpen(false);
    setMessage("");
    setAcceptedPolicies(false);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "signup" && !acceptedPolicies) {
      setMessage("يرجى الموافقة على شروط الاستخدام وسياسة الخصوصية للمتابعة.");
      return;
    }
    setBusy(true);
    setBusyLabel(mode === "signup" ? "الاتصال بخدمة التسجيل..." : "التحقق من بيانات الدخول...");
    setMessage("");
    let newlyCreatedUser: FirebaseUser | null = null;
    let registrationTimedOut = false;
    try {
      let firebaseUser: FirebaseUser;
      if (mode === "signup") {
        signupInProgress.current = true;
        const registration = registerFirebaseUser(email.trim(), password, displayName.trim() || "عضو سند");
        try {
          firebaseUser = await Promise.race([
            registration,
            new Promise<never>((_, reject) => setTimeout(() => {
              registrationTimedOut = true;
              reject(new Error("انتهت مهلة الاتصال بخدمة إنشاء الحساب. نتحقق من نتيجة التسجيل قبل السماح بإعادة المحاولة."));
            }, 20000)),
          ]);
          newlyCreatedUser = firebaseUser;
        } catch (registrationError) {
          if (registrationTimedOut) {
            void registration.then(async lateUser => {
              try { await deleteFirebaseUser(lateUser); } catch { try { await logoutFirebaseUser(); } catch { /* Cleanup retry required. */ } }
            }).catch(() => undefined);
          }
          if ((registrationError as { code?: string })?.code === "auth/email-already-in-use") {
            throw new Error("هذا البريد مرتبط بحساب موجود. انتقل إلى تسجيل الدخول بدلاً من إنشاء حساب مكرر.");
          }
          throw registrationError;
        }
      } else {
        firebaseUser = await Promise.race([
          loginFirebaseUser(email.trim(), password),
          new Promise<never>((_, reject) => setTimeout(() => reject(new Error("انتهت مهلة الاتصال بخدمة تسجيل الدخول. تحقق من الاتصال ثم حاول مجدداً.")), 20000)),
        ]);
      }
      const currentUser = { $id: firebaseUser.uid, name: firebaseUser.displayName || displayName.trim() || "عضو سند", email: firebaseUser.email || email.trim() };
      setBusyLabel("التحقق من جلسة سند...");
      const session = await sanadApi.session() as { identity?: { $id?: string }; profile?: unknown };
      if (session.identity?.$id !== firebaseUser.uid) throw new Error("تعذر التحقق من جلسة سند. لم يكتمل تسجيل الدخول؛ حاول مجدداً بعد استعادة الاتصال بالخدمة.");
      let profile = session.profile;
      if (!profile) {
        const existing = await sanadApi.getMyProfile() as { profile?: unknown };
        profile = existing.profile;
      }
      if (!profile) {
        if (mode !== "signup") throw new Error("هذا الحساب لا يملك ملفاً شخصياً مكتملاً في سند. تم إنهاء جلسة الدخول؛ يرجى إنشاء حساب جديد.");
        setBusyLabel("حفظ ملفك الشخصي في قاعدة بيانات سند...");
        await saveMemberProfile({ username: "member_" + firebaseUser.uid.slice(0, 8), displayName: currentUser.name, bio: "", city: "", interests: "", website: "" });
        const verified = await sanadApi.getMyProfile() as { profile?: unknown };
        if (!verified.profile) throw new Error("لم يتم تأكيد حفظ ملفك الشخصي في سند.");
      }
      setUser(currentUser);
      window.dispatchEvent(new Event("sanad-auth-changed"));
      setMessage(mode === "signup" ? "تم إنشاء حسابك وحفظ ملفك الشخصي بنجاح." : "تم تسجيل الدخول بنجاح.");
      setPassword("");
      setAcceptedPolicies(false);
      setOpen(false);
    } catch (error) {
      let cleanupFailed = false;
      if (newlyCreatedUser) {
        try { await deleteFirebaseUser(newlyCreatedUser); }
        catch { cleanupFailed = true; try { await logoutFirebaseUser(); } catch { /* Keep UI signed out. */ } }
      } else if (mode === "signin") {
        try { await logoutFirebaseUser(); } catch { /* Keep UI signed out. */ }
      }
      setUser(null);
      window.dispatchEvent(new Event("sanad-auth-changed"));
      const detail = error instanceof Error ? error.message : "تعذر إكمال العملية. تحقق من البيانات وحاول مرة أخرى.";
      setMessage(cleanupFailed
        ? "لم يكتمل حفظ الحساب في سند، وتعذر حذف هوية Firebase تلقائياً بسبب انقطاع الاتصال. تم تسجيل الخروج؛ ستُعاد محاولة التنظيف لاحقاً."
        : detail + (mode === "signup" ? " لم يُعتمد الحساب، وتم التراجع عن إنشائه في Firebase." : ""));
    } finally {
      signupInProgress.current = false;
      setBusy(false);
      setBusyLabel("");
    }
  }
  async function signOut() {
    setBusy(true);
    try {
      await logoutFirebaseUser();
      setUser(null);
      window.dispatchEvent(new Event("sanad-auth-changed"));
      setMessage("تم تسجيل الخروج.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "تعذر تسجيل الخروج.");
    } finally {
      setBusy(false);
    }
  }

  if (user && !open) {
    return <div className="flex items-center gap-2">
      <button type="button" onClick={signOut} disabled={busy} title="تسجيل الخروج" className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-extrabold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50 sm:px-3 sm:text-xs"><LogOut size={15}/><span>{busy ? "جارٍ الخروج..." : "تسجيل الخروج"}</span></button>
    </div>;
  }

  return <>
    <button type="button" onClick={() => { setMode("signup"); setMessage(""); setOpen(true); }} className="min-h-10 rounded-xl border border-emerald-200 bg-white px-2.5 py-2 text-[11px] font-bold text-sanad-700 shadow-sm transition hover:border-emerald-300 hover:bg-emerald-50 sm:px-3 sm:text-xs">
      <span className="sm:hidden">دخول</span><span className="hidden sm:inline">دخول / حساب جديد</span>
    </button>
    {open && typeof document !== "undefined" && createPortal(
      <div
        onClick={(event) => { if (event.target === event.currentTarget) closeModal(); }}
        onKeyDown={(event) => { if (event.key === "Escape") closeModal(); }}
        className="fixed inset-0 z-[9999] flex min-h-[100dvh] items-center justify-center overflow-y-auto overscroll-contain bg-slate-950/65 p-3 backdrop-blur-[3px] sm:p-5"
      >
        <section dir="rtl" role="dialog" aria-modal="true" aria-labelledby="sanad-auth-title" className="relative my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-[430px] shrink-0 overflow-y-auto overscroll-contain rounded-[28px] border border-white/70 bg-white shadow-[0_24px_90px_-24px_rgba(6,45,31,0.55)] sm:max-h-[min(92vh,820px)]">
          <div className="relative overflow-hidden bg-gradient-to-bl from-[#0d7651] via-[#16845d] to-[#2a9b70] px-6 pb-7 pt-6 text-white sm:px-8 sm:pt-7">
            <div aria-hidden="true" className="pointer-events-none absolute -left-12 -top-16 h-44 w-44 rounded-full border border-white/10 bg-white/[0.04]" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-24 h-48 w-48 rounded-full border border-white/10" />
            <button type="button" onClick={closeModal} aria-label="إغلاق النافذة" className="absolute left-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20">
              <X size={18}/>
            </button>
            <div className="relative flex items-center gap-3">
              <div className="grid h-[58px] w-[58px] shrink-0 place-items-center rounded-[19px] border border-white/25 bg-white p-2 shadow-lg shadow-emerald-950/15">
                <HeartHandshake size={34} strokeWidth={2.1} className="text-[#16845d]"/>
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-wide text-emerald-50/85">مساحة تجمعنا</p>
                <h2 id="sanad-auth-title" className="mt-0.5 text-[25px] font-black leading-tight">مرحباً بك في سند</h2>
                <p className="mt-1 text-xs font-medium text-emerald-50/90">معاً، الحياة أسهل</p>
              </div>
            </div>
            <p className="relative mt-5 max-w-[310px] text-[13px] leading-7 text-white/90">
              {mode === "signup" ? "أنشئ حسابك وكن جزءاً من مجتمع يتعاون ويتشارك الخبرات." : "سعداء بعودتك. سجّل دخولك وتابع مجتمعك."}
            </p>
            <div className="relative mt-4 flex items-center gap-2 text-[10px] font-semibold text-white/80">
              <ShieldCheck size={14}/>
              <span>مساحة مجتمعية تقوم على الثقة والتعاون</span>
            </div>
          </div>

          <form onSubmit={submit} className="px-5 pb-[calc(1.35rem+env(safe-area-inset-bottom))] pt-5 sm:px-8 sm:pt-6">
            <div className="mb-5 grid grid-cols-2 rounded-2xl bg-[#f1f7f3] p-1.5">
              <button type="button" onClick={() => changeMode("signup")} aria-pressed={mode === "signup"} className={`rounded-xl px-3 py-3 text-[13px] font-extrabold transition-all duration-200 ${mode === "signup" ? "bg-white text-[#14744f] shadow-sm ring-1 ring-emerald-100" : "text-slate-500 hover:text-slate-700"}`}>
                حساب جديد
              </button>
              <button type="button" onClick={() => changeMode("signin")} aria-pressed={mode === "signin"} className={`rounded-xl px-3 py-3 text-[13px] font-extrabold transition-all duration-200 ${mode === "signin" ? "bg-white text-[#14744f] shadow-sm ring-1 ring-emerald-100" : "text-slate-500 hover:text-slate-700"}`}>
                تسجيل الدخول
              </button>
            </div>

            <div className="space-y-4">
              {mode === "signup" && (
                <label className="block">
                  <span className="mb-2 block text-xs font-extrabold text-slate-700">الاسم المعروض</span>
                  <span className="relative block">
                    <UserRound size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-emerald-700/65"/>
                    <input value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={70} autoComplete="name" placeholder="كيف نُناديك؟" className="h-[50px] w-full rounded-2xl border border-slate-200 bg-slate-50/70 pr-11 pl-4 text-sm font-medium text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-emerald-200 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"/>
                  </span>
                </label>
              )}

              <label className="block">
                <span className="mb-2 block text-xs font-extrabold text-slate-700">البريد الإلكتروني</span>
                <span className="relative block">
                  <Mail size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-emerald-700/65"/>
                  <input type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" dir="ltr" className="h-[50px] w-full rounded-2xl border border-slate-200 bg-slate-50/70 pr-11 pl-4 text-left text-sm font-medium text-slate-800 outline-none transition placeholder:text-slate-400 hover:border-emerald-200 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"/>
                </span>
              </label>

              <label className="block">
                <span className="mb-2 block text-xs font-extrabold text-slate-700">كلمة المرور</span>
                <span className="relative block">
                  <LockKeyhole size={17} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-emerald-700/65"/>
                  <input type={showPassword ? "text" : "password"} required minLength={8} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={e => setPassword(e.target.value)} placeholder={mode === "signup" ? "أنشئ كلمة مرور قوية" : "أدخل كلمة المرور"} dir="ltr" className="h-[50px] w-full rounded-2xl border border-slate-200 bg-slate-50/70 px-11 text-left text-sm font-medium tracking-wide text-slate-800 outline-none transition placeholder:tracking-normal placeholder:text-slate-400 hover:border-emerald-200 focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-500/10"/>
                  <button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} className="absolute left-3 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-emerald-700">
                    {showPassword ? <EyeOff size={17}/> : <Eye size={17}/>}
                  </button>
                </span>
                {mode === "signup" && <span className="mt-2 block text-[11px] leading-5 text-slate-400">استخدم ثمانية أحرف على الأقل.</span>}
              </label>
            </div>

            {mode === "signup" && (
              <div className="mt-5 rounded-2xl border border-emerald-100 bg-[#f6fbf8] p-3.5">
                <div className="flex items-start gap-2.5">
                  <input id="sanad-policy-acceptance" type="checkbox" required checked={acceptedPolicies} onChange={event => setAcceptedPolicies(event.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 cursor-pointer accent-[#16845d]"/>
                  <label htmlFor="sanad-policy-acceptance" className="cursor-pointer text-[12px] leading-7 text-slate-700">
                    أوافق على <a href="/terms/" target="_blank" rel="noopener noreferrer" className="font-extrabold text-[#13754f] underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900">شروط الاستخدام</a> و<a href="/privacy/" target="_blank" rel="noopener noreferrer" className="font-extrabold text-[#13754f] underline decoration-emerald-300 underline-offset-4 hover:text-emerald-900">سياسة الخصوصية</a> الخاصة بتطبيق سند.
                  </label>
                </div>
                <p className="mt-2 pr-[29px] text-[10px] leading-5 text-slate-400">يلزم قبول الوثيقتين قبل إنشاء الحساب. يمكنك فتح كل وثيقة وقراءتها في صفحة مستقلة.</p>
              </div>
            )}

            {message && <p role="status" aria-live="polite" className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-3.5 py-3 text-xs leading-6 text-amber-800">{message}</p>}

            <button disabled={busy} className="mt-5 inline-flex min-h-[51px] w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-[#116d4a] to-[#209467] px-4 py-3 text-sm font-extrabold text-white shadow-lg shadow-emerald-900/15 transition hover:-translate-y-0.5 hover:shadow-xl hover:shadow-emerald-900/20 focus-visible:outline-emerald-600 disabled:translate-y-0 disabled:cursor-wait disabled:opacity-60">
              {busy ? (busyLabel || "جارٍ التنفيذ...") : mode === "signup" ? "إنشاء حسابي في سند" : "تسجيل الدخول"}
              {!busy && <ArrowLeft size={17}/>}
            </button>

            <p className="mt-4 text-center text-[10px] leading-6 text-slate-400">
              {mode === "signup" ? "بانضمامك إلى سند، تصبح جزءاً من مجتمع يصنع الفرق بالتعاون." : "مرحباً بعودتك إلى مجتمع سند."}
            </p>
          </form>
        </section>
      </div>,
      document.body
    )}
  </>;
}
