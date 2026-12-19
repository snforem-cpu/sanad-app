import type { MetadataRoute } from "next";

export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "سند - شبكة التعاون السودانية",
    short_name: "سند",
    description: "معاً، الحياة أسهل",
    lang: "ar",
    dir: "rtl",
    start_url: "./",
    scope: "./",
    display: "standalone",
    background_color: "#f7faf8",
    theme_color: "#15966b",
  };
}
