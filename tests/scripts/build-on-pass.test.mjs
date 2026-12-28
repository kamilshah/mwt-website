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

  it("writes BUILD_VERSION into the build, so every preview and test run can show which build it is", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.ok(yaml.includes('echo "BUILD_VERSION=$BUILD_VERSION" >> "$GITHUB_ENV"'));
    assert.ok(yaml.indexOf('echo "BUILD_VERSION=$BUILD_VERSION" >> "$GITHUB_ENV"') < yaml.indexOf("run: npm run build"));
  });

  // The preview is deployed by Deploy Preview, never from this pull-request workflow (T-034).
  it("posts the preview URL from Deploy Preview, which parses Wrangler's output", () => {
    const preview = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "deploy-preview.yml"), "utf8");
    assert.ok(
      preview.includes(
        "PREVIEW_URL=$(printf '%s\\n' \"$DEPLOY_OUTPUT\" | grep -Eo 'https://[a-zA-Z0-9.-]+\\.pages\\.dev' | head -n 1)"
      )
    );
    assert.ok(preview.includes('echo "preview_url=$PREVIEW_URL" >> "$GITHUB_OUTPUT"'));
    assert.ok(preview.includes('gh pr comment "$PR_NUMBER" --body "Preview of commit \\`$short\\` (Build on Pass run $RUN_NUMBER) deployed for \\`$BRANCH_NAME\\`: $PREVIEW_URL'));
  });

  it("never interpolates the branch name directly into a run script", () => {
    for (const file of ["build-on-pass.yml", "deploy-preview.yml"]) {
      const yaml = fs.readFileSync(path.join(repoRoot, ".github", "workflows", file), "utf8");
      const runBlocks = yaml.split(/\n\s+run: \|/).slice(1).map((b) => b.split(/\n\s+- name:/)[0]);
      for (const block of runBlocks) {
        assert.ok(!block.includes("${{ github.head_ref }}"), `${file}: github.head_ref must be passed via env`);
        assert.ok(!block.includes("${{ github.event.workflow_run.head_branch"), `${file}: the branch must be passed via env`);
      }
    }
  });

  it("checks and inspects the preview build, and logs Wrangler errors before exiting", () => {
    const yaml = fs.readFileSync(path.join(repoRoot, ".github", "workflows", "deploy-preview.yml"), "utf8");
    const indexCheck = yaml.indexOf('if [ ! -f "$SITE/dist/index.html" ]; then');
    const inspectIndex = yaml.indexOf('ls -la "$SITE/dist"');
    const deployIndex = yaml.indexOf('"$wrangler" pages deploy "$SITE/dist" --project-name="$PROJECT"');
    assert.ok(indexCheck > 0 && inspectIndex > indexCheck && deployIndex > inspectIndex, "check index.html, inspect, then deploy");
    assert.ok(yaml.includes('if [ "$DEPLOY_EXIT" -ne 0 ]; then'));
    assert.ok(yaml.includes("wrangler pages deploy exited with status $DEPLOY_EXIT for project '$PROJECT'"));
    assert.ok(yaml.includes('exit "$DEPLOY_EXIT"'));
  });

  it("builds the site once and reuses the build for e2e and the quality report (T-032)", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    assert.equal((yaml.match(/npm run build\b/g) ?? []).length, 1, "exactly one build per run");
    assert.ok(!yaml.includes("npm run test:e2e"), "e2e must not rebuild");
    assert.match(yaml, /\n  e2e:\n(?:.*\n)*?    needs: build\n/);
    assert.match(yaml, /\n  report:\n(?:.*\n)*?    needs: \[verify, build\]\n/);
    assert.ok(yaml.includes("run: npx playwright test"));
    for (const job of ["e2e", "report"]) {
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

  it("bundles the Pages Functions from the full checkout, so every lib folder they import is in the preview", () => {
    const yaml = fs.readFileSync(workflowPath, "utf8");
    const build = yaml.split("\n  build:\n")[1].split(/\n  [a-z-]+:\n/)[0];
    const checkout = build.split("uses: actions/checkout@")[1].split(/\n\s+- name:/)[0];
    assert.doesNotMatch(checkout, /sparse-checkout/, "the whole repository, so esbuild resolves every import");
    assert.ok(build.includes("pages functions build functions --outdir dist/_worker.js"));
    const imported = new Set();
    // Functions may sit in sub-folders (functions/api/donate/, T-087), so walk them all and resolve each import.
    const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
    for (const f of walk("functions/api")) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/from '(\.\.\/[^']+)'/g)) {
        const target = path.normalize(path.join(path.dirname(f), m[1])).split(path.sep);
        if (target[0] === "lib" && target.length > 2) imported.add(`lib/${target[1]}`);
      }
    }
    assert.ok(imported.has("lib/giftaid") && imported.has("lib/paypal"));
    for (const dir of imported) assert.ok(fs.existsSync(dir), `${dir} is imported by a function`);
  });
});
