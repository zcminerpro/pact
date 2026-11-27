// Local stand-in for Netlify: static files from site/, /api/* through the function, memory storage.
globalThis.__PACT_MEMORY__ = true;
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const { default: api } = await import("../netlify/functions/api.mjs");
const root = path.resolve(fileURLToPath(new URL("../site/", import.meta.url))), port = Number(process.argv[2] || 8788);
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff": "font/woff", ".txt": "text/plain" };
const routes = { "/new": "/new.html", "/": "/index.html" };
http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (globalThis.__PACT_TEST_HANDLER__ && await globalThis.__PACT_TEST_HANDLER__(req, res)) return;
  if (url.pathname.startsWith("/api/")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await api(new Request("http://x" + req.url, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  let rel = routes[url.pathname] || (url.pathname.startsWith("/d/") ? "/deal.html" : decodeURIComponent(url.pathname));
  const p = path.join(root, rel);
  if (!p.startsWith(root + path.sep) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404, { "content-type": "text/plain" }); return res.end("not found: " + url.pathname); }
  res.writeHead(200, { "content-type": types[path.extname(p)] || "application/octet-stream" }); fs.createReadStream(p).pipe(res);
}).on("error", e => { console.error(e.code === "EADDRINUSE" ? `Port ${port} is busy: another PACT window is probably open. Close it and run this again.` : e); process.exit(1); })
  .listen(port, "127.0.0.1", () => console.log(`PACT is running at http://127.0.0.1:${port}`));
