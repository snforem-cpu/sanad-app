"use client";

import { useEffect, useRef, useState } from "react";
import { appwriteAccount } from "@/lib/appwrite";
import { subscribeToIncomingMessages, type DirectMessage } from "@/lib/messaging";

type Props = { onOpenInbox: (conversationId: string | null) => void };

export default function MessagingNotifications({ onOpenInbox }: Props) {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");
  const [notice, setNotice] = useState<DirectMessage | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
    } else {
      setPermission(Notification.permission);
    }

    let active = true;
    const connect = async () => {
      if (unsubscribe.current || !active) return;
      try {
        const user = await appwriteAccount.get();
        if (!active || unsubscribe.current) return;
        unsubscribe.current = subscribeToIncomingMessages(user.$id, (message) => {
          window.dispatchEvent(new CustomEvent("sanad-message-received", { detail: message }));
          setNotice(message);
          if (timer.current) clearTimeout(timer.current);
          timer.current = setTimeout(() => setNotice(null), 7000);
          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("رسالة جديدة في سند", {
              body: message.body.slice(0, 120),
              tag: `sanad-${message.conversationId}`,
            });
          }
        });
      } catch {
        // The visitor is not signed in yet; retry after authentication.
      }
    };

    const onAuthChanged = () => {
      unsubscribe.current?.();
      unsubscribe.current = null;
      void connect();
    };
    window.addEventListener("sanad-auth-changed", onAuthChanged);
    void connect();

    return () => {
      active = false;
      window.removeEventListener("sanad-auth-changed", onAuthChanged);
      unsubscribe.current?.();
      unsubscribe.current = null;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  async function enableNotifications() {
    if (!("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    const result = await Notification.requestPermission();
    setPermission(result);
  }

  return <>
    <button
      type="button"
      onClick={enableNotifications}
      disabled={permission === "unsupported"}
      title="إظهار تنبيه عند وصول رسالة جديدة أثناء فتح الموقع"
      className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-50"
    >
      {permission === "granted" ? "التنبيهات مفعّلة" : permission === "denied" ? "اسمح بالتنبيهات من المتصفح" : permission === "unsupported" ? "التنبيهات غير مدعومة" : "تفعيل التنبيهات"}
    </button>
    {notice && <div dir="rtl" role="status" className="fixed bottom-4 left-4 z-[120] w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-emerald-100 bg-white p-4 shadow-2xl">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0"><b className="text-sm text-slate-900">وصلتك رسالة جديدة</b><p className="mt-1 line-clamp-2 break-words text-xs leading-6 text-slate-600">{notice.body}</p></div>
        <button type="button" onClick={() => setNotice(null)} className="text-xs text-slate-400">إغلاق</button>
      </div>
      <button type="button" onClick={() => { onOpenInbox(notice.conversationId); setNotice(null); }} className="mt-3 w-full rounded-xl bg-sanad-600 py-2.5 text-xs font-bold text-white">عرض المحادثة</button>
    </div>}
  </>;
}
