import { expect, test } from '@playwright/test';

import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { FUNDS } from '../helpers/funds.mjs';

const data = { funds: FUNDS };

const ZAKAT_NISAB_GBP = data.funds.find((f) => f.slug === 'zakat').nisab.approxGbp.toFixed(2);

const PUBLIC_EMAIL = ['info', 'mercywelfaretrust.com'].join('@');
// Landscape gallery photos, from the files themselves (the banner rule in specs/07 §6).
const LANDSCAPE = new Set();
for (const g of data.funds.flatMap((f) => f.gallery ?? [])) {
  const { width, height } = await sharp(new URL(`../../public${g.src}`, import.meta.url).pathname).metadata();
  if (width > height) LANDSCAPE.add(g.src);
}
/** A fund page's banner: another published landscape photo than the card's if there is one (never one that sits beside a section, T-130), else the card photo. */
const bannerPhoto = (f) =>
  (f.gallery ?? []).find((g) => g.published !== false && !g.section && g.src !== f.image?.src && LANDSCAPE.has(g.src)) ?? f.image;
/** Photos a fund page's gallery shows: published, not the banner photo, at most three (specs/07). */
const shownGallery = (slug) => {
  const f = data.funds.find((x) => x.slug === slug);
  return (f.gallery ?? []).filter((g) => g.published !== false && g.src !== bannerPhoto(f)?.src).slice(0, 3).filter((g) => !g.section);
};
const variant = (src) => src.replace(/^\/images\//, '/img/').replace(/\.(jpe?g|png|webp)$/i, '');
// Counts come from the content, not hard-coded numbers (T-041). "Our projects" is every fund except the
// Zakat and Sadaqah category (lib/content/catalog.ts PROJECT_FUNDS).
const PROJECT_FUNDS = data.funds.filter((f) => !['zakat', 'sadaqah'].includes(f.slug));
const TESTIMONIALS = JSON.parse(readFileSync(new URL('../../content/testimonials.json', import.meta.url), 'utf8')).testimonials;
const RAMADAN_ITEMS = readFileSync(new URL('../../content/funds/ramadan-2027.md', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => /^[-*] /.test(l)).length;

test.describe('home, header and footer (REQ-HOME-001)', () => {
  test('shows the two old-site testimonials without names (CEO, 2026-12-02)', async ({ page }) => {
    await page.goto('/');
    const voices = page.getByRole('region', { name: 'Hear from people we have supported' });
    await expect(voices.locator('blockquote')).toHaveCount(2);
    await expect(voices.locator('.testimonials figcaption')).toHaveText(TESTIMONIALS.map((t) => t.caption));
  });

  test('testimonial photos sit beside their words, or above them on phones, with no consent details (T-131)', async ({ page, isMobile }) => {
    await page.goto('/');
    const cards = page.locator('.testimonials figure');
    await expect(cards).toHaveCount(TESTIMONIALS.length);
    for (const [i, t] of TESTIMONIALS.entries()) {
      await expect(cards.nth(i).locator('blockquote')).toHaveCount(t.quote ? 1 : 0);
      await expect(cards.nth(i).getByRole('img')).toHaveCount(t.photo ? 1 : 0);
      if (!t.photo) continue;
      const img = cards.nth(i).getByRole('img', { name: t.photo.alt });
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);
      const photo = await img.boundingBox();
      const words = await cards.nth(i).locator(t.quote ? 'blockquote' : 'figcaption').boundingBox();
      if (isMobile) expect(photo.y + photo.height).toBeLessThanOrEqual(words.y);
      else expect(photo.x + photo.width).toBeLessThanOrEqual(words.x);
      expect(await page.content()).not.toContain(t.photo.consentRef);
    }
  });

  test('shows the mission, contact email, charity number and a working local logo', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Mercy Welfare Trust');
    await expect(page.getByRole('heading', { name: 'Our mission' })).toBeVisible();
    await expect(page.locator('main').getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
    await expect(page.locator('footer')).toContainText('UK Registered Charity 1147907');

    const logo = page.getByRole('banner').getByRole('img', { name: 'Mercy Welfare Trust logo' });
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    // Served as a small pre-resized WebP, not the 1290px original.
    expect(await logo.getAttribute('src')).toMatch(/^\/img\/mwt-logo-\d+\.webp$/);
    expect(await logo.getAttribute('srcset')).toContain('/img/mwt-logo-128.webp 1x');
    const res = await page.request.get(await logo.getAttribute('src'));
    expect(res.headers()['content-type']).toBe('image/webp');
    expect((await res.body()).length).toBeLessThan(20_000);
  });

  test('footer links to the policy pages', async ({ page }) => {
    await page.goto('/');
    const footer = page.getByRole('contentinfo');
    for (const name of ['100% Donation Policy', 'Gift Aid', 'Privacy Policy', 'Bank transfer', 'Our projects']) {
      await expect(footer.getByRole('link', { name })).toBeVisible();
    }
  });
});

test.describe('Gift Aid (REQ-GA-001)', () => {
  test('explains 25p per £1 and the 4-year rules, and estimates Gift Aid', async ({ page }) => {
    await page.goto('/gift-aid-form/');
    const main = page.locator('main');
    await expect(main).toContainText('25p for every £1');
    await expect(main).toContainText('£20 becomes £25');
    await expect(main).toContainText('4 years before it');
    await expect(main).toContainText('4 years from your last donation');
    await page.getByLabel('Your donation (£)').fill('100');
    await expect(page.getByRole('status')).toHaveText('Gift Aid adds £25.00, so your gift is worth £125.00.');
    await expect(main).toContainText('coming soon');
  });
});

test.describe('about us (REQ-CORE-INFO-001)', () => {
  test('tells the story since 2011, how we deliver, where we work and transparency, with the logo and contact email', async ({ page }) => {
    for (const path of ['/about-us/', '/about']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/about-us\/$/);
    }
    const main = page.locator('main');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About us');
    await expect(main).toContainText('UK Registered Charity No. 1147907');
    await expect(main).toContainText('active since 2011');
    await expect(main).toContainText('food distribution, healthcare, education and emergency relief');
    await expect(page.getByRole('heading', { name: 'How we deliver to those in need' })).toBeVisible();
    await expect(main).toContainText('Where we work:');
    await expect(main).toContainText('Madinah in Saudi Arabia');
    await expect(main.getByRole('link', { name: '100% Donation Policy' })).toHaveAttribute('href', '/100-donation-policy/');
    await expect(main.getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
    const logo = main.getByRole('img', { name: 'Mercy Welfare Trust logo' });
    expect(await logo.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  });
});

test.describe('contact (REQ-CORE-INFO-001, REQ-CONTACT-001)', () => {
  // Synthetic test values only; the address is assembled at runtime.
  const visitorEmail = ['visitor', 'example.org'].join('@');

  // The e2e suite runs against the same build that is deployed (T-032), which may have a Turnstile
  // site key. Cloudflare's script is replaced by a stand-in that hands back a token, so the tests behave
  // the same with or without the key (the server-side check is unit-tested).
  test.beforeEach(async ({ page }) => {
    await page.route('https://challenges.cloudflare.com/**', (route) =>
      route.fulfill({
        contentType: 'text/javascript',
        // Like the real widget: a token on render, and a fresh one after each reset (tokens are single-use).
        body: 'var o_;window.turnstile={render:function(el,o){o_=o;setTimeout(function(){o.callback("e2e-token")},0);return "w1"},reset:function(){setTimeout(function(){o_&&o_.callback("e2e-token-2")},0)},remove:function(){}};',
      }),
    );
  });
  const withoutToken = ({ turnstileToken, ...rest }) => (void turnstileToken, rest);

  async function fillValid(page) {
    await page.getByLabel('Title (optional)').selectOption('Dr');
    await page.getByLabel('Name').fill('A Visitor');
    await page.getByLabel('Email address').fill(visitorEmail);
    await page.getByLabel('Subject').selectOption('Gift Aid');
    await page.getByLabel('Message', { exact: true }).fill('A question about Gift Aid');
    await page.getByLabel(/twenty-five plus three/i).fill('28');
  }

  test('validates input in the browser, shows accessible errors and posts nothing', async ({ page }) => {
    let posted = 0;
    await page.route('**/api/contact', (route) => {
      posted += 1;
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto('/contact-us/');
    await page.getByRole('button', { name: 'Send message' }).click();
    const summary = page.locator('.error-summary');
    await expect(summary).toHaveAttribute('role', 'alert');
    await expect(summary).toContainText('There is a problem');
    await expect(page.getByLabel('Name')).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Email address').fill('not-an-email');
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(summary).toContainText('correct format');
    expect(posted).toBe(0);
  });

  test('submits internally to /api/contact only, with no phone, address or postcode fields', async ({ page }) => {
    // The Cloudflare Pages Function is unit-tested; here the browser side is checked against a stub.
    const submissions = [];
    await page.route('**/api/contact', (route) => {
      submissions.push({ method: route.request().method(), json: route.request().postDataJSON() });
      return route.fulfill({ status: 200, json: { ok: true } });
    });
    await page.goto('/contact');
    await expect(page).toHaveURL(/\/contact-us\/$/);
    for (const label of [/phone/i, /street/i, /city/i, /post ?code/i]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    const requests = [];
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), body: r.postData() ?? '' }));
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('Your message has been sent');

    expect(submissions.map((s) => ({ method: s.method, json: withoutToken(s.json) }))).toEqual([
      {
        method: 'POST',
        json: { title: 'Dr', name: 'A Visitor', email: visitorEmail, subject: 'Gift Aid', message: 'A question about Gift Aid', verify: '28' },
      },
    ]);
    // No mail client, and the message goes nowhere except the site's own endpoint.
    const origin = new URL(page.url()).origin;
    for (const r of requests) {
      expect(r.url.startsWith('mailto:'), r.url).toBe(false);
      // The only other origin allowed is the Turnstile script (a GET, stubbed above).
      if (new URL(r.url).origin === 'https://challenges.cloudflare.com') {
        expect(r.method).toBe('GET');
        continue;
      }
      expect(new URL(r.url).origin, r.url).toBe(origin);
      if (new URL(r.url).pathname !== '/api/contact') {
        expect(['GET', 'HEAD'], r.url).toContain(r.method);
        expect(decodeURIComponent(r.url + r.body)).not.toContain('A question about Gift Aid');
      }
    }
  });

  test('shows server-side errors and a fallback email if sending fails', async ({ page }) => {
    let reply = { status: 422, json: { ok: false, errors: { verify: 'Enter the answer as a number.' } } };
    await page.route('**/api/contact', (route) => route.fulfill(reply));
    await page.goto('/contact-us/');
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.locator('.error-summary')).toContainText('Enter the answer as a number.');

    reply = { status: 502, json: { ok: false, error: 'We could not send your message right now.' } };
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('could not send your message');
    await expect(page.getByRole('status').getByRole('link', { name: PUBLIC_EMAIL })).toHaveAttribute('href', `mailto:${PUBLIC_EMAIL}`);
  });

  test('writes nothing the visitor typed to the browser console', async ({ page }) => {
    const consoleLines = [];
    page.on('console', (m) => consoleLines.push(m.text()));
    await page.route('**/api/contact', (route) => route.fulfill({ status: 200, json: { ok: true } }));
    await page.goto('/contact-us/');
    await fillValid(page);
    await page.getByRole('button', { name: 'Send message' }).click();
    await expect(page.getByRole('status')).toContainText('Your message has been sent');
    const all = consoleLines.join('\n');
    for (const value of ['A Visitor', visitorEmail, 'A question about Gift Aid']) expect(all).not.toContain(value);
  });
});

