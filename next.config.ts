import type { NextConfig } from "next";

const isGitHubPages = process.env.GITHUB_PAGES === "true";

const config: NextConfig = {
  poweredByHeader: false,
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  ...(isGitHubPages ? { basePath: "/sanad-app" } : {}),
};

export default config;
