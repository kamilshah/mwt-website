// Local preview server for the static build (dist/). Mirrors Cloudflare Pages closely enough for E2E:
// applies public/_redirects (exact paths and "/*" splats) and path-based rules in public/_headers.
// Host-specific _headers rules (https://...) are skipped locally.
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
  ".yml": "text/yaml; charset=utf-8",
  ".zip": "application/zip",
};

function readLines(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n") : [];
}

const redirects = readLines(path.join(rootDir, "_redirects"))
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith("#"))
  .map((l) => {
    const [from, to, status] = l.split(/\s+/);
    return { from, to, status: Number(status) || 302 };
  });

/** Parses _headers: a path line, then indented "Name: value" lines. */
export function parseHeaders(lines) {
  const rules = [];
  let current = null;
  for (const raw of lines) {
    if (!raw.trim() || raw.trim().startsWith("#")) continue;
    if (/^\s/.test(raw)) {
      const i = raw.indexOf(":");
      if (current && raw.trim().startsWith("!")) current.headers.push([raw.trim(), ""]);
      else if (current && i > 0) current.headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    } else {
      current = { pattern: raw.trim(), headers: [] };
      rules.push(current);
    }
  }
  return rules;
}

const headerRules = parseHeaders(readLines(path.join(rootDir, "_headers"))).filter((r) => r.pattern.startsWith("/"));

const matches = (pattern, urlPath) =>
  pattern.endsWith("/*") ? urlPath.startsWith(pattern.slice(0, -1)) : pattern === urlPath;

function extraHeaders(urlPath) {
  const out = {};
  for (const rule of headerRules) {
    if (!matches(rule.pattern, urlPath)) continue;
    for (const [k, v] of rule.headers) {
      if (k.startsWith("!")) delete out[k.slice(1).trim()];
      else out[k] = v;
    }
  }
  return out;
}

const server = http.createServer((req, res) => {
  let urlPath;
  try {
    urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  const redirect = redirects.find((r) => matches(r.from, urlPath));
  if (redirect) {
    res.writeHead(redirect.status, { Location: redirect.to });
    res.end();
    return;
  }

  const cleanRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(rootDir, cleanRel === "/" || cleanRel === "." ? "index.html" : cleanRel);

  // Must stay inside rootDir (a plain prefix check would also accept e.g. "dist-other").
  if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    // Like Cloudflare Pages: a folder address without its trailing slash redirects to the slash form.
    if (!urlPath.endsWith("/")) {
      const query = (req.url || "").includes("?") ? (req.url || "").slice((req.url || "").indexOf("?")) : "";
      res.writeHead(308, { Location: `${urlPath}/${query}` });
      res.end();
      return;
    }
    filePath = path.join(filePath, "index.html");
  }

  let status = 200;
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    const notFound = path.join(rootDir, "404.html");
    if (fs.existsSync(notFound)) {
      filePath = notFound;
      status = 404;
    } else {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(status, { "Content-Type": mimeTypes[ext] || "application/octet-stream", ...extraHeaders(urlPath) });
  fs.createReadStream(filePath).pipe(res);
});

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  server.listen(port, host, () => {
    console.log(`Serving ${rootDir} at http://${host}:${port}`);
  });
}
