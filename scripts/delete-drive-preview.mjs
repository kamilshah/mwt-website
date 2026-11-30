const accessToken = process.env.GDRIVE_ACCESS_TOKEN;
const fileId = process.argv[2];

if (!accessToken) {
  console.error("Missing GDRIVE_ACCESS_TOKEN");
  process.exit(1);
}
if (!fileId) {
  console.error("Usage: node scripts/delete-drive-preview.mjs <drive-file-id>");
  process.exit(1);
}

const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`, {
  method: "DELETE",
  headers: {
    Authorization: `Bearer ${accessToken}`
  }
});

if (res.status !== 204 && res.status !== 404) {
  const errText = await res.text();
  console.error(`Failed to delete Drive file ${fileId} (HTTP ${res.status}): ${errText}`);
  process.exit(1);
}

console.log(`Cleaned up Google Drive file ${fileId} (HTTP ${res.status})`);
