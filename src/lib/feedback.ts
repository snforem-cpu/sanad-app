"use client";

export type SanadToastKind = "success" | "error" | "info";

function dispatch(name: string, detail: Record<string, unknown>) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function sanadToast(message: string, kind: SanadToastKind = "success") {
  dispatch("sanad:toast", { message, kind });
}

export function sanadConfirm(message: string, title = "تأكيد من سند"): Promise<boolean> {
  return new Promise(resolve => dispatch("sanad:dialog", { mode: "confirm", message, title, resolve }));
}

export function sanadPrompt(message: string, title = "نحتاج توضيحاً"): Promise<string | null> {
  return new Promise(resolve => dispatch("sanad:dialog", { mode: "prompt", message, title, resolve }));
}
