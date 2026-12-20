"use client";

import { useCallback, useEffect, useState } from "react";
import { appwriteAccount } from "@/lib/appwrite";
import {
  listMessages,
  listMyConversations,
  sendMessage,
  type Conversation,
  type DirectMessage,
} from "@/lib/messaging";

type Props = {
  open: boolean;
  onClose: () => void;
  initialConversationId?: string | null;
};

export default function MessagingCenter({ open, onClose, initialConversationId }: Props) {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(initialConversationId ?? null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [userId, setUserId] = useState("");

  const refreshConversations = useCallback(async () => {
    const rows = await listMyConversations();
    setConversations(rows);
  }, []);

  const refreshMessages = useCallback(async (conversationId: string) => {
    const rows = await listMessages(conversationId);
    setMessages(rows);
  }, []);

  useEffect(() => {
    if (!open) return;
    let mounted = true;
    setLoading(true);
    setError("");
    Promise.all([appwriteAccount.get(), listMyConversations()])
      .then(([user, rows]) => {
        if (!mounted) return;
        setUserId(user.$id);
        setConversations(rows);
        setSelectedId((current) => initialConversationId ?? current ?? rows[0]?.id ?? null);
      })
      .catch(() => {
        if (mounted) setError("سجّل الدخول أولاً لعرض رسائلك والتواصل مع الأعضاء.");
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => { mounted = false; };
  }, [open, initialConversationId]);

  useEffect(() => {
    if (!open || !selectedId) {
      setMessages([]);
      return;
    }
    let mounted = true;
    const load = () => refreshMessages(selectedId).catch(() => {
      if (mounted) setError("تعذر تحميل رسائل هذه المحادثة.");
    });
    const onIncomingMessage = (event: Event) => {
      const message = (event as CustomEvent<DirectMessage>).detail;
      if (message?.conversationId === selectedId) load();
      void refreshConversations();
    };
    load();
    window.addEventListener("sanad-message-received", onIncomingMessage);
    return () => {
      mounted = false;
      window.removeEventListener("sanad-message-received", onIncomingMessage);
    };
  }, [open, selectedId, refreshMessages]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedId || !draft.trim() || busy) return;
    setBusy(true);
    setError("");
    try {
      const created = await sendMessage(selectedId, draft);
      setMessages((current) => [...current, created]);
      setDraft("");
      await refreshConversations();
    } catch {
      setError("تعذر إرسال الرسالة. تحقق من اتصالك وحاول مرة أخرى.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  const selected = conversations.find((item) => item.id === selectedId);

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/50 p-0 sm:items-center sm:p-4" onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section dir="rtl" className="flex h-[94dvh] max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] shadow-2xl sm:h-[min(760px,88dvh)] sm:max-h-[88dvh] sm:rounded-3xl">
        <header className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div><h2 className="text-lg font-black">رسائلي</h2><p className="mt-1 text-xs text-slate-500">محادثات خاصة بين أعضاء سند</p></div>
          <button onClick={onClose} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-bold">إغلاق</button>
        </header>
        {error && <p role="alert" className="mx-4 mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-6 text-amber-800">{error}</p>}
        {loading ? <p className="p-10 text-center text-sm text-slate-500">جارٍ تحميل محادثاتك...</p> : (
          <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)] md:grid-rows-1 md:grid-cols-[260px_1fr]">
            <aside className="max-h-32 overflow-y-auto border-b border-slate-100 md:max-h-none md:border-b-0 md:border-l">
              {conversations.length ? conversations.map((conversation) => (
                <button key={conversation.id} onClick={() => setSelectedId(conversation.id)} className={`block w-full border-b border-slate-50 p-4 text-right hover:bg-emerald-50 ${selectedId === conversation.id ? "bg-emerald-50" : "bg-white"}`}>
                  <b className="block truncate text-sm">{conversation.listingTitle}</b>
                  <span className="mt-1 block text-[11px] text-slate-400">{conversation.listingId === "direct" ? "محادثة مباشرة" : "محادثة بخصوص هذا المنشور"}</span>
                </button>
              )) : <p className="p-5 text-center text-xs leading-6 text-slate-400">لا توجد محادثات بعد. افتح ملف أحد الأعضاء واضغط «مراسلة» أو تواصل من طلب خدمة لبدء محادثة.</p>}
            </aside>
            <div className="flex min-h-0 flex-1 flex-col">
              {selected ? <>
                <div className="border-b border-slate-100 px-4 py-3"><b className="text-sm">{selected.listingTitle}</b><p className="mt-1 text-[11px] text-slate-400">حافظ على الاحترام ولا تشارك معلوماتك الحساسة.</p></div>
                <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-4">
                  {messages.map((message) => {
                    const mine = message.senderId === userId;
                    return <div key={message.id} className={`flex ${mine ? "justify-start" : "justify-end"}`}>
                      <div className={`max-w-[85%] rounded-2xl px-4 py-3 ${mine ? "rounded-tr-sm bg-emerald-100 text-emerald-950" : "rounded-tl-sm bg-white text-slate-700 shadow-sm"}`}>
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">{message.body}</p>
                        <time className="mt-1 block text-[10px] opacity-60">{new Date(message.createdAt).toLocaleString("ar")}</time>
                      </div>
                    </div>;
                  })}
                  {!messages.length && <p className="py-8 text-center text-xs text-slate-400">ابدأ المحادثة برسالة ترحيب أو استفسار واضح.</p>}
                </div>
                <form onSubmit={submit} className="flex gap-2 border-t border-slate-100 p-3">
                  <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={3000} placeholder="اكتب رسالتك..." className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-3 text-sm outline-none focus:border-emerald-500" />
                  <button disabled={busy || !draft.trim()} className="rounded-xl bg-sanad-600 px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? "..." : "إرسال"}</button>
                </form>
              </> : <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-400">اختر محادثة من القائمة، أو ابدأ محادثة من أحد الطلبات أو عروض الخدمات.</div>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
