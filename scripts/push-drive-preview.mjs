import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  }
}

const clientId = process.env.GDRIVE_CLIENT_ID;
const clientSecret = process.env.GDRIVE_CLIENT_SECRET;
const refreshToken = process.env.GDRIVE_REFRESH_TOKEN;
const folderId = process.env.GDRIVE_PREVIEW_FOLDER_ID || "1sXzMqEJ_uG_oTkqFTZHGmexGqo_cqoxl";

if (!clientId || !clientSecret || !refreshToken) {
  console.error("Missing GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, or GDRIVE_REFRESH_TOKEN.");
  process.exit(1);
}

const sourceInput = path.resolve(process.cwd(), process.argv[2] || "dist");
if (!fs.existsSync(sourceInput)) {
  console.error(`Source path not found: ${sourceInput}`);
  process.exit(1);
}

fs.mkdirSync(path.resolve(process.cwd(), "dist"), { recursive: true });
const archivePath = path.resolve(process.cwd(), "dist/preview.zip");
if (fs.existsSync(archivePath)) {
  fs.unlinkSync(archivePath);
}

const stat = fs.statSync(sourceInput);
if (stat.isDirectory()) {
  execFileSync("zip", ["-r", archivePath, path.basename(sourceInput), "-x", "*.zip"], {
    cwd: path.dirname(sourceInput),
    stdio: "inherit",
  });
} else {
  execFileSync("zip", ["-j", archivePath, sourceInput], { stdio: "inherit" });
}

const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  }),
});

if (!tokenRes.ok) {
  console.error(`Token refresh failed (${tokenRes.status}): ${await tokenRes.text()}`);
  process.exit(1);
}

const { access_token: accessToken } = await tokenRes.json();
if (!accessToken) {
  console.error("Token response missing access_token.");
  process.exit(1);
}

const boundary = `mwt_boundary_${Date.now()}`;
const fileBytes = fs.readFileSync(archivePath);
const metadataPart = Buffer.from(
  `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify({ name: "preview.zip", parents: [folderId] })}\r\n`,
  "utf8"
);
const fileHeader = Buffer.from(
  `--${boundary}\r\n` +
    `Content-Type: application/zip\r\n\r\n`,
  "utf8"
);
const closingPart = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
const body = Buffer.concat([metadataPart, fileHeader, fileBytes, closingPart]);

const uploadRes = await fetch(
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`,
      "Content-Length": String(body.length),
    },
    body,
  }
);

if (!uploadRes.ok) {
  console.error(`Drive upload failed (${uploadRes.status}): ${await uploadRes.text()}`);
  process.exit(1);
}

const uploaded = await uploadRes.json();
console.log(`Uploaded '${uploaded.name}' (id: ${uploaded.id}) -> ${uploaded.webViewLink}`);
