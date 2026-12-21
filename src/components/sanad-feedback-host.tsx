"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { CheckCircle2, AlertCircle, Info, X, ShieldCheck } from "lucide-react";
import type { SanadToastKind } from "@/lib/feedback";

type Toast = { id: number; message: string; kind: SanadToastKind };
type Dialog = { mode: "confirm" | "prompt"; message: string; title: string; resolve: (value: boolean | string | null) => void };

export default function SanadFeedbackHost() {
  const [toast, setToast] = useState<Toast | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [input, setInput] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onToast = (event: Event) => {
      const detail = (event as CustomEvent<{ message: string; kind?: SanadToastKind }>).detail;
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message: detail.message, kind: detail.kind || "success" });
      toastTimer.current = setTimeout(() => setToast(null), 3800);
    };
    const onDialog = (event: Event) => {
      const detail = (event as CustomEvent<Dialog>).detail;
      setInput("");
      setDialog(current => {
        if (current) current.resolve(current.mode === "confirm" ? false : null);
        return detail;
      });
    };
    window.addEventListener("sanad:toast", onToast);
    window.addEventListener("sanad:dialog", onDialog);
    return () => {
      window.removeEventListener("sanad:toast", onToast);
      window.removeEventListener("sanad:dialog", onDialog);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  function finish(value: boolean | string | null) {
    if (!dialog) return;
    dialog.resolve(value);
    setDialog(null);
    setInput("");
  }
  function submitPrompt(event: FormEvent) {
    event.preventDefault();
    if (input.trim()) finish(input.trim());
  }

  return <>
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[200] flex justify-center px-4" aria-live="polite" aria-atomic="true">
      {toast && <div key={toast.id} role={toast.kind === "error" ? "alert" : "status"} className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-emerald-100 bg-white px-4 py-3.5 text-right shadow-[0_14px_45px_rgba(15,55,40,.18)] ring-1 ring-black/5 animate-in fade-in slide-in-from-top-2">
        <span className={`mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ${toast.kind === "error" ? "bg-rose-50 text-rose-600" : toast.kind === "info" ? "bg-sky-50 text-sky-600" : "bg-emerald-50 text-emerald-600"}`}>
          {toast.kind === "error" ? <AlertCircle size={19}/> : toast.kind === "info" ? <Info size={19}/> : <CheckCircle2 size={19}/>}
        </span>
        <p className="min-w-0 flex-1 pt-1 text-sm font-semibold leading-6 text-slate-700">{toast.message}</p>
        <button type="button" aria-label="إغلاق الرسالة" onClick={() => setToast(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"><X size={17}/></button>
      </div>}
    </div>
    {dialog && <div className="fixed inset-0 z-[210] flex items-end justify-center bg-slate-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={e => { if (e.target === e.currentTarget) finish(dialog.mode === "confirm" ? false : null); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="sanad-dialog-title" className="w-full max-w-md rounded-t-[28px] border border-white/70 bg-white p-5 text-right shadow-2xl sm:rounded-[28px] sm:p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><ShieldCheck size={22}/></span>
          <div className="min-w-0 flex-1"><p className="text-[11px] font-bold tracking-wide text-emerald-700">SANAD · سند</p><h2 id="sanad-dialog-title" className="mt-0.5 text-lg font-black text-slate-800">{dialog.title}</h2></div>
          <button type="button" aria-label="إغلاق" onClick={() => finish(dialog.mode === "confirm" ? false : null)} className="rounded-xl p-2 text-slate-400 hover:bg-slate-100"><X size={19}/></button>
        </div>
        <p className="whitespace-pre-wrap text-sm leading-7 text-slate-600">{dialog.message}</p>
        {dialog.mode === "prompt" && <form onSubmit={submitPrompt} className="mt-4">
          <textarea autoFocus value={input} onChange={e => setInput(e.target.value)} rows={3} placeholder="اكتب هنا..." className="w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-100"/>
          <div className="mt-4 flex gap-2"><button type="button" onClick={() => finish(null)} className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">إلغاء</button><button type="submit" disabled={!input.trim()} className="flex-1 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-45">إرسال</button></div>
        </form>}
        {dialog.mode === "confirm" && <div className="mt-5 flex gap-2"><button type="button" onClick={() => finish(false)} className="flex-1 rounded-xl border border-slate-200 px-4 py-3 text-sm font-bold text-slate-600 hover:bg-slate-50">إلغاء</button><button type="button" onClick={() => finish(true)} className="flex-1 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800">تأكيد</button></div>}
      </section>
    </div>}
  </>;
}
