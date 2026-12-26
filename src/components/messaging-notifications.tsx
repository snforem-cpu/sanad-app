"use client";

import { useEffect, useRef, useState } from "react";
import { kernelCurrentUser } from "@/lib/sanad-kernel-client";
import { listMyNotifications } from "@/lib/community";
import { subscribeToIncomingMessages, type DirectMessage } from "@/lib/messaging";

type Props = { onOpenInbox: (conversationId: string | null) => void };
type NoticeRow = { id: string; type: string; title: string; body: string; targetType: string; targetId: string; read: boolean };

export default function MessagingNotifications({ onOpenInbox }: Props) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [notice, setNotice] = useState<DirectMessage | null>(null);
  const [questionNotice, setQuestionNotice] = useState<{ listingId: string } | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const handledMessageIds = useRef(new Set<string>());
  const handledNoticeIds = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notificationTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) setPermission("unsupported");
    else setPermission(Notification.permission);
    let active = true;
    let notificationBusy = false;

    const showIncoming = (message: DirectMessage) => {
      if (!message.id || handledMessageIds.current.has(message.id)) return;
      handledMessageIds.current.add(message.id);
      if (handledMessageIds.current.size > 300) {
        const oldest = handledMessageIds.current.values().next().value;
        if (oldest) handledMessageIds.current.delete(oldest);
      }
      window.dispatchEvent(new CustomEvent("sanad-message-received", { detail: message }));
      setNotice(message);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setNotice(null), 7000);
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("رسالة جديدة في سند", { body: message.body.slice(0, 120), tag: `sanad-${message.conversationId}` });
      }
    };

    const pollNotifications = async (initialize = false) => {
      if (notificationBusy) return;
      notificationBusy = true;
      try {
        const rows = await listMyNotifications();
        if (!active) return;
        if (initialize || handledNoticeIds.current.size === 0) {
          handledNoticeIds.current = new Set(rows.map(row => row.id));
          return;
        }
        for (const row of rows as NoticeRow[]) {
          if (!row.id || handledNoticeIds.current.has(row.id)) continue;
          handledNoticeIds.current.add(row.id);
          window.dispatchEvent(new CustomEvent("sanad-notification-created", { detail: row }));
          if (row.type === "question_update" && row.targetId) {
            setQuestionNotice({ listingId: row.targetId });
            window.dispatchEvent(new CustomEvent("sanad-question-updated", { detail: { listingId: row.targetId } }));
          } else if (row.type.startsWith("collaboration") || row.targetType === "collaboration") {
            window.dispatchEvent(new CustomEvent("sanad-collaboration-updated", { detail: { collaborationId: row.targetId } }));
          }
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification(row.title || "إشعار جديد في سند", {
              body: row.body || "لديك تحديث جديد في سند.",
              tag: `sanad-${row.type}-${row.targetId || row.id}`,
            });
          }
        }
        if (handledNoticeIds.current.size > 500) handledNoticeIds.current = new Set(rows.map(row => row.id));
      } catch {
        // The next poll retries after a temporary connection error.
      } finally {
        notificationBusy = false;
      }
    };

    const disconnect = () => {
      unsubscribe.current?.();
      unsubscribe.current = null;
      if (notificationTimer.current) clearInterval(notificationTimer.current);
      notificationTimer.current = null;
    };

    const connect = async () => {
      disconnect();
      try {
        const user = await kernelCurrentUser();
        if (!active) return;
        unsubscribe.current = subscribeToIncomingMessages(user.$id, showIncoming);
        await pollNotifications(true);
        notificationTimer.current = setInterval(() => void pollNotifications(), 7000);
      } catch {
        // Visitors are not signed in; reconnect after the auth event.
      }
    };

    const onAuthChanged = () => { handledNoticeIds.current.clear(); void connect(); };
    window.addEventListener("sanad-auth-changed", onAuthChanged);
    void connect();
    return () => {
      active = false;
      window.removeEventListener("sanad-auth-changed", onAuthChanged);
      disconnect();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function enableNotifications() {
    if (!("Notification" in window)) { setPermission("unsupported"); return; }
    const result = await Notification.requestPermission();
    setPermission(result);
  }

  return <>
    <button type="button" onClick={enableNotifications} disabled={permission === "unsupported"}
      title="إظهار تنبيه عند وصول رسالة أو إشعار أثناء تشغيل سند"
      className="min-h-10 rounded-xl border border-slate-200 px-2.5 py-2 text-[11px] font-bold text-slate-600 disabled:opacity-50 sm:px-3 sm:text-xs">
      <span className="sm:hidden">{permission === "granted" ? "تنبيهات ✓" : "تنبيهات"}</span>
      <span className="hidden sm:inline">{permission === "granted" ? "التنبيهات مفعّلة" : permission === "denied" ? "اسمح بالتنبيهات من المتصفح" : permission === "unsupported" ? "التنبيهات غير مدعومة" : "تفعيل التنبيهات"}</span>
    </button>
    {questionNotice && <div dir="rtl" role="status" className="fixed bottom-4 right-4 z-[121] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-sky-100 bg-white p-4 shadow-2xl">
      <b className="text-sm text-slate-900">تحديث جديد على سؤال تتابعه</b>
      <p className="mt-1 text-xs leading-6 text-slate-600">أُضيف تحديث جديد. افتح السؤال للاطلاع عليه.</p>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={() => { window.dispatchEvent(new CustomEvent("sanad-open-question", { detail: { listingId: questionNotice.listingId } })); setQuestionNotice(null); }} className="flex-1 rounded-xl bg-sanad-600 py-2.5 text-xs font-bold text-white">عرض السؤال</button>
        <button type="button" onClick={() => setQuestionNotice(null)} className="rounded-xl bg-slate-100 px-3 py-2.5 text-xs text-slate-500">إغلاق</button>
      </div>
    </div>}
    {notice && <div dir="rtl" role="status" className="fixed bottom-4 left-4 z-[120] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-emerald-100 bg-white p-4 shadow-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><b className="text-sm text-slate-900">وصلتك رسالة جديدة</b><p className="mt-1 line-clamp-2 break-words text-xs leading-6 text-slate-600">{notice.body}</p></div>
        <button type="button" onClick={() => setNotice(null)} className="text-xs text-slate-400">إغلاق</button>
      </div>
      <button type="button" onClick={() => { onOpenInbox(notice.conversationId); setNotice(null); }} className="mt-3 w-full rounded-xl bg-sanad-600 py-2.5 text-xs font-bold text-white">عرض المحادثة</button>
    </div>}
  </>;
}
