"use client";
import { useEffect, useState } from "react";
import { getPublicPostImageUrl } from "@/lib/media-storage";

export default function SocialPostMedia({ postId, mediaId, mediaKeys, legacyUrl, mediaType = "image", alt = "مرفق المنشور" }: {
  postId: string;
  mediaId?: string;
  mediaKeys?: string;
  legacyUrl?: string;
  mediaType?: string;
  alt?: string;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let keys: string[] = [];
    try {
      const parsed = mediaKeys ? JSON.parse(mediaKeys) : [];
      if (Array.isArray(parsed)) keys = parsed.filter((value): value is string => typeof value === "string" && value.length > 0);
    } catch { keys = []; }
    if (!keys.length) {
      setUrls(legacyUrl ? [legacyUrl] : []);
      setFailed(false);
      return () => { active = false; };
    }
    setUrls([]);
    setFailed(false);
    Promise.all(keys.map(key => getPublicPostImageUrl(postId, key)))
      .then(next => { if (active) setUrls(next); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [postId, mediaId, mediaKeys, legacyUrl]);

  if (failed) return <p className="px-4 py-3 text-xs text-slate-500">تعذر تحميل الصور حالياً.</p>;
  if (!urls.length) return null;
  if (urls.length === 1) return <div className="bg-slate-50">{mediaType === "video" ? <video controls playsInline preload="metadata" src={urls[0]} className="max-h-[520px] w-full object-contain"/> : <img loading="lazy" src={urls[0]} alt={alt} className="max-h-[520px] w-full object-contain"/>}</div>;
  return <div className="grid grid-cols-2 gap-1 bg-slate-50 p-1">
    {urls.map((url, index) => <img key={url} loading="lazy" src={url} alt={alt + " " + (index + 1)} className={urls.length % 2 === 1 && index === 0 ? "col-span-2 max-h-[520px] w-full object-contain" : "h-56 w-full object-cover sm:h-72"}/>)}
  </div>;
}
