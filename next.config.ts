import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { agentUpgrade: false },
  // PGlite ships a WASM binary and is only used locally; keep it out of the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  turbopack: {
    root: import.meta.dirname,
    rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } },
  },
};

export default nextConfig;
