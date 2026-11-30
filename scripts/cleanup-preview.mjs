import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const projectName = process.env.CF_PAGES_PROJECT || "mwt-website-preview";
const distDir = path.resolve(process.cwd(), "dist");

const hasFlag = (flag) => args.includes(flag);
const getValue = (flag) => {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : undefined;
};

const skipLocal = hasFlag("--no-local");
const checkMerged = hasFlag("--if-merged") || Boolean(getValue("--pr"));
const deleteProject = hasFlag("--delete-project");
const deploymentId = getValue("--deployment-id");
const prNumber = getValue("--pr");

function removeLocalDist() {
  if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
    console.log(`Removed local build directory: ${distDir}`);
  } else {
    console.log("No local dist/ directory to remove.");
  }
}

function isCurrentBranchOrPrMerged() {
  try {
    if (prNumber) {
      const out = execFileSync(
        "gh",
        ["pr", "view", prNumber, "--json", "state,mergedAt"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
      );
      const data = JSON.parse(out);
      return data.state === "MERGED" || Boolean(data.mergedAt);
    }

    const branch = execFileSync("git", ["branch", "--show-current"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();

    if (!branch) return false;

    const out = execFileSync(
      "gh",
      ["pr", "list", "--head", branch, "--state", "merged", "--json", "number"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
    );
    const mergedPrs = JSON.parse(out);
    return Array.isArray(mergedPrs) && mergedPrs.length > 0;
  } catch {
    return false;
  }
}

if (!skipLocal) {
  removeLocalDist();
}

if (checkMerged && !isCurrentBranchOrPrMerged()) {
  console.log(
    `Skipping Cloudflare cleanup: ${prNumber ? `PR #${prNumber}` : "current branch"} is not marked as merged.`
  );
  process.exit(0);
}

if (deploymentId) {
  console.log(`Deleting Cloudflare Pages deployment '${deploymentId}' from '${projectName}'...`);
  execFileSync(
    "npx",
    ["wrangler", "pages", "deployment", "delete", deploymentId, "--project-name", projectName, "--force"],
    { stdio: "inherit" }
  );
}

if (deleteProject) {
  console.log(`Deleting Cloudflare Pages project '${projectName}'...`);
  execFileSync(
    "npx",
    ["wrangler", "pages", "project", "delete", projectName, "--yes"],
    { stdio: "inherit" }
  );
} else if (!deploymentId) {
  console.log(
    `Local cleanup complete. To delete the Cloudflare Pages project '${projectName}', pass --delete-project (or --if-merged --delete-project after PR merge).`
  );
}
