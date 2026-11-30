import fs from "node:fs";
import path from "node:path";

const accessToken = process.env.GDRIVE_ACCESS_TOKEN;
const folderId = process.env.GDRIVE_PREVIEW_FOLDER_ID;
const filePath = process.argv[2];

if (!accessToken) {
  console.error("Missing GDRIVE_ACCESS_TOKEN");
  process.exit(1);
}
if (!folderId) {
  console.error("Missing GDRIVE_PREVIEW_FOLDER_ID");
  process.exit(1);
}
if (!filePath || !fs.existsSync(filePath)) {
  console.error("Usage: node scripts/upload-drive-preview.mjs <path-to-file>");
  process.exit(1);
}

const fileName = path.basename(filePath);
const fileBuffer = fs.readFileSync(filePath);
const boundary = `----mwtBoundary${Date.now()}`;

const metadataPart = Buffer.from(
  `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify({ name: fileName, parents: [folderId] })}\r\n`
);
const fileHeaderPart = Buffer.from(
  `--${boundary}\r\n` +
    `Content-Type: application/octet-stream\r\n\r\n`
);
const closingPart = Buffer.from(`\r\n--${boundary}--\r\n`);
const body = Buffer.concat([metadataPart, fileHeaderPart, fileBuffer, closingPart]);

const res = await fetch(
  "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink",
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": `multipart/related; boundary=${boundary}`
    },
    body
  }
);

const data = await res.json();
if (!res.ok || !data.id) {
  console.error("Google Drive upload failed:", JSON.stringify(data));
  process.exit(1);
}

console.log(`Uploaded '${data.name}' (id: ${data.id}) to folder ${folderId}`);
