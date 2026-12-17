import type { NextConfig } from "next";

/**
 * The engine imports its own modules ESM-style ("./format.js", as tsx and Node expect); webpack resolves those
 * to the .ts sources. Turbopack has no equivalent yet, so the scripts build and serve with --webpack.
 */
const nextConfig: NextConfig = {
  webpack: (config) => {
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
