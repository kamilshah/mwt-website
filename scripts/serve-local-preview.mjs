import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(process.cwd(), process.argv[2] || "dist");
const port = Number(process.env.PORT || 4173);
const host = "127.0.0.1";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".zip": "application/zip",
};

// Apply the same _redirects rules as Cloudflare Pages (exact paths and a trailing "/*" splat).
const redirectsFile = path.join(rootDir, "_redirects");
const redirects = fs.existsSync(redirectsFile)
  ? fs
      .readFileSync(redirectsFile, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => {
        const [from, to, status] = l.split(/\s+/);
        return { from, to, status: Number(status) || 302 };
      })
  : [];

function findRedirect(urlPath) {
  return redirects.find((r) =>
    r.from.endsWith("/*") ? urlPath.startsWith(r.from.slice(0, -1)) : r.from === urlPath,
  );
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const redirect = findRedirect(urlPath);
  if (redirect) {
    res.writeHead(redirect.status, { Location: redirect.to });
    res.end();
    return;
  }
  const cleanRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(rootDir, cleanRel === "/" || cleanRel === "." ? "index.html" : cleanRel);

  if (!filePath.startsWith(rootDir)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }

  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const fallback = path.join(rootDir, "index.html");
    if (fs.existsSync(fallback)) {
      filePath = fallback;
    } else {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(port, host, () => {
  console.log(`Serving ${rootDir} at http://${host}:${port}`);
});
