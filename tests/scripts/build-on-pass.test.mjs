import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

const repoRoot = process.cwd();
const workflowPath = path.join(repoRoot, ".github", "workflows", "build-on-pass.yml");

describe("build-on-pass workflow configuration", () => {
  it("generates BUILD_VERSION in the build job and exposes it as a job output", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.match(yaml, /build:\s*\n(?:\s+.*\n)*?\s+needs:\s*verify\b/m);
    assert.match(
      yaml,
      /outputs:\s*\n\s+build_version:\s*\$\{\{\s*steps\.version\.outputs\.build_version\s*\}\}/m
    );
    assert.ok(
      yaml.includes('BUILD_VERSION="0.1.0+${{ github.run_number }}.${SHORT_SHA}"')
    );
    assert.ok(yaml.includes('echo "build_version=$BUILD_VERSION" >> "$GITHUB_OUTPUT"'));
  });

  it("passes BUILD_VERSION to deploy-preview-comment and includes it in the PR comment", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.match(
      yaml,
      /deploy-preview-comment:\s*\n(?:\s+.*\n)*?\s+needs:\s*\[verify,\s*build\]/m
    );
    assert.match(
      yaml,
      /BUILD_VERSION:\s*\$\{\{\s*needs\.build\.outputs\.build_version\s*\}\}/
    );
    assert.ok(yaml.includes('gh pr comment "$PR_NUMBER" --body "Preview build \\`$BUILD_VERSION\\`'));
  });

  it("parses the Cloudflare Pages URL and posts it to the PR", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.match(yaml, /wrangler(@[0-9.]+)? pages deploy dist --project-name=mwt-website-preview/);
    assert.ok(
      yaml.includes(
        "PREVIEW_URL=$(printf '%s\\n' \"$DEPLOY_OUTPUT\" | grep -Eo 'https://[a-zA-Z0-9.-]+\\.pages\\.dev' | head -n 1)"
      )
    );
    assert.ok(yaml.includes('echo "preview_url=$PREVIEW_URL" >> "$GITHUB_OUTPUT"'));
    assert.ok(
      yaml.includes(
        'gh pr comment "$PR_NUMBER" --body "Preview build \\`$BUILD_VERSION\\` deployed for \\`$BRANCH_NAME\\`: $PREVIEW_URL'
      )
    );
  });

  it("never interpolates the branch name directly into a run script", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    const runBlocks = yaml.split(/\n\s+run: \|/).slice(1).map((b) => b.split(/\n\s+- name:/)[0]);
    for (const block of runBlocks) {
      assert.ok(!block.includes("${{ github.head_ref }}"), "github.head_ref must be passed via env");
    }
  });

  it("inspects dist and logs Wrangler errors before exiting", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    const inspectIndex = yaml.indexOf("ls -la dist");
    const deployIndex = yaml.search(/wrangler(@[0-9.]+)? pages deploy dist --project-name=mwt-website-preview/);

    assert.notEqual(inspectIndex, -1);
    assert.notEqual(deployIndex, -1);
    assert.ok(inspectIndex < deployIndex, "Expected 'ls -la dist' before 'wrangler pages deploy'");
    assert.ok(yaml.includes('if [ "$DEPLOY_EXIT" -ne 0 ]; then'));
    assert.ok(
      yaml.includes(
        "ERROR: wrangler pages deploy exited with status $DEPLOY_EXIT for project 'mwt-website-preview'"
      )
    );
    assert.ok(yaml.includes('exit "$DEPLOY_EXIT"'));
  });

  it("builds the site once and reuses the build for e2e and the quality report (T-032)", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.equal((yaml.match(/npm run build\b/g) ?? []).length, 1, "exactly one build per run");
    assert.ok(!yaml.includes("npm run test:e2e"), "e2e must not rebuild");
    assert.match(yaml, /\n  e2e:\n(?:.*\n)*?    needs: build\n/);
    assert.match(yaml, /\n  report:\n(?:.*\n)*?    needs: \[verify, build\]\n/);
    assert.ok(yaml.includes("run: npx playwright test"));
    for (const job of ["e2e", "report", "deploy-preview-comment"]) {
      const block = yaml.split(`\n  ${job}:\n`)[1].split(/\n  [a-z-]+:\n/)[0];
      assert.ok(block.includes("name: mwt-preview-dist"), `${job} downloads the build artifact`);
    }
  });

  it("compares page weight with main's cached weights instead of building the base branch", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.ok(!fs.existsSync(path.join(repoRoot, ".github", "workflows", "quality-report.yml")));
    assert.match(yaml, /actions\/cache\/save@[0-9a-f]{40} # v/);
    assert.match(yaml, /actions\/cache\/restore@[0-9a-f]{40} # v/);
    assert.ok(yaml.includes("key: page-weights-${{ github.sha }}"));
    assert.ok(yaml.includes("key: page-weights-${{ github.event.pull_request.base.sha }}"));
  });

  it("cancels superseded PR runs but never main", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.ok(yaml.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' }}"));
  });

  it("uploads every lib folder the Pages Functions import with the preview", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    const sparse = yaml.match(/sparse-checkout: \|\n((?: {12}\S+\n)+)/)[1].split("\n").map((l) => l.trim()).filter(Boolean);
    const imported = new Set();
    for (const f of fs.readdirSync("functions/api")) {
      const src = fs.readFileSync(path.join("functions/api", f), "utf8");
      for (const m of src.matchAll(/from '\.\.\/\.\.\/(lib\/[^/']+)\//g)) imported.add(m[1]);
    }
    assert.ok(imported.has("lib/giftaid"));
    for (const dir of imported) assert.ok(sparse.includes(dir), `${dir} is imported by a function but not deployed`);
  });
});
