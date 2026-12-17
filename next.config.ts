import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  // Keep production verification builds from overwriting the running dev server's output.
  return {
    ...(phase === PHASE_DEVELOPMENT_SERVER && { distDir: ".next-dev" }),
    rewrites: async () => ({
      beforeFiles: [{
        source: "/icon.svg", has: [{ type: "host", value: "(?:www\\.)?pricedrop\\..*" }], destination: "/icon-pricedrop.svg",
      }],
      afterFiles: [], fallback: [],
    }),
  };
}
