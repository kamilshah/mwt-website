// The Decap CMS editor (/admin/) must stay consistent with the site's content rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const html = readFileSync('public/admin/index.html', 'utf8');
const config = readFileSync('public/admin/config.yml', 'utf8');

describe('CMS editor', () => {
  it('loads a pinned Decap build with an integrity check and keeps the page out of search', () => {
    assert.match(html, /src="https:\/\/unpkg\.com\/decap-cms@\d+\.\d+\.\d+\/dist\/decap-cms\.js"/);
    assert.match(html, /integrity="sha384-[A-Za-z0-9+/=]+"/);
    assert.match(html, /crossorigin="anonymous"/);
    assert.match(html, /<meta name="robots" content="noindex"/);
    assert.match(html, /auth_endpoint: 'api\/auth'/);
  });

  it('saves every change as a pull request on this repository', () => {
    assert.match(config, /^\s+name: github$/m);
    assert.match(config, /^\s+repo: kamilshah\/mwt-website$/m);
    assert.match(config, /^publish_mode: editorial_workflow$/m);
  });

  it('writes pages and uploads where the site and its checks expect them', () => {
    assert.match(config, /^media_folder: public\/images\/uploads$/m);
    assert.match(config, /^public_folder: \/images\/uploads$/m);
    assert.match(config, /folder: content\/pages/);
    assert.match(config, /encoding: ascii/);
    for (const field of ['name: title', 'name: description', 'name: published', 'name: hero', 'name: alt', 'name: shows_people', 'name: consent_ref', 'name: body']) {
      assert.ok(config.includes(field), field);
    }
  });

  it('does not let editors add raw HTML or inline images to the page text', () => {
    assert.match(config, /editor_components: \[\]/);
    assert.match(config, /modes: \[rich_text\]/);
    assert.ok(!/buttons:.*image/.test(config));
  });
});