test.describe('policies (REQ-POLICY-001)', () => {
  test('100% Donation Policy copy', async ({ page }) => {
    await page.goto('/100-donation-policy/');
    const main = page.locator('main');
    await expect(main).toContainText('delivers 100% of your donation to the cause you choose, with no deductions');
    await expect(main).toContainText('general fund and from Gift Aid reclaimed from HMRC');
    await expect(main).toContainText('UK Registered Charity No. 1147907');
  });

  test('Privacy Policy copy, with unconfirmed parts marked', async ({ page }) => {
    await page.goto('/privacy-policy/');
    const main = page.locator('main');
    await expect(main).toContainText('https://mercywelfaretrust.com');
    await expect(main).toContainText(PUBLIC_EMAIL);
    await expect(main).toContainText('Gift Aid records are kept for 4 years from your last donation');
    await expect(main).toContainText('this website does not store or log them');
    await expect(main.locator('.tbd').first()).toBeVisible();
  });
});

test.describe('editor-managed content pages', () => {
  test('a content page renders with its metadata, canonical and breadcrumb', async ({ page }) => {
    await page.goto('/counselling-and-psychotherapy/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Counselling and Psychotherapy');
    await expect(page.locator('main')).toContainText('you don’t have to navigate this journey alone');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://mercywelfaretrust.com/counselling-and-psychotherapy/');
    await expect(page.locator('main').getByRole('link', { name: 'contact form' })).toHaveAttribute('href', '/contact-us/');
    const blocks = (await page.locator('script[type="application/ld+json"]').allTextContents()).map((b) => JSON.parse(b));
    expect(blocks.some((b) => b['@type'] === 'BreadcrumbList')).toBe(true);
  });
});

