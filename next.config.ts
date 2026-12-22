import type { NextConfig } from "next";

/**
 * A static site: `next build` writes plain files to out/, which GitHub Pages serves (.github/workflows/pages.yml).
 * The game runs in the browser, so there is no server. On Pages the site lives under the repository's name
 * (user.github.io/RepublicOfVeridia), given at build time as PAGES_BASE_PATH; locally it is served from the root.
 *
 * The engine imports its own modules ESM-style ("./format.js", as tsx and Node expect); webpack resolves those
 * to the .ts sources. Turbopack has no equivalent yet, so the scripts build and serve with --webpack.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: process.env.PAGES_BASE_PATH || "",
  images: { unoptimized: true },
  webpack: (config) => {
    config.resolve.extensionAlias = { ".js": [".ts", ".tsx", ".js"] };
    return config;
  },
};

export default nextConfig;
