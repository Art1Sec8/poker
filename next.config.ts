import type { NextConfig } from "next";

// APP_EXPORT=1 builds the self-contained bundle that ships inside the iPhone
// app (see docs/ios.md). The normal build is the server the mini runs.
const appExport = process.env.APP_EXPORT === "1";

const nextConfig: NextConfig = appExport
  ? { output: "export", distDir: "out", trailingSlash: true, images: { unoptimized: true } }
  : {};

export default nextConfig;
