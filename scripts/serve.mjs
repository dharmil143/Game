/**
 * Serve the built site (out/) the way GitHub Pages does, to try a build before it is deployed:
 * `npm run build && npm start`, then open http://localhost:3000 (PORT to change it). A build made with
 * PAGES_BASE_PATH is served under that path. No dependencies; for local use only.
 */
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = join(process.cwd(), "out");
const base = process.env.PAGES_BASE_PATH ?? "";
const port = Number(process.env.PORT) || 3000;
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".woff2": "font/woff2", ".txt": "text/plain" };

async function file(path) {
  const info = await stat(path).catch(() => null);
  if (info?.isFile()) return path;
  if (info?.isDirectory()) return file(join(path, "index.html"));
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  let path = decodeURIComponent(url.pathname);
  if (base && !path.startsWith(base)) path = "/404.html";
  else path = path.slice(base.length) || "/";
  const safe = normalize(join(root, path));
  const found = safe.startsWith(root) ? await file(safe) : null;
  if (found && !extname(path) && !path.endsWith("/")) {
    res.writeHead(301, { location: `${base}${path}/${url.search}` }).end();
    return;
  }
  const served = found ?? join(root, "404.html");
  res.writeHead(found ? 200 : 404, { "content-type": types[extname(served)] ?? "application/octet-stream" });
  res.end(await readFile(served));
}).listen(port, () => console.log(`Serving out/ at http://localhost:${port}${base}/`));
