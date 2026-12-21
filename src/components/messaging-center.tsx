"use client";

import { useCallback, useEffect, useState } from "react";
import { appwriteAccount } from "@/lib/appwrite";
import { getConversationProfiles, type ConversationProfile } from "@/lib/messaging";
import { socialMediaUrl } from "@/lib/social";
import {
  listMessages,
  listMyConversations,
  markMessageDelivered,
  subscribeToIncomingMessages,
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
  const [profiles, setProfiles] = useState<Record<string, ConversationProfile>>({});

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
      .then(async ([user, rows]) => {
        if (!mounted) return;
        setUserId(user.$id);
        setConversations(rows);
        const memberProfiles = await getConversationProfiles([...new Set(rows.flatMap((row) => row.participantIds))]);
        if (!mounted) return;
        setProfiles(memberProfiles);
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
    if (!open || !userId) return;
    return subscribeToIncomingMessages(userId, (message) => {
      void markMessageDelivered(message.id).catch(() => {});
      void refreshConversations();
      if (message.conversationId === selectedId) void refreshMessages(selectedId);
    });
  }, [open, userId, selectedId, refreshConversations, refreshMessages]);

  useEffect(() => {
    if (!open || !selectedId) return;
    const timer = window.setInterval(() => { void refreshMessages(selectedId).catch(() => {}); }, 5000);
    return () => window.clearInterval(timer);
  }, [open, selectedId, refreshMessages]);

  useEffect(() => {
    if (!open || !selectedId) {
      setMessages([]);
      return;
    }
    let mounted = true;
    const load = () => refreshMessages(selectedId).then(() => {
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
  const otherId = selected?.participantIds.find((id) => id !== userId) || "";
  const other = profiles[otherId];
  const otherName = other?.displayName || "عضو سند";
  const otherAvatar = other?.avatarId ? socialMediaUrl(other.avatarId) : "";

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
                <div className="flex items-center gap-3 border-b border-slate-100 bg-white px-4 py-3"><div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-full bg-emerald-100 text-lg font-black text-emerald-800">{otherAvatar ? <img src={otherAvatar} alt={otherName} className="h-full w-full object-cover"/> : otherName.slice(0,1)}</div><div className="min-w-0 flex-1"><b className="block truncate text-sm text-slate-900">{otherName}</b><p className="mt-1 truncate text-[11px] text-slate-400">{selected.listingId === "direct" ? "محادثة خاصة" : `بخصوص: ${selected.listingTitle}`}</p></div></div>
                <div className="flex-1 space-y-3 overflow-y-auto bg-[#f3f7f5] p-4 sm:p-5">
                  {messages.map((message) => {
                    const mine = message.senderId === userId;
                    return <div key={message.id} className={`flex w-full ${mine ? "justify-start" : "justify-end"}`}>
                      <div className={`max-w-[88%] min-w-[110px] rounded-2xl px-4 py-3 shadow-sm sm:max-w-[75%] ${mine ? "rounded-tr-sm bg-emerald-600 text-white" : "rounded-tl-sm border border-slate-100 bg-white text-slate-800"}`}>
                        {!mine && <p className="mb-1 text-[11px] font-extrabold text-emerald-700">{otherName}</p>}
                        <p className="whitespace-pre-wrap break-words text-sm leading-7">{message.body}</p>
                        <div className={`mt-2 flex items-center gap-2 text-[10px] ${mine ? "justify-start text-emerald-50/80" : "justify-end text-slate-400"}`}><time>{new Date(message.createdAt).toLocaleTimeString("ar", { hour: "numeric", minute: "2-digit" })}</time>{mine && <span>{message.readAt ? "✓✓ تمت القراءة" : message.deliveredAt ? "✓✓ تم الاستلام" : "✓ تم الإرسال"}</span>}</div>
                      </div>
                    </div>;
                  })}
                  {!messages.length && <p className="py-8 text-center text-xs text-slate-400">ابدأ المحادثة برسالة ترحيب أو استفسار واضح.</p>}
                </div>
                <form onSubmit={submit} className="flex items-end gap-2 border-t border-slate-100 bg-white p-3 sm:p-4">
                  <input value={draft} onChange={(event) => setDraft(event.target.value)} maxLength={3000} placeholder="اكتب رسالتك..." className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm outline-none transition focus:border-emerald-500 focus:bg-white" />
                  <button disabled={busy || !draft.trim()} className="rounded-2xl bg-sanad-600 px-5 py-3 text-sm font-bold text-white shadow-sm disabled:opacity-50">{busy ? "..." : "إرسال"}</button>
                </form>
              </> : <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-slate-400">اختر محادثة من القائمة، أو ابدأ محادثة من أحد الطلبات أو عروض الخدمات.</div>}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
