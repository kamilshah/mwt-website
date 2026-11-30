import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { describe, it } from "node:test";

const repoRoot = process.cwd();
const scriptSource = path.join(repoRoot, "scripts", "cleanup-preview.mjs");

function setupWorkspace({ prState = "OPEN", createDist = true } = {}) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mwt-cleanup-test-"));
  const scriptsDir = path.join(tmpDir, "scripts");
  const binDir = path.join(tmpDir, "bin");
  const logFile = path.join(tmpDir, "commands.log");

  fs.mkdirSync(scriptsDir, { recursive: true });
  fs.mkdirSync(binDir, { recursive: true });
  fs.copyFileSync(scriptSource, path.join(scriptsDir, "cleanup-preview.mjs"));

  if (createDist) {
    const distDir = path.join(tmpDir, "dist");
    fs.mkdirSync(distDir, { recursive: true });
    fs.writeFileSync(
      path.join(distDir, "index.html"),
      "<!doctype html><title>Mercy Welfare Trust</title><p>UK Registered Charity 1147907</p>"
    );
  }

  const mockGhPath = path.join(binDir, "gh");
  fs.writeFileSync(
    mockGhPath,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, "gh " + args.join(" ") + "\\n");
const state = ${JSON.stringify(prState)};
if (args.includes("pr") && args.includes("view")) {
  console.log(JSON.stringify({ state, mergedAt: state === "MERGED" ? "2026-11-30T20:00:00Z" : null }));
} else if (args.includes("pr") && args.includes("list")) {
  console.log(JSON.stringify(state === "MERGED" ? [{ number: 12 }] : []));
} else {
  console.log("[]");
}
`,
    { mode: 0o755 }
  );

  const mockNpxPath = path.join(binDir, "npx");
  fs.writeFileSync(
    mockNpxPath,
    `#!/usr/bin/env node
const fs = require("node:fs");
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(logFile)}, "npx " + args.join(" ") + "\\n");
process.exit(0);
`,
    { mode: 0o755 }
  );

  return { tmpDir, logFile, binDir };
}

function runCleanup(workspace, args = [], extraEnv = {}) {
  return execFileSync(
    process.execPath,
    [path.join(workspace.tmpDir, "scripts", "cleanup-preview.mjs"), ...args],
    {
      cwd: workspace.tmpDir,
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${workspace.binDir}:${process.env.PATH}`,
        ...extraEnv,
      },
    }
  );
}

describe("preview flow and cleanup script", () => {
  it("configures preview:wrangler and preview:cleanup in package.json", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
    assert.ok(pkg.scripts?.["preview:wrangler"], "preview:wrangler script should exist");
    assert.ok(pkg.scripts?.["preview:cleanup"], "preview:cleanup script should exist");
    assert.match(pkg.scripts["preview:wrangler"], /wrangler pages deploy dist/);
    assert.match(pkg.scripts["preview:cleanup"], /cleanup-preview\.mjs/);
  });

  it("removes local dist/ without calling wrangler when --delete-project is omitted", () => {
    const ws = setupWorkspace({ createDist: true });
    try {
      const output = runCleanup(ws);
      assert.equal(fs.existsSync(path.join(ws.tmpDir, "dist")), false);
      assert.match(output, /Removed local build directory/);
      const logged = fs.existsSync(ws.logFile) ? fs.readFileSync(ws.logFile, "utf8") : "";
      assert.equal(logged, "");
    } finally {
      fs.rmSync(ws.tmpDir, { recursive: true, force: true });
    }
  });

  it("skips Cloudflare project deletion when PR is not merged", () => {
    const ws = setupWorkspace({ prState: "OPEN", createDist: true });
    try {
      const output = runCleanup(ws, ["--pr", "12", "--delete-project"]);
      assert.equal(fs.existsSync(path.join(ws.tmpDir, "dist")), false);
      assert.match(output, /Skipping Cloudflare cleanup: PR #12 is not marked as merged/);
      const logged = fs.readFileSync(ws.logFile, "utf8");
      assert.match(logged, /^gh pr view 12 --json state,mergedAt/m);
      assert.doesNotMatch(logged, /wrangler pages project delete/);
    } finally {
      fs.rmSync(ws.tmpDir, { recursive: true, force: true });
    }
  });

  it("removes local dist/ and deletes the Cloudflare Pages project when PR is merged", () => {
    const ws = setupWorkspace({ prState: "MERGED", createDist: true });
    try {
      const output = runCleanup(ws, ["--pr", "12", "--delete-project"], {
        CF_PAGES_PROJECT: "mwt-website-preview",
      });
      assert.equal(fs.existsSync(path.join(ws.tmpDir, "dist")), false);
      assert.match(output, /Deleting Cloudflare Pages project 'mwt-website-preview'/);
      const logged = fs.readFileSync(ws.logFile, "utf8");
      assert.match(logged, /^gh pr view 12 --json state,mergedAt/m);
      assert.match(
        logged,
        /^npx wrangler pages project delete mwt-website-preview --yes/m
      );
    } finally {
      fs.rmSync(ws.tmpDir, { recursive: true, force: true });
    }
  });
});
