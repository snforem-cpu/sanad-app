"use client";

const TAG_PATTERN = /#[\p{L}\p{N}_]{2,}/gu;

export default function HashtagText({ text, className = "" }: { text: string; className?: string }) {
  const parts = text.split(TAG_PATTERN);
  const tags = text.match(TAG_PATTERN) || [];
  let tagIndex = 0;
  return <p className={className}>{parts.map((part, index) => <span key={index}>{part}{index < parts.length - 1 && (() => { const tag = tags[tagIndex++]; return <a href={\`/sanad-app/search/?q=\${encodeURIComponent(tag)}\`} className="font-semibold text-sanad-700 underline decoration-emerald-300 underline-offset-2 hover:text-emerald-900" aria-label={\`البحث عن الهاشتاق \${tag}\`}>{tag}</a>; })()}</span>)}</p>;
}
