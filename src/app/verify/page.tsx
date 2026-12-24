"use client";

import { useEffect, useState } from "react";
import { nhost } from "@/lib/nhost-client";

export default function VerifyPage() {
  const [message, setMessage] = useState("جارٍ تأكيد بريدك الإلكتروني وتفعيل حسابك في سند...");

  useEffect(() => {
    let active = true;
    const exchange = async () => {
      const params = new URLSearchParams(window.location.search);
      const code = params.get("code");
      const error = params.get("error");
      const verifier = localStorage.getItem("nhost_pkce_verifier");
      if (error) {
        if (active) setMessage("تعذر تأكيد البريد الإلكتروني. افتح أحدث رسالة تحقق وأعد المحاولة.");
        return;
      }
      if (!code || !verifier) {
        if (active) setMessage("رابط التحقق غير مكتمل أو انتهت صلاحيته. ارجع إلى سند واطلب إعادة إرسال رابط التحقق.");
        return;
      }
      try {
        await nhost.auth.tokenExchange({ code, codeVerifier: verifier });
        localStorage.removeItem("nhost_pkce_verifier");
        if (!active) return;
        window.dispatchEvent(new Event("sanad-auth-changed"));
        setMessage("تم تأكيد بريدك وتفعيل حسابك بنجاح. جارٍ فتح سند...");
        window.setTimeout(() => {
          window.location.replace("/sanad-app/profile/");
        }, 700);
      } catch {
        localStorage.removeItem("nhost_pkce_verifier");
        if (active) setMessage("لم نتمكن من إكمال التحقق. تأكد أنك فتحت الرابط من المتصفح نفسه الذي أنشأت منه الحساب، ثم اطلب رابطاً جديداً.");
      }
    };
    void exchange();
    return () => { active = false; };
  }, []);

  return (
    <main dir="rtl" className="flex min-h-[70vh] items-center justify-center bg-[#f5faf7] px-4 py-12">
      <section className="w-full max-w-lg rounded-3xl border border-emerald-100 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-2xl bg-emerald-50 text-emerald-700">
          <span className="text-3xl">✓</span>
        </div>
        <h1 className="text-2xl font-black text-slate-900">تأكيد حساب سند</h1>
        <p className="mt-4 text-sm leading-8 text-slate-600">{message}</p>
        <a href="/sanad-app/" className="mt-7 inline-flex rounded-xl bg-emerald-700 px-5 py-3 text-sm font-bold text-white">العودة إلى سند</a>
      </section>
    </main>
  );
}
