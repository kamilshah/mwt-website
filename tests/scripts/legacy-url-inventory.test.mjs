// Launch gate: helpers of scripts/legacy-url-inventory.mjs (no network).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { locations, missing, toPath } from '../../scripts/legacy-url-inventory.mjs';

describe('legacy URL inventory', () => {
  it('reads <loc> entries from a sitemap', () => {
    const xml = '<urlset><url><loc>https://mercywelfaretrust.com/zakat/</loc></url><url><loc> https://mercywelfaretrust.com/?a=1&amp;b=2 </loc></url></urlset>';
    assert.deepEqual(locations(xml), ['https://mercywelfaretrust.com/zakat/', 'https://mercywelfaretrust.com/?a=1&b=2']);
  });

  it('turns site URLs into paths and ignores uploads and other hosts', () => {
    assert.equal(toPath('https://mercywelfaretrust.com/'), '/');
    assert.equal(toPath('https://mercywelfaretrust.com/product/zakat/'), '/product/zakat');
    assert.equal(toPath('https://www.mercywelfaretrust.com/about-us'), '/about-us');
    assert.equal(toPath('https://mercywelfaretrust.com/wp-content/uploads/a.jpg'), null);
    assert.equal(toPath('https://example.org/zakat/'), null);
    assert.equal(toPath('not a url'), null);
  });

  it('lists sitemap paths that the inventory does not cover', () => {
    const inventory = { urls: { '/': '/', '/zakat': '/zakat/' } };
    assert.deepEqual(missing(['/zakat', '/new-page', '/new-page', '/'], inventory), ['/new-page']);
  });
});