test.describe('pages migrated from the old site', () => {
  test('bank transfer shows the account details and Gift Aid', async ({ page }) => {
    await page.goto('/bank-transfer/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Bank Transfer');
    const details = page.locator('.bank-details');
    for (const text of ['Mercy Welfare Trust', 'Santander UK Plc', '09-01-28', '94984715']) await expect(details).toContainText(text);
    await expect(page.locator('main').getByRole('link', { name: 'Fill in a Gift Aid declaration' })).toHaveAttribute('href', '/gift-aid-form/');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://mercywelfaretrust.com/bank-transfer/');
  });

  test('our projects lists every fund except Zakat and Sadaqah', async ({ page }) => {
    await page.goto('/our-projects/');
    const cards = page.getByRole('list', { name: 'Projects' }).getByRole('listitem');
    await expect(cards).toHaveCount(PROJECT_FUNDS.length);
    for (const name of ['Zakat', 'Sadaqah']) await expect(page.getByRole('list', { name: 'Projects' }).getByRole('link', { name, exact: true })).toHaveCount(0);
    await expect(page.locator('main').getByRole('link', { name: 'Madinah Project' })).toHaveAttribute('href', '/product/madinah-project/');
  });

  for (const [path, heading, fund] of [
    ['/zakat/', 'What is Zakat?', '/product/zakat/'],
    ['/sadaqah/', 'What is Sadaqah?', '/product/sadaqah/'],
    ['/fidiyah/', 'What is Fidyah?', '/product/fidya/'],
    ['/lillah/', 'What is Lillah?', '/product/lillah/'],
  ]) {
    test(`guide ${path} is served at its old URL and links to its fund`, async ({ page }) => {
      await page.goto(path);
      expect(new URL(page.url()).pathname).toBe(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.locator('main').getByRole('link', { name: 'Donate now' })).toHaveAttribute('href', fund);
    });
  }

  test('guides show the corrected Fidyah rate and nisab', async ({ page }) => {
    await page.goto('/fidiyah/');
    await expect(page.locator('main')).toContainText('£7 x 30 days = £210');
    await page.goto('/zakat/');
    await expect(page.locator('main')).toContainText(`approximately £${ZAKAT_NISAB_GBP}`);
    await expect(page.locator('main')).not.toContainText('379.66');
  });

  test('fund pages link to their guide and to bank transfer', async ({ page }) => {
    await page.goto('/product/fidya/');
    await expect(page.getByRole('link', { name: 'Read our guide: What is Fidyah?' })).toHaveAttribute('href', '/fidiyah/');
    await expect(page.getByRole('link', { name: 'bank transfer or standing order' })).toHaveAttribute('href', '/bank-transfer/');
  });

  test('old category URLs and the hidden Kaffarah guide redirect; the Ahlul Bayt guide is published', async ({ page }) => {
    await page.goto('/product-category/projects/');
    expect(new URL(page.url()).pathname).toBe('/our-projects/');
    await page.goto('/kaffarah/');
    expect(new URL(page.url()).pathname).toBe('/product/kaffarah/');
    await page.goto('/ahlul-bayth-fund/');
    expect(new URL(page.url()).pathname).toBe('/ahlul-bayth-fund/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('About the Ahlul Bayt Fund');
  });
});

test.describe('main navigation', () => {
  test('Projects dropdown lists the projects and closes after navigating', async ({ page, isMobile }) => {
    await page.goto('/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    if (isMobile) await nav.getByRole('button', { name: 'Menu' }).click();
    const projects = nav.getByRole('button', { name: 'Projects' });
    await projects.click();
    await expect(projects).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.getByRole('link', { name: 'All projects' })).toBeVisible();
    await nav.getByRole('link', { name: 'Madinah Project' }).click();
    await expect(page).toHaveURL(/\/product\/madinah-project\/$/);
    if (isMobile) await expect(nav.getByRole('button', { name: 'Menu' })).toHaveAttribute('aria-expanded', 'false');
    else await expect(projects).toHaveAttribute('aria-expanded', 'false');
    await expect(nav.getByRole('link', { name: 'Madinah Project' })).toBeHidden();
  });

  test('Escape closes an open dropdown and the Donate button is always reachable', async ({ page, isMobile }) => {
    await page.goto('/about-us/');
    const nav = page.getByRole('navigation', { name: 'Main' });
    if (isMobile) await nav.getByRole('button', { name: 'Menu' }).click();
    await nav.getByRole('button', { name: 'Giving guides' }).click();
    await expect(nav.getByRole('link', { name: 'What is Zakat?' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(nav.getByRole('link', { name: 'What is Zakat?' })).toBeHidden();
    if (isMobile) await nav.getByRole('button', { name: 'Menu' }).click();
    await expect(nav.getByRole('link', { name: 'Donate', exact: true })).toHaveAttribute('href', '/donate/');
  });
});

test.describe('fund photos', () => {
  test('a fund with a photo shows it on its page and card; others show their illustration (T-048)', async ({ page }) => {
    await page.goto('/product/madinah-project/');
    const hero = page.locator('.fund-hero img');
    await expect(hero).toHaveAttribute('alt', /Masjid an-Nabawi/);
    expect(await hero.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    expect(await hero.getAttribute('src')).toMatch(/^\/img\/projects\/masjid-an-nabawi-madinah-\d+\.webp$/);
    await page.goto('/our-projects/');
    await expect(page.locator('.card__media img')).toHaveCount(PROJECT_FUNDS.filter((f) => f.image).length);
    await expect(page.locator('.card__media--art svg.illustration').first()).toBeVisible();
    await page.goto('/product/sadaqah/');
    await expect(page.locator('.fund-hero--art svg[data-illustration="openHands"]')).toBeVisible();
  });

  test('fund banners use real photos of that fund\'s work, never repeated in its gallery', async ({ page }) => {
    for (const slug of ['education-fund', 'orphans-needy-children-fund', 'ramadan-2027', 'housing-project', 'general-donation', 'zakat']) {
      await page.goto(`/product/${slug}/`);
      const hero = page.locator('.fund-hero img');
      await expect(hero).toHaveCount(1);
      const src = await hero.getAttribute('src');
      const galleryPaths = await page.locator('.fund-gallery img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src')));
      expect(galleryPaths.map((s) => s.replace(/-\d+\.webp$/, '')), slug).not.toContain(src.replace(/-\d+\.webp$/, ''));
    }
  });

  test('a fund page banner is a different photo from its card where another landscape photo exists (owner, 2026-12-02)', async ({ page }) => {
    const withOther = data.funds.filter((f) => f.image && bannerPhoto(f).src !== f.image.src);
    expect(withOther.length).toBeGreaterThan(0);
    for (const f of withOther) {
      await page.goto(`/product/${f.slug}/`);
      const src = (await page.locator('.fund-hero img').getAttribute('src')).replace(/-\d+\.webp$/, '');
      expect(src, f.slug).toBe(variant(bannerPhoto(f).src));
      expect(src, f.slug).not.toBe(variant(f.image.src));
    }
  });

  test('home and About banners show photos of our work', async ({ page, isMobile }) => {
    await page.goto('/about-us/');
    const about = page.locator('.about-hero__photo img');
    await expect(about).toHaveAttribute('alt', /.{10,}/);
    expect(await about.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
    await page.goto('/');
    const home = page.locator('.home-hero__photo img');
    await expect(home).toHaveAttribute('alt', /.{10,}/);
    if (!isMobile) expect(await home.evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
  });
});

test.describe('illustrations (T-048)', () => {
  const pages = [
    ['/donate/', 'donationBox'],
    ['/our-projects/', 'projects'],
    ['/gift-aid-form/', 'giftAid'],
    ['/bank-transfer/', 'bank'],
    ['/contact-us/', 'envelope'],
    ['/zakat/', 'coinsScale'],
    ['/sadaqah/', 'openHands'],
    ['/fidiyah/', 'meal'],
    ['/ahlul-bayth-fund/', 'handsHeart'],
    ['/lillah/', 'mosqueSunset'],
  ];
  for (const [path, name] of pages) {
    test(`${path} shows its heading with the ${name} illustration, hidden from screen readers`, async ({ page }) => {
      await page.goto(path);
      const banner = page.locator('.page-banner');
      await expect(banner.getByRole('heading', { level: 1 })).toBeVisible();
      const art = banner.locator(`svg[data-illustration="${name}"]`);
      await expect(art).toBeVisible();
      await expect(art).toHaveAttribute('aria-hidden', 'true');
    });
  }
});

test.describe('fund photo gallery', () => {
  test('General Donation shows the ambulance photos with captions', async ({ page }) => {
    await page.goto('/product/general-donation/');
    const gallery = page.getByRole('region', { name: 'Your donations at work' });
    await expect(page.locator('.fund-hero img')).toHaveAttribute('alt', /ambulance/);
    await expect(gallery.getByRole('img')).toHaveCount(shownGallery('general-donation').length);
    await expect(gallery.locator('figcaption').first()).toHaveText(shownGallery('general-donation')[0].caption);
    for (const img of await gallery.getByRole('img').all()) expect(await img.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
  });

  test('gallery photos share one 4:3 tile size, three across on desktop', async ({ page, isMobile }) => {
    await page.goto('/product/housing-project/');
    const tiles = page.locator('.fund-gallery__media');
    await expect(tiles).toHaveCount(shownGallery('housing-project').length);
    const boxes = await tiles.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [r.width, r.height]));
    for (const [w, h] of boxes) {
      expect(Math.abs(w / h - 4 / 3)).toBeLessThan(0.02);
      expect(Math.abs(w - boxes[0][0])).toBeLessThan(1);
    }
    if (!isMobile) expect(boxes[0][0]).toBeLessThan(400);
  });

  test('the Ramadan 2025 video is on the Ramadan 2027 page (not the home page), landscape on desktop (T-130)', async ({ page, request, isMobile }) => {
    await page.goto('/');
    await expect(page.locator('video')).toHaveCount(0);
    await page.goto('/product/ramadan-2027/');
    const work = page.getByRole('region', { name: 'Your donations at work' });
    const video = work.locator('video');
    await expect(video).toHaveCount(1);
    await expect(video).toHaveAttribute('preload', 'none');
    await expect(video).toHaveAttribute('aria-label', /^Video: /);
    await expect(video.locator('track[kind="captions"]')).toHaveAttribute('src', /\.en\.vtt$/);
    const box = await work.locator('.video-testimonial__frame').boundingBox();
    if (isMobile) expect(box.height).toBeGreaterThan(box.width);
    else expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.02);
    await work.locator('.video-testimonial summary').click();
    await expect(work.locator('.video-testimonial__lines li').first()).toBeVisible();
    await expect(page.locator('main')).not.toContainText(/consent/i);
    const src = await video.locator('source').getAttribute('src');
    expect(src).toMatch(/^\/videos\/[a-z0-9-]+\.mp4$/);
    expect((await request.get(src)).status()).toBe(200);
    const vtt = await request.get(await video.locator('track').getAttribute('src'));
    expect(vtt.status()).toBe(200);
    expect(await vtt.text()).toMatch(/^WEBVTT/);
  });

  test('no page shows the same picture twice', async ({ page, request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text();
    const paths = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    expect(paths.length).toBeGreaterThan(10);
    for (const path of paths) {
      await page.goto(path);
      const imagePaths = await page.locator('main img').evaluateAll((imgs) => imgs.map((i) => i.getAttribute('src') ?? ''));
      // next/image variants differ only by width (photo-640.webp, photo-1280.webp): compare the photo itself.
      const photos = imagePaths.map((s) => decodeURIComponent(s).replace(/-\d+\.webp.*$/, '').replace(/[?&].*$/, ''));
      const repeats = photos.filter((p, i) => photos.indexOf(p) !== i);
      expect(repeats, `${path} repeats ${repeats.join(', ')}`).toEqual([]);
    }
  });

  test('home page shows recent work: three photos, each linking to its fund', async ({ page }) => {
    await page.goto('/');
    const recent = page.getByRole('region', { name: 'Recent work' });
    const links = recent.getByRole('link');
    await expect(links).toHaveCount(3);
    for (const link of await links.all()) {
      await expect(link).toHaveAttribute('href', /^\/product\/[a-z0-9-]+\/$/);
      await expect(link.getByRole('img')).toHaveAttribute('alt', /.{10,}/);
    }
    for (const img of await recent.getByRole('img').all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((i) => i.complete && i.naturalWidth > 0)).toBe(true);
    }
  });

  test('Orphans, Education, Ramadan 2027 and Housing Project funds show their beneficiary photos, captioned, with no consent details', async ({ page }) => {
    for (const slug of ['orphans-needy-children-fund', 'education-fund', 'ramadan-2027', 'housing-project']) {
      await page.goto(`/product/${slug}/`);
      const shown = shownGallery(slug);
      const gallery = page.getByRole('region', { name: 'Your donations at work' });
      await expect(gallery.getByRole('img')).toHaveCount(shown.length);
      if (shown.length) await expect(gallery.locator('figcaption').first()).toHaveText(shown[0].caption);
      await expect(page.locator('main')).not.toContainText(/consent/i);
    }
  });
});

test.describe('fund descriptions (content/funds)', () => {
  test('a fund page shows its full description from the previous website', async ({ page }) => {
    await page.goto('/product/education-fund/');
    await expect(page.locator('.fund-copy')).toContainText('Education is a powerful tool that can break the cycle of poverty');
    await expect(page.locator('main')).not.toContainText('Details: [To be confirmed]');
  });

  test('the home page opens with the seasonal appeal, which leads to its page (T-130)', async ({ page }) => {
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Ramadan 2027 appeal' });
    const link = banner.getByRole('link', { name: 'Support the appeal' });
    await expect(link).toBeInViewport();
    await link.click();
    await expect(page).toHaveURL(/\/product\/ramadan-2027\/$/);
  });

  test('the Ramadan 2027 thank you heading is above its photo and text, with the photo on the left, or on top on phones (T-130)', async ({ page, isMobile }) => {
    await page.goto('/product/ramadan-2027/');
    const split = page.locator('.fund-copy__split').last();
    await expect(split.locator('figcaption')).toHaveText('A young boy at our Ramadan 2025 distribution');
    const heading = await page.getByRole('heading', { name: 'Thank you' }).boundingBox();
    const photo = await split.getByRole('img').boundingBox();
    const text = await split.getByText('We extend our heartfelt gratitude').boundingBox();
    expect(heading.y + heading.height).toBeLessThanOrEqual(Math.min(photo.y, text.y));
    if (isMobile) expect(photo.y + photo.height).toBeLessThanOrEqual(text.y);
    else expect(photo.x + photo.width).toBeLessThanOrEqual(text.x);
  });

  test('Ramadan 2027 lists the food parcel contents', async ({ page }) => {
    await page.goto('/product/ramadan-2027/');
    const list = page.locator('.fund-copy ul li');
    expect(RAMADAN_ITEMS).toBeGreaterThan(0);
    await expect(list).toHaveCount(RAMADAN_ITEMS);
    await expect(page.locator('.fund-copy')).toContainText('The Ramadan 2027 Food Parcel');
    // T-130: the link near the top of the appeal leads to the donation box.
    await page.getByRole('link', { name: 'Give to the Ramadan 2027 appeal' }).click();
    await expect(page.getByRole('heading', { name: 'Give to Ramadan 2027' })).toBeInViewport();
    // T-130: the 2026 food parcels sit beside the list, and 2026 appears nowhere else on the page.
    const parcels = page.locator('.fund-copy__split').first();
    await expect(parcels.locator('li')).toHaveCount(RAMADAN_ITEMS);
    const photo = parcels.getByRole('img', { name: /^Bags of food/ });
    await photo.scrollIntoViewIfNeeded();
    await expect.poll(() => photo.evaluate((el) => el.complete && el.naturalWidth > 0)).toBe(true);
    await expect(parcels.locator('figcaption')).toHaveText('Food parcels at our Ramadan 2026 distribution in Pakistan');
    expect((await page.locator('main').innerText()).match(/2026/g)).toHaveLength(1);
  });
});
