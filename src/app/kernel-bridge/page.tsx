"use client";

import { useEffect, useState } from "react";
import { kernelCreate, kernelList, kernelLogin, kernelRegister, kernelRead, kernelRequest, type KernelUser } from "@/lib/sanad-kernel-client";

type SavedIds = { profile: string; conversation: string; listing: string; post: string; comment: string; message: string };
const IDS_KEY = "sanad.kernel.browser-test.ids";
const USERNAME = "browserkerneltest";
const PASSWORD = "a-long-secure-passphrase";

export default function KernelBridgePage() {
  const [username, setUsername] = useState(USERNAME);
  const [password, setPassword] = useState(PASSWORD);
  const [recipientId, setRecipientId] = useState("2");
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [status, setStatus] = useState("هذه صفحة تحقق تجريبية: المتصفح ← HTTP ← جلسة النواة ← مخزن ATA.");
  const [results, setResults] = useState<string[]>([]);

  function pass(label: string, detail = "") {
    setResults((old) => [...old, "✓ " + label + (detail ? " — " + detail : "")]);
  }

  async function signIn() {
    let user: KernelUser;
    try { user = await kernelLogin(username.trim(), password); }
    catch {
      try { await kernelRegister(username.trim(), password); } catch { /* existing account: retry login */ }
      user = await kernelLogin(username.trim(), password);
    }
    pass("تسجيل الدخول والتحقق من الجلسة", "المستخدم " + user.user_id);
    return user;
  }

  async function createFlow() {
    setBusy(true); setResults([]); setStatus("جارٍ تنفيذ عمليات المتصفح...");
    try {
      const user = await signIn();
      const now = new Date().toISOString();
      const profileId = await kernelCreate("profiles", {
        userId: username.trim(), ownerId: username.trim(), username: "browser_test_user",
        displayName: "عضو اختبار المتصفح", bio: "ملف محفوظ في نواة سند", city: "الخرطوم",
        interests: "التعاون المجتمعي", website: "", avatarId: "", coverId: "",
        kernelUserId: String(user.user_id), createdAt: now, updatedAt: now,
      });
      const profile = await kernelRead<{ $id: string; displayName: string; kernelUserId: string }>("profiles", profileId);
      if (profile.displayName !== "عضو اختبار المتصفح" || profile.kernelUserId !== String(user.user_id)) throw new Error("ملف العضو لم يُحفظ بصورة صحيحة.");
      pass("إنشاء ملف العضو وربطه بهوية النواة", profile.$id);
      const conversationId = "browser-test-" + user.user_id;
      const conversationRecordId = await kernelCreate("conversations", {
        conversationId, ownerId: username.trim(), recipientUserId: "kernelrecipient",
        senderKernelId: user.user_id, recipientId: Number(recipientId),
        listingId: "", listingTitle: "محادثة اختبار المتصفح", createdAt: now,
      });
      const conversation = await kernelRead<{ $id: string; conversationId: string }>("conversations", conversationRecordId);
      if (conversation.conversationId !== conversationId) throw new Error("لم تُحفظ المحادثة في النواة.");
      pass("إنشاء سجل المحادثة مع صلاحية الطرفين", conversation.$id);
      const listingId = await kernelCreate("listings", {
        ownerId: username.trim(), ownerName: "عضو اختبار المتصفح", kind: "offer", postType: "offer",
        title: "عرض خدمة محفوظ في نواة سند", description: "عرض تجريبي لاختبار واجهة المجتمع.",
        category: "خدمات", skills: ["تعاون"], city: "الخرطوم", remote: true,
        availability: "متاح", terms: "", createdAt: now, status: "open",
      });
      const listing = await kernelRead<{ $id: string; title: string }>("listings", listingId);
      if (listing.title !== "عرض خدمة محفوظ في نواة سند") throw new Error("لم يُحفظ عرض الخدمة في النواة.");
      pass("إنشاء عرض خدمة وقراءته", listing.$id);
      const postId = await kernelCreate("posts", {
        title: "منشور اختبار من واجهة SANAD",
        body: "هذا المنشور أُرسل من المتصفح إلى خادم HTTP في نواة سند.",
        ownerName: "عضو سند",
        createdAt: now,
        mediaType: "",
      });
      pass("إنشاء منشور", "ID " + postId);
      const post = await kernelRead< { $id: string; title: string } >("posts", postId);
      if (post.title !== "منشور اختبار من واجهة SANAD") throw new Error("محتوى المنشور المقروء لا يطابق ما أُرسل.");
      pass("قراءة المنشور من التخزين", post.$id);

      const commentId = await kernelCreate("comments", {
        postId: Number(postId),
        body: "تعليق من اختبار المتصفح",
        createdAt: new Date().toISOString(),
      });
      const comment = await kernelRead<{ $id: string; body: string }>("comments", commentId);
      if (comment.body !== "تعليق من اختبار المتصفح") throw new Error("التعليق المقروء لا يطابق ما أُرسل.");
      pass("إنشاء التعليق وقراءته", comment.$id);

      const messageId = await kernelCreate("messages", {
        recipientId: Number(recipientId),
        conversationId,
        senderId: username.trim(), senderKernelId: user.user_id,
        recipientUserId: "kernelrecipient",
        body: "رسالة خاصة من اختبار المتصفح",
        createdAt: new Date().toISOString(),
      });
      const message = await kernelRead<{ $id: string; body: string }>("messages", messageId);
      if (message.body !== "رسالة خاصة من اختبار المتصفح") throw new Error("الرسالة المقروءة لا تطابق ما أُرسل.");
      pass("إرسال الرسالة الخاصة والتحقق من المشارك", message.$id);

      const posts = await kernelList<{ $id: string }>("posts");
      const comments = await kernelList<{ $id: string }>("comments");
      const messages = await kernelList<{ $id: string }>("messages");
      if (!posts.some((x) => x.$id === postId) || !comments.some((x) => x.$id === commentId) || !messages.some((x) => x.$id === messageId)) {
        throw new Error("السجلات الجديدة غير ظاهرة في قوائم النواة.");
      }
      pass("موجز المنشورات والتعليقات والرسائل", "تم التحقق من القوائم الثلاث");
      window.localStorage.setItem(IDS_KEY, JSON.stringify({ profile: profileId, conversation: conversationRecordId, listing: listingId, post: postId, comment: commentId, message: messageId } satisfies SavedIds));
      setStatus("نجح اختبار الكتابة والقراءة عبر المتصفح حتى مخزن النواة.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "فشل اختبار الاتصال.");
      throw error;
    } finally { setBusy(false); }
  }

  async function verifyFlow() {
    setBusy(true); setResults([]); setStatus("جارٍ التحقق من السجلات بعد إعادة تشغيل النواة...");
    try {
      const user = await signIn();
      const raw = window.localStorage.getItem(IDS_KEY);
      if (!raw) throw new Error("لا توجد معرّفات اختبار محفوظة من مرحلة الكتابة.");
      const ids = JSON.parse(raw) as SavedIds;
      const profile = await kernelRead<{ $id: string; displayName: string }>("profiles", ids.profile);
      const conversation = await kernelRead<{ $id: string; conversationId: string }>("conversations", ids.conversation);
      const listing = await kernelRead<{ $id: string; title: string }>("listings", ids.listing);
      const post = await kernelRead<{ $id: string; title: string }>("posts", ids.post);
      const comment = await kernelRead<{ $id: string; body: string }>("comments", ids.comment);
      const message = await kernelRead<{ $id: string; body: string }>("messages", ids.message);
      if (profile.displayName !== "عضو اختبار المتصفح" || conversation.conversationId !== "browser-test-" + user.user_id || listing.title !== "عرض خدمة محفوظ في نواة سند" || !post.title.includes("اختبار من واجهة") || comment.body !== "تعليق من اختبار المتصفح" || message.body !== "رسالة خاصة من اختبار المتصفح") {
        throw new Error("لم تتطابق البيانات بعد إعادة تشغيل النواة.");
      }
      pass("استعادة ملف العضو بعد إعادة التشغيل", profile.$id);
      pass("استعادة سجل المحادثة بعد إعادة التشغيل", conversation.$id);
      pass("استعادة عرض الخدمة بعد إعادة التشغيل", listing.$id);
      pass("استعادة المنشور بعد إعادة التشغيل", post.$id);
      pass("استعادة التعليق بعد إعادة التشغيل", comment.$id);
      pass("استعادة الرسالة الخاصة بعد إعادة التشغيل", message.$id);
      const me = await kernelRequest<{ user_id: number }>("/v1/auth/me");
      if (!me.user_id) throw new Error("جلسة المصادقة لم تعمل بعد تسجيل الدخول مجدداً.");
      pass("إعادة المصادقة بعد إعادة التشغيل", String(me.user_id));
      const health = await kernelRequest<{ service: string }>("/health", { auth: false });
      if (health.service !== "SANAD-CORE") throw new Error("فشل فحص صحة خادم النواة.");
      pass("خدمة HTTP في النواة", health.service);
      setStatus("نجح اختبار استعادة بيانات المتصفح بعد إعادة تشغيل النواة.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "فشل اختبار الاستعادة.");
      throw error;
    } finally { setBusy(false); }
  }

  return <main dir="rtl" className="min-h-screen bg-[#f3f8f4] px-4 py-8 text-[#18352b]">
    <section className="mx-auto max-w-2xl">
      <header className="mb-6 flex items-center gap-3">
        <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-100 text-2xl">🤝</div>
        <div><h1 className="text-xl font-black">سند — معاً، الحياة أسهل.</h1><p className="text-sm text-emerald-800">اختبار ربط واجهة المتصفح بنواة SANAD</p></div>
      </header>
      <div className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-sm">
        <label className="mb-1 block text-sm font-bold" htmlFor="kernel-username">معرّف حساب التطبيق المرتبط</label>
        <input id="kernel-username" value={username} onChange={(e) => setUsername(e.target.value)} className="mb-3 w-full rounded-xl border border-emerald-200 p-3" />
        <label className="mb-1 block text-sm font-bold" htmlFor="kernel-password">كلمة المرور</label>
        <input id="kernel-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mb-3 w-full rounded-xl border border-emerald-200 p-3" />
        <label className="mb-1 block text-sm font-bold" htmlFor="kernel-recipient">معرّف المستلم للاختبار</label>
        <input id="kernel-recipient" value={recipientId} onChange={(e) => setRecipientId(e.target.value)} className="mb-4 w-full rounded-xl border border-emerald-200 p-3" />
        <div className="flex flex-wrap gap-2">
          <button id="run-create" data-ready={hydrated ? "true" : "false"} disabled={busy || !hydrated} onClick={() => void createFlow().catch(() => {})} className="rounded-xl bg-emerald-700 px-4 py-3 font-bold text-white disabled:opacity-50">اختبار المنشورات والتعليقات والرسائل</button>
          <button id="run-verify" disabled={busy || !hydrated} onClick={() => void verifyFlow().catch(() => {})} className="rounded-xl bg-emerald-100 px-4 py-3 font-bold text-emerald-900 disabled:opacity-50">التحقق بعد إعادة التشغيل</button>
        </div>
      </div>
      <div id="kernel-status" role="status" className="my-4 rounded-xl border border-emerald-200 bg-white p-4 font-semibold">{status}</div>
      <div className="rounded-2xl border border-emerald-100 bg-white p-5">
        <h2 className="mb-3 font-black">نتائج الاختبار</h2>
        <ul id="kernel-results" className="space-y-2 text-sm">{results.map((item, index) => <li key={index} className="text-emerald-800">{item}</li>)}</ul>
      </div>
      <p className="mt-4 text-xs leading-6 text-slate-500">صفحة تشخيص تجريبية على الفرع التجريبي فقط. لا تغيّر صفحة SANAD الرئيسية ولا تستخدم بيانات حساب حقيقي.</p>
    </section>
  </main>;
}
