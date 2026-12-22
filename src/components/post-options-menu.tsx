"use client";

import { useEffect, useRef, useState } from "react";
import { sanadToast } from "@/lib/feedback";
import { Check, Copy, Link2, MoreHorizontal, Pencil, Pin, Share2, Trash2 } from "lucide-react";
import { setPinnedSocialPost } from "@/lib/social";

type PostOptionsMenuProps = {
  body?: string;
  anchorId: string;
  postId: string;
  isOwner?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
};

async function copyText(value: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const field = document.createElement("textarea");
  field.value = value;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("تعذر النسخ على هذا الجهاز.");
}

export default function PostOptionsMenu({ body = "", anchorId, postId, isOwner = false, onEdit, onDelete }: PostOptionsMenuProps) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<"text" | "link" | null>(null);
  const [busy, setBusy] = useState(false);
  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const postUrl = () => {
    const url = new URL(window.location.href);
    url.search = "";
    url.hash = anchorId;
    return url.toString();
  };

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open]);

  async function copy(value: string, kind: "text" | "link") {
    try {
      await copyText(value);
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 1800);
      setOpen(false);
    } catch {
      sanadToast("تعذر النسخ. يرجى المحاولة مرة أخرى.");
    }
  }

  async function confirmPin() {
    if (pinBusy) return;
    setPinBusy(true);
    try {
      await setPinnedSocialPost(postId);
      setPinDialogOpen(false);
      setOpen(false);
      sanadToast("تم تثبيت المنشور في أعلى مساحتك الشخصية.");
      window.dispatchEvent(new Event("sanad-profile-pin-updated"));
    } catch (error) {
      sanadToast(error instanceof Error ? error.message : "تعذر تثبيت المنشور.", "error");
    } finally {
      setPinBusy(false);
    }
  }

  async function shareOutside() {
    const url = postUrl();
    setBusy(true);
    try {
      if (navigator.share) {
        await navigator.share({ title: "منشور من سند", text: body.trim() || "شاهد هذا المنشور على سند", url });
        setOpen(false);
      } else {
        await copyText(url);
        setCopied("link");
        setOpen(false);
        sanadToast("المشاركة غير مدعومة في هذا المتصفح؛ تم نسخ رابط المنشور لتتمكن من إرساله.");
      }
    } catch (error) {
      if (error instanceof Error && error.name !== "AbortError") {
        sanadToast("تعذرت مشاركة المنشور. يمكنك نسخ رابطه وإرساله.");
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={root} className="relative shrink-0">
      <button type="button" aria-label="خيارات المنشور" aria-haspopup="menu" aria-expanded={open} title="خيارات المنشور" onClick={() => setOpen(value => !value)} className={`grid h-9 w-9 place-items-center rounded-full transition-colors ${open ? "bg-emerald-100 text-sanad-700" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"}`}>
        <MoreHorizontal size={21} />
      </button>
      {open && <div role="menu" className="absolute left-0 top-11 z-40 w-60 overflow-hidden rounded-2xl border border-slate-100 bg-white p-1.5 text-right shadow-xl shadow-slate-900/10">
        <button type="button" role="menuitem" onClick={() => void copy(body, "text")} disabled={!body.trim()} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40">
          {copied === "text" ? <Check size={17} className="text-emerald-600" /> : <Copy size={17} className="text-slate-500" />}
          <span>{copied === "text" ? "تم نسخ نص المنشور" : "نسخ نص المنشور"}</span>
        </button>
        <button type="button" role="menuitem" onClick={() => void copy(postUrl(), "link")} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm text-slate-700 transition hover:bg-slate-50">
          {copied === "link" ? <Check size={17} className="text-emerald-600" /> : <Link2 size={17} className="text-slate-500" />}
          <span>{copied === "link" ? "تم نسخ الرابط" : "نسخ رابط المنشور"}</span>
        </button>
        <button type="button" role="menuitem" onClick={() => void shareOutside()} disabled={busy} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-semibold text-sanad-700 transition hover:bg-emerald-50 disabled:opacity-50">
          <Share2 size={17} />
          <span>{busy ? "جارٍ فتح المشاركة..." : "مشاركة خارج سند"}</span>
        </button>
        {isOwner && <button type="button" role="menuitem" onClick={() => { setOpen(false); setPinDialogOpen(true); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm font-semibold text-sanad-700 transition hover:bg-emerald-50">
          <Pin size={17} />
          <span>تثبيت المنشور في أعلى مساحتي الشخصية</span>
        </button>}
        {isOwner && (onEdit || onDelete) && <div className="my-1 border-t border-slate-100 pt-1">
          {onEdit && <button type="button" role="menuitem" onClick={() => { setOpen(false); onEdit(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm text-slate-700 transition hover:bg-slate-50"><Pencil size={17} className="text-slate-500" /><span>تعديل المنشور</span></button>}
          {onDelete && <button type="button" role="menuitem" onClick={() => { setOpen(false); onDelete(); }} className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-right text-sm text-rose-600 transition hover:bg-rose-50"><Trash2 size={17} /><span>حذف المنشور</span></button>}
        </div>}
      </div>}
      {pinDialogOpen && <div className="fixed inset-0 z-[70] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" onClick={() => !pinBusy && setPinDialogOpen(false)}>
        <section role="dialog" aria-modal="true" aria-labelledby="pin-post-title" onClick={event => event.stopPropagation()} className="w-full max-w-md rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl">
          <div className="flex items-center gap-2 text-sanad-700"><Pin size={20} /><h2 id="pin-post-title" className="text-lg font-black">تثبيت المنشور</h2></div>
          <p className="mt-3 text-sm leading-7 text-slate-600">هل تريد تثبيت هذا المنشور في أعلى مساحتك الشخصية؟ إذا كان لديك منشور مثبت حالياً، سيحل هذا المنشور محله تلقائياً.</p>
          <div className="mt-5 flex gap-2"><button type="button" disabled={pinBusy} onClick={() => setPinDialogOpen(false)} className="flex-1 rounded-xl bg-slate-100 py-3 text-sm font-bold text-slate-700 disabled:opacity-50">إلغاء</button><button type="button" disabled={pinBusy} onClick={() => void confirmPin()} className="flex-1 rounded-xl bg-sanad-600 py-3 text-sm font-bold text-white disabled:opacity-50">{pinBusy ? "جارٍ التثبيت..." : "تأكيد التثبيت"}</button></div>
        </section>
      </div>}
    </div>
  );
}
