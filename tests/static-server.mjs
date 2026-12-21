import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public");
const port = Number(process.env.PORT || 4173);

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".woff2": "font/woff2",
};

function loadHeaders() {
  const lines = fs.readFileSync(path.join(root, "_headers"), "utf8").split(/\r?\n/);
  const headers = {};
  let active = false;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      active = line.trim() === "/*";
      continue;
    }
    if (!active) continue;
    const match = line.match(/^\s*([^:]+):\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (match[1].trim().toLowerCase() === "content-security-policy") {
      // The published file keeps upgrade-insecure-requests for HTTPS on
      // Cloudflare. This HTTP preview drops only that token so local
      // requests are not rewritten to https://127.0.0.1.
      value = value.replace(/;?\s*upgrade-insecure-requests\s*/i, "").replace(/;\s*$/, "").trim();
    }
    headers[match[1].trim()] = value;
  }

  return headers;
}

const securityHeaders = loadHeaders();

function send(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://127.0.0.1:${port}`).pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  if (pathname.includes("\0")) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  if (pathname.endsWith("/")) pathname += "index.html";
  const filePath = path.normalize(path.join(root, pathname));
  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    res.writeHead(403, securityHeaders);
    res.end("Forbidden");
    return;
  }

  try {
    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8", ...securityHeaders });
        res.end("Not found");
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": types[ext] || "application/octet-stream",
        ...securityHeaders,
      });
      res.end(req.method === "HEAD" ? undefined : data);
    });
  } catch {
    if (!res.headersSent) {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Bad request");
    }
  }
}

http.createServer(send).listen(port, "127.0.0.1");
